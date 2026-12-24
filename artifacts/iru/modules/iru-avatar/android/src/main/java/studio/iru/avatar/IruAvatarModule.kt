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
    Function("stop") {
      AvatarService.pending = null
      context.stopService(Intent(context, AvatarService::class.java))
      Unit
    }
    Function("start") { id: String, html: String, size: Int, dock: Boolean ->
      val ctx = context
      check(Settings.canDrawOverlays(ctx) && notificationsEnabled(ctx))
      check(appContext.currentActivity != null)
      // Never put a potentially multi-megabyte model in a Binder transaction.
      AvatarService.pending = Scene(id, html, size.coerceIn(96,168), dock)
      val intent = Intent(ctx, AvatarService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
      } catch (error: Exception) {
        AvatarService.pending = null
        throw error
      }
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
