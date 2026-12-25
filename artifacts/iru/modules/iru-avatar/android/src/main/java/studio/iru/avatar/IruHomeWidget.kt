package studio.iru.avatar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Build
import android.provider.Settings
import android.widget.RemoteViews

/** Home screen widget: the avatar's still picture, its latest message and an on/off tap. */
class IruHomeWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = update(context)

  companion object {
    fun update(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      val ids = manager.getAppWidgetIds(ComponentName(context, IruHomeWidget::class.java))
      if (ids.isEmpty()) return
      val store = SceneStore(context)
      val ready = store.owner != null && Settings.canDrawOverlays(context) && notificationsEnabled(context)
      val views = RemoteViews(context.packageName, R.layout.iru_widget)
      val picture = if (store.preview.exists()) BitmapFactory.decodeFile(store.preview.path) else null
      if (picture != null) views.setImageViewBitmap(R.id.iru_widget_image, picture)
      else views.setImageViewResource(R.id.iru_widget_image, android.R.drawable.ic_menu_gallery)
      views.setTextViewText(R.id.iru_widget_text, when {
        !ready -> "앱에서 아바타를 시작하세요"
        store.last.isNotEmpty() -> store.last
        else -> "이루 아바타"
      })
      views.setTextViewText(R.id.iru_widget_button, when {
        !ready -> "앱 열기"
        AvatarService.running -> "화면에서 끄기"
        else -> "화면에 띄우기"
      })
      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      val tap = if (ready) {
        val intent = Intent(context, AvatarService::class.java).setAction("toggle")
        if (Build.VERSION.SDK_INT >= 26) PendingIntent.getForegroundService(context, 2, intent, flags)
        else PendingIntent.getService(context, 2, intent, flags)
      } else {
        context.packageManager.getLaunchIntentForPackage(context.packageName)
          ?.let { PendingIntent.getActivity(context, 3, it, flags) }
      }
      if (tap != null) views.setOnClickPendingIntent(R.id.iru_widget_root, tap)
      manager.updateAppWidget(ids, views)
    }
  }
}
