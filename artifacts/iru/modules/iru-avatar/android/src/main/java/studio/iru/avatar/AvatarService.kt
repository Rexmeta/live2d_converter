package studio.iru.avatar

import android.app.*
import android.content.*
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.os.*
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.*
import android.webkit.*
import android.widget.*
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors
import org.json.JSONObject
import kotlin.math.roundToInt

internal data class Scene(val id: String, val html: String, val size: Int, val dock: Boolean)

@Suppress("DEPRECATION")
class AvatarService : Service() {
  companion object {
    @Volatile internal var running = false
  }
  private val store by lazy { SceneStore(this) }
  private val network = Executors.newSingleThreadExecutor()
  @Volatile private var polling = false
  private var ticks = 0
  private val queue = ArrayDeque<Pair<String, String>>()
  private var bubble: TextView? = null
  private var talking = false
  private var utterance = 0
  private var voice: TextToSpeech? = null
  private var voiceReady = false
  private val wm by lazy { getSystemService(WINDOW_SERVICE) as WindowManager }
  private val handler = Handler(Looper.getMainLooper())
  private val prefs by lazy { getSharedPreferences("iru-overlay", MODE_PRIVATE) }
  private lateinit var params: WindowManager.LayoutParams
  private var root: FrameLayout? = null
  private var player: WebView? = null
  private var x = 1f
  private var y = .5f
  private var rangeX = 1
  private var rangeY = 1
  private var asleep = false
  private fun dp(n: Int) = (resources.displayMetrics.density * n).roundToInt()
  override fun onBind(intent: Intent?) = null

  private val monitor = object : Runnable {
    override fun run() {
      if (!Settings.canDrawOverlays(this@AvatarService) || !notificationsEnabled(this@AvatarService)) {
        finishOverlay()
        return
      }
      val sleep = !(getSystemService(POWER_SERVICE) as PowerManager).isInteractive ||
        (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
      if (sleep != asleep) {
        asleep = sleep
        root?.visibility = if (sleep) View.INVISIBLE else View.VISIBLE
        if (sleep) player?.onPause() else player?.onResume()
        if (sleep) hush()
      }
      if (!asleep) {
        if (ticks++ % 4 == 0) poll()
        next()
      }
      handler.postDelayed(this, 1000)
    }
  }

  private fun foreground() {
    val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "미니 아바타", NotificationManager.IMPORTANCE_LOW))
      Notification.Builder(this, CHANNEL)
    } else Notification.Builder(this)
    val stop = PendingIntent.getService(this, 1, Intent(this, AvatarService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
    val notification = builder.setSmallIcon(android.R.drawable.ic_menu_view)
      .setContentTitle("이루 · 아바타 표시 중").setContentText("눌러서 즉시 종료")
      .setContentIntent(stop).setOngoing(true).addAction(android.R.drawable.ic_menu_close_clear_cancel,"종료",stop).build()
    startForeground(3481, notification)
  }

  // The saved scene lets the avatar run without the app: after the app is swiped
  // away, after Android restarts this service, or from the home screen widget.
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      // Required first for every start made with startForegroundService.
      foreground()
    } catch (error: Exception) {
      finishOverlay()
      return START_NOT_STICKY
    }
    val action = intent?.action
    val scene = store.scene()
    if (action == "stop" || (action == "toggle" && root != null) || scene == null ||
      !Settings.canDrawOverlays(this) || !notificationsEnabled(this)) {
      finishOverlay()
      return START_NOT_STICKY
    }
    try {
      detach()
      show(scene)
      running = true
      startVoice()
      monitor.run()
      IruHomeWidget.update(this)
    } catch (error: Exception) {
      finishOverlay()
      Toast.makeText(this,"아바타를 표시할 수 없습니다. 권한을 확인하세요.",Toast.LENGTH_LONG).show()
      return START_NOT_STICKY
    }
    return START_STICKY
  }

  private fun startVoice() {
    if (voice != null) return
    voice = TextToSpeech(applicationContext) { status ->
      handler.post {
        val engine = voice ?: return@post
        voiceReady = status == TextToSpeech.SUCCESS &&
          engine.setLanguage(Locale.KOREAN) >= TextToSpeech.LANG_AVAILABLE
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(id: String) {}
          override fun onDone(id: String) { handler.post { spoken(id) } }
          @Deprecated("Deprecated in Java")
          override fun onError(id: String) { handler.post { spoken(id) } }
        })
      }
    }
  }

  private fun poll() {
    val server = store.server
    val key = store.key
    if (polling || !server.startsWith("https://") || key.isEmpty()) return
    polling = true
    val after = store.cursor
    network.execute {
      var status = 0
      var body = ""
      try {
        val query = if (after >= 0) "?after=$after" else ""
        val connection = URL("$server/api/link/device/messages$query").openConnection() as HttpURLConnection
        try {
          connection.connectTimeout = 8000
          connection.readTimeout = 8000
          connection.instanceFollowRedirects = false
          connection.setRequestProperty("Authorization", "Bearer $key")
          status = connection.responseCode
          if (status == 200) body = connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
          connection.disconnect()
        }
      } catch (_: Exception) {
        // Offline: try again on the next tick.
      }
      handler.post {
        polling = false
        // Ignore answers for a key that was replaced or removed meanwhile.
        if (root != null && key == store.key) received(status, body)
      }
    }
  }

  private fun received(status: Int, body: String) {
    if (status == 401) {
      store.forgetKey()
      queue.add("이루" to "에이전트 연결이 해제되었습니다. 앱에서 아바타를 다시 시작해 주세요.")
      return
    }
    if (status != 200) return
    try {
      val json = JSONObject(body)
      val list = json.getJSONArray("messages")
      for (i in 0 until list.length()) {
        val item = list.getJSONObject(i)
        queue.add(agentName(item.getString("agent")) to item.getString("text").take(300))
      }
      store.cursor = json.getLong("cursor")
    } catch (_: org.json.JSONException) {
      // Not an answer from the Iru server.
    }
  }

  private fun agentName(agent: String) = when (agent) {
    "pickle" -> "피클"
    "dots" -> "닷즈"
    "muse" -> "뮤즈"
    else -> "에이전트"
  }

  private fun next() {
    if (talking || root == null) return
    val (from, text) = queue.removeFirstOrNull() ?: return
    talking = true
    val line = "$from\n$text"
    store.last = "$from · $text"
    IruHomeWidget.update(this)
    showBubble(line)
    val id = (++utterance).toString()
    mouth.run()
    val spoke = voiceReady &&
      voice?.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), id) == TextToSpeech.SUCCESS
    // Without a device voice, the bubble stays for a reading time.
    val limit = if (spoke) 90_000L else (2000L + text.length * 120L)
    handler.postDelayed({ spoken(id) }, limit)
  }

  private val mouth = object : Runnable {
    private val shape = floatArrayOf(.55f, .15f, .7f, .3f, .05f, .6f, .2f, .45f)
    private var step = 0
    override fun run() {
      jaw(shape[step++ % shape.size])
      handler.postDelayed(this, 120)
    }
  }

  private fun jaw(value: Float) {
    player?.evaluateJavascript("window.IruMotion&&IruMotion.set({jaw:$value})", null)
  }

  private fun spoken(id: String) {
    if (!talking || id != utterance.toString()) return
    handler.removeCallbacks(mouth)
    jaw(0f)
    handler.postDelayed({
      if (id == utterance.toString()) {
        removeBubble()
        talking = false
      }
    }, 2500)
  }

  private fun hush() {
    utterance++
    handler.removeCallbacks(mouth)
    jaw(0f)
    voice?.stop()
    removeBubble()
    talking = false
  }

  private fun openApp(path: String) {
    try {
      val link = android.net.Uri.parse("iru:///$path")
      startActivity(Intent(Intent.ACTION_VIEW, link).setPackage(packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    } catch (_: RuntimeException) {
      Toast.makeText(this,"이루 앱에서 대화를 열어 주세요.",Toast.LENGTH_SHORT).show()
    }
  }

  private fun showBubble(line: String) {
    removeBubble()
    val view = TextView(this).apply {
      text = line
      textSize = 14f
      maxLines = 7
      ellipsize = android.text.TextUtils.TruncateAt.END
      setTextColor(0xFFFAF9FF.toInt())
      setPadding(dp(14), dp(10), dp(14), dp(10))
      background = android.graphics.drawable.GradientDrawable().apply {
        setColor(0xF01C1C2B.toInt())
        cornerRadius = dp(16).toFloat()
        setStroke(dp(1), 0xFFC0A5FF.toInt())
      }
      // Tapping opens the message list, where the owner can reply.
      setOnClickListener { openApp("settings") }
    }
    val width = dp(240).coerceAtMost(resources.displayMetrics.widthPixels - dp(16))
    view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
    val height = view.measuredHeight
    val place = WindowManager.LayoutParams(width, WindowManager.LayoutParams.WRAP_CONTENT, params.type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT).apply {
      gravity = Gravity.TOP or Gravity.LEFT
      x = (params.x + params.width / 2 - width / 2)
        .coerceIn(0, (resources.displayMetrics.widthPixels - width).coerceAtLeast(0))
      y = if (params.y >= height) params.y - height else params.y + params.height
    }
    try {
      wm.addView(view, place)
      bubble = view
    } catch (_: RuntimeException) {
      bubble = null
    }
  }

  private fun removeBubble() {
    bubble?.let { runCatching { wm.removeViewImmediate(it) } }
    bubble = null
  }

  private fun show(scene: Scene) {
    val frame = FrameLayout(this)
    root = frame
    asleep = false
    val web = WebView(this)
    player = web
    web.settings.apply {
      javaScriptEnabled = true
      blockNetworkLoads = true
      allowFileAccess = false
      allowContentAccess = false
    }
    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
    }
    frame.addView(web, FrameLayout.LayoutParams(-1,-1))
    val handle = View(this)
    frame.addView(handle, FrameLayout.LayoutParams(-1,-1))
    val chat = ImageButton(this).apply {
      contentDescription = "AI 에이전트 대화"
      setImageResource(android.R.drawable.ic_dialog_email)
      setBackgroundColor(0xAA151325.toInt())
      setOnClickListener {
        if (asleep || (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked) return@setOnClickListener
        openApp("?avatar=${android.net.Uri.encode(scene.id)}")
      }
    }
    frame.addView(chat, FrameLayout.LayoutParams(dp(42),dp(42),Gravity.BOTTOM or Gravity.LEFT))
    val close = ImageButton(this).apply {
      contentDescription = "외부 표시 종료"
      setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
      setBackgroundColor(0xAA151325.toInt())
      setOnClickListener { finishOverlay() }
    }
    frame.addView(close, FrameLayout.LayoutParams(dp(38),dp(38),Gravity.TOP or Gravity.RIGHT))
    params = WindowManager.LayoutParams(dp(scene.size), dp(scene.size*5/4),
      if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
      PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.LEFT }
    x = prefs.getFloat(scene.id+"x",1f)
    y = prefs.getFloat(scene.id+"y",.5f)
    if (scene.dock) x = x.roundToInt().toFloat()
    position()
    var startX = 0f
    var startY = 0f
    handle.setOnTouchListener { _, e ->
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> { startX = e.rawX - params.x; startY = e.rawY - params.y }
        MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          x = ((e.rawX-startX)/rangeX).coerceIn(0f,1f)
          y = ((e.rawY-startY)/rangeY).coerceIn(0f,1f)
          if (e.actionMasked != MotionEvent.ACTION_MOVE) {
            if (scene.dock) x = x.roundToInt().toFloat()
            prefs.edit().putFloat(scene.id+"x",x).putFloat(scene.id+"y",y).apply()
          }
          position()
          removeBubble()
        }
      }
      true
    }
    wm.addView(frame,params)
    web.loadDataWithBaseURL("https://iru.invalid/", scene.html,"text/html","UTF-8",null)
  }

  private fun position() {
    val d = resources.displayMetrics
    rangeX = (d.widthPixels - params.width).coerceAtLeast(1)
    rangeY = (d.heightPixels - params.height - dp(64)).coerceAtLeast(1)
    params.x = (x * rangeX).roundToInt()
    params.y = (y * rangeY).roundToInt()
    root?.takeIf { it.isAttachedToWindow }?.let {
      try { wm.updateViewLayout(it, params) } catch (_: RuntimeException) { finishOverlay() }
    }
  }
  override fun onConfigurationChanged(config: Configuration) {
    super.onConfigurationChanged(config)
    if (root != null) position()
  }
  private fun detach() {
    handler.removeCallbacks(monitor)
    hush()
    root?.let { runCatching { wm.removeViewImmediate(it) }; it.removeAllViews() }
    root = null
    player?.destroy()
    player = null
  }
  private fun finishOverlay() {
    running = false
    detach()
    IruHomeWidget.update(this)
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }
  override fun onDestroy() {
    running = false
    detach()
    handler.removeCallbacksAndMessages(null)
    voice?.shutdown()
    voice = null
    network.shutdownNow()
    IruHomeWidget.update(this)
    super.onDestroy()
  }
}
