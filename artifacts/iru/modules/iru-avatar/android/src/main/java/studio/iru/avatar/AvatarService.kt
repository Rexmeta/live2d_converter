package studio.iru.avatar

import android.app.*
import android.content.*
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.os.*
import android.provider.Settings
import android.view.*
import android.webkit.*
import android.widget.*
import kotlin.math.roundToInt

internal data class Scene(val id: String, val html: String, val size: Int, val dock: Boolean)

@Suppress("DEPRECATION")
class AvatarService : Service() {
  companion object {
    @Volatile internal var pending: Scene? = null
  }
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

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val scene = pending
    pending = null
    if (intent?.action == "stop" || scene == null || !Settings.canDrawOverlays(this)) {
      finishOverlay()
      return START_NOT_STICKY
    }
    try {
      detach()
      foreground()
      show(scene)
      monitor.run()
    } catch (error: Exception) {
      finishOverlay()
      Toast.makeText(this,"아바타를 표시할 수 없습니다. 권한을 확인하세요.",Toast.LENGTH_LONG).show()
    }
    return START_NOT_STICKY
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
        try {
          val link = android.net.Uri.parse("iru:///?avatar=${android.net.Uri.encode(scene.id)}")
          startActivity(Intent(Intent.ACTION_VIEW, link).setPackage(packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
          finishOverlay()
        } catch (_: RuntimeException) {
          Toast.makeText(this@AvatarService,"이루 앱에서 대화를 열어 주세요.",Toast.LENGTH_SHORT).show()
        }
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
    root?.let { runCatching { wm.removeViewImmediate(it) }; it.removeAllViews() }
    root = null
    player?.destroy()
    player = null
  }
  private fun finishOverlay() {
    detach()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }
  override fun onDestroy() {
    detach()
    super.onDestroy()
  }
}
