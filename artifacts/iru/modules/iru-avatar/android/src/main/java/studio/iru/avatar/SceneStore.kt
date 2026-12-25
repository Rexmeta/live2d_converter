package studio.iru.avatar

import android.content.Context
import android.util.Base64
import java.io.File

/** The selected avatar, kept in app-private storage so it can run without the app. */
internal class SceneStore(context: Context) {
  private val prefs = context.getSharedPreferences("iru-overlay", Context.MODE_PRIVATE)
  private val page = File(context.noBackupFilesDir, "iru-scene.html")
  val preview = File(context.noBackupFilesDir, "iru-preview.png")

  val owner: String? get() = prefs.getString("owner", null)
  val server: String get() = prefs.getString("server", "") ?: ""
  val key: String get() = prefs.getString("key", "") ?: ""
  var cursor: Long
    get() = prefs.getLong("cursor", -1)
    set(value) = prefs.edit().putLong("cursor", value).apply()
  var last: String
    get() = prefs.getString("last", "") ?: ""
    set(value) = prefs.edit().putString("last", value).apply()

  fun scene(): Scene? {
    val id = prefs.getString("id", null) ?: return null
    if (!page.exists()) return null
    return Scene(id, page.readText(), prefs.getInt("size", 120), prefs.getBoolean("dock", false))
  }

  fun save(owner: String, scene: Map<String, Any?>) {
    // A different account never inherits the earlier cursor or last message.
    if (this.owner != owner) clear()
    page.writeText(scene["html"] as String)
    val png = scene["preview"] as? String
    if (png.isNullOrEmpty()) preview.delete()
    else preview.writeBytes(Base64.decode(png.substringAfter(","), Base64.DEFAULT))
    prefs.edit()
      .putString("owner", owner)
      .putString("id", scene["id"] as String)
      .putInt("size", (scene["size"] as Number).toInt().coerceIn(96, 168))
      .putBoolean("dock", scene["dock"] as Boolean)
      .putString("server", scene["server"] as String)
      .putString("key", scene["key"] as String)
      .apply()
  }

  fun forgetKey() = prefs.edit().remove("key").apply()

  fun clear() {
    page.delete()
    preview.delete()
    prefs.edit().clear().apply()
  }
}
