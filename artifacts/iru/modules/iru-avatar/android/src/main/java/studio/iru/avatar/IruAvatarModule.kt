package studio.iru.avatar

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class IruAvatarModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext).applicationContext
  override fun definition() = ModuleDefinition {
    Name("IruAvatar")
    Function("unlocked") {
      (context.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).isInteractive &&
        !(context.getSystemService(Context.KEYGUARD_SERVICE) as android.app.KeyguardManager).isKeyguardLocked
    }
    Function("allowed") { Settings.canDrawOverlays(context) }
    Function("settings") {
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")))
    }
    Function("owner") { SceneStore(context).owner }
    Function("running") { AvatarService.running }
    // Stops the display and keeps the avatar, so the home widget can start it again.
    Function("stop") {
      context.stopService(Intent(context, AvatarService::class.java))
      Unit
    }
    // Sign-out, replacement or deletion: nothing of the avatar stays outside the app.
    Function("clear") {
      context.stopService(Intent(context, AvatarService::class.java))
      SceneStore(context).clear()
      IruHomeWidget.update(context)
    }
    Function("start") { owner: String, scene: Map<String, Any?> ->
      val ctx = context
      check(Settings.canDrawOverlays(ctx) && notificationsEnabled(ctx))
      check(appContext.currentActivity != null)
      // Saved to a file: a multi-megabyte model cannot travel in a Binder transaction.
      SceneStore(ctx).save(owner, scene)
      val intent = Intent(ctx, AvatarService::class.java)
      if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
      Unit
    }
  }
}

internal const val CHANNEL = "iru-floating"
internal fun notificationsEnabled(ctx: Context): Boolean {
  val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  return nm.areNotificationsEnabled() && (Build.VERSION.SDK_INT < 26 ||
    nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)
}
