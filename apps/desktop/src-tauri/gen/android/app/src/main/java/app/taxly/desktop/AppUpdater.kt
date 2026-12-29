package app.taxly.desktop

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

private const val REPO_OWNER = "night-sornram"
private const val REPO_NAME = "taxly"
private const val MANIFEST_URL =
  "https://github.com/$REPO_OWNER/$REPO_NAME/releases/latest/download/taxly-android-update.json"
private const val LATEST_API_URL =
  "https://api.github.com/repos/$REPO_OWNER/$REPO_NAME/releases/latest"
private const val ALLOWED_DOWNLOAD_PREFIX =
  "https://github.com/$REPO_OWNER/$REPO_NAME/releases/download/"
private const val AUTO_CHECK_INTERVAL_MS = 15L * 60L * 1000L

private data class RemoteRelease(
  val versionName: String,
  val versionCode: Long,
  val apkUrl: String,
  val sha256: String,
)

class AppUpdater(private val activity: MainActivity) {
  private val executor = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())
  private val busy = AtomicBoolean(false)

  @Volatile private var webView: WebView? = null
  @Volatile private var lastCheckAtMs: Long = 0L
  @Volatile private var latestRelease: RemoteRelease? = null
  @Volatile private var readyApkFile: File? = null

  private val currentCode: Long
  private val currentVersion: String

  @Volatile private var stateJson: String

  init {
    val pkg = activity.packageManager.getPackageInfo(activity.packageName, 0)
    currentCode = PackageInfoCompat.getLongVersionCode(pkg)
    currentVersion = pkg.versionName ?: "0.1.1"
    stateJson = buildStateJson(
      phase = "idle",
      latestVersion = "",
      latestCode = 0L,
      progress = 0,
      error = "",
    )
  }

  fun attachWebView(view: WebView) {
    webView = view
    view.addJavascriptInterface(AppUpdaterBridge(this), "__TAXLY_ANDROID__")
  }

  fun checkIfStale() {
    val now = System.currentTimeMillis()
    if (now - lastCheckAtMs >= AUTO_CHECK_INTERVAL_MS) {
      checkForUpdate(manual = false)
    }
  }

  fun getStateJson(): String = stateJson

  fun checkForUpdate(manual: Boolean) {
    if (!busy.compareAndSet(false, true)) return
    lastCheckAtMs = System.currentTimeMillis()
    val existing = latestRelease
    if (manual || existing == null) {
      publishState(
        phase = "checking",
        latestVersion = existing?.versionName ?: "",
        latestCode = existing?.versionCode ?: 0L,
        progress = 0,
        error = "",
      )
    }
    executor.execute {
      var handoffToDownload = false
      try {
        val remote = fetchRemoteRelease()
        if (remote == null || !isNewer(remote)) {
          latestRelease = null
          readyApkFile = null
          cleanUpdatesDir(keepFileName = null)
          publishState(
            phase = if (manual) "up_to_date" else "idle",
            latestVersion = currentVersion,
            latestCode = currentCode,
            progress = 0,
            error = "",
          )
          return@execute
        }

        latestRelease = remote
        val targetFile = apkFileFor(remote)
        if (targetFile.exists() && verifyFileSha256(targetFile, remote.sha256)) {
          readyApkFile = targetFile
          cleanUpdatesDir(keepFileName = targetFile.name)
          publishState(
            phase = "ready",
            latestVersion = remote.versionName,
            latestCode = remote.versionCode,
            progress = 100,
            error = "",
          )
          return@execute
        }

        if (!isMeteredNetwork()) {
          handoffToDownload = true
          downloadReleaseOnWorker(remote, autoPromptInstall = false)
        } else {
          publishState(
            phase = "available",
            latestVersion = remote.versionName,
            latestCode = remote.versionCode,
            progress = 0,
            error = "",
          )
        }
      } catch (_: Exception) {
        publishState(
          phase = if (manual) "error" else "idle",
          latestVersion = latestRelease?.versionName ?: "",
          latestCode = latestRelease?.versionCode ?: 0L,
          progress = 0,
          error = if (manual) "ตรวจสอบอัปเดตไม่สำเร็จ กรุณาลองใหม่เมื่อออนไลน์" else "",
        )
      } finally {
        if (!handoffToDownload) {
          busy.set(false)
        }
      }
    }
  }

  fun startUpdate() {
    val file = readyApkFile
    val release = latestRelease
    if (file != null && file.exists() && release != null) {
      mainHandler.post { promptInstall(file, release) }
      return
    }
    if (release == null) {
      checkForUpdate(manual = true)
      return
    }
    if (!busy.compareAndSet(false, true)) return
    executor.execute {
      downloadReleaseOnWorker(release, autoPromptInstall = true)
    }
  }

  private fun downloadReleaseOnWorker(remote: RemoteRelease, autoPromptInstall: Boolean) {
    try {
      if (!remote.apkUrl.startsWith(ALLOWED_DOWNLOAD_PREFIX)) {
        throw SecurityException("Untrusted update origin")
      }
      val dir = File(activity.cacheDir, "updates")
      if (!dir.exists()) dir.mkdirs()
      val partFile = File(dir, "download.apk.part")
      val finalFile = apkFileFor(remote)
      if (partFile.exists()) partFile.delete()

      publishState(
        phase = "downloading",
        latestVersion = remote.versionName,
        latestCode = remote.versionCode,
        progress = 0,
        error = "",
      )

      val digest = MessageDigest.getInstance("SHA-256")
      val conn = openHttpsGet(remote.apkUrl, acceptJson = false)
      try {
        if (conn.responseCode != HttpURLConnection.HTTP_OK) {
          throw IllegalStateException("HTTP ${conn.responseCode}")
        }
        val totalBytes = conn.contentLengthLong
        var downloaded = 0L
        var lastReported = -1
        conn.inputStream.use { input ->
          partFile.outputStream().use { output ->
            val buffer = ByteArray(16 * 1024)
            while (true) {
              val read = input.read(buffer)
              if (read == -1) break
              output.write(buffer, 0, read)
              digest.update(buffer, 0, read)
              downloaded += read
              if (totalBytes > 0) {
                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                if (pct != lastReported) {
                  lastReported = pct
                  publishState(
                    phase = "downloading",
                    latestVersion = remote.versionName,
                    latestCode = remote.versionCode,
                    progress = pct,
                    error = "",
                  )
                }
              }
            }
            output.flush()
          }
        }
      } finally {
        conn.disconnect()
      }

      val actualHash = digest.digest().toHex()
      if (remote.sha256.isNotEmpty() && !actualHash.equals(remote.sha256, ignoreCase = true)) {
        partFile.delete()
        throw SecurityException("SHA-256 mismatch")
      }

      if (finalFile.exists()) finalFile.delete()
      if (!partFile.renameTo(finalFile)) {
        partFile.copyTo(finalFile, overwrite = true)
        partFile.delete()
      }
      cleanUpdatesDir(keepFileName = finalFile.name)
      readyApkFile = finalFile

      publishState(
        phase = "ready",
        latestVersion = remote.versionName,
        latestCode = remote.versionCode,
        progress = 100,
        error = "",
      )

      if (autoPromptInstall) {
        mainHandler.post { promptInstall(finalFile, remote) }
      }
    } catch (_: SecurityException) {
      publishState(
        phase = "error",
        latestVersion = remote.versionName,
        latestCode = remote.versionCode,
        progress = 0,
        error = "ไฟล์อัปเดตไม่ผ่านการตรวจความถูกต้อง กรุณาลองใหม่",
      )
    } catch (_: Exception) {
      publishState(
        phase = "error",
        latestVersion = remote.versionName,
        latestCode = remote.versionCode,
        progress = 0,
        error = "ดาวน์โหลดอัปเดตไม่สำเร็จ กรุณาลองใหม่",
      )
    } finally {
      busy.set(false)
    }
  }

  private fun promptInstall(apkFile: File, release: RemoteRelease) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      !activity.packageManager.canRequestPackageInstalls()
    ) {
      publishState(
        phase = "permission_needed",
        latestVersion = release.versionName,
        latestCode = release.versionCode,
        progress = 100,
        error = "",
      )
      val settingsIntent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${activity.packageName}"),
      )
      activity.launchActivityForResult(settingsIntent) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
          activity.packageManager.canRequestPackageInstalls()
        ) {
          launchInstaller(apkFile, release)
        } else {
          publishState(
            phase = "permission_needed",
            latestVersion = release.versionName,
            latestCode = release.versionCode,
            progress = 100,
            error = "",
          )
        }
      }
      return
    }
    launchInstaller(apkFile, release)
  }

  private fun launchInstaller(apkFile: File, release: RemoteRelease) {
    try {
      val uri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        apkFile,
      )
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      publishState(
        phase = "ready",
        latestVersion = release.versionName,
        latestCode = release.versionCode,
        progress = 100,
        error = "",
      )
      activity.startActivity(intent)
    } catch (_: Exception) {
      publishState(
        phase = "error",
        latestVersion = release.versionName,
        latestCode = release.versionCode,
        progress = 100,
        error = "เปิดหน้าต่างติดตั้งอัปเดตไม่สำเร็จ",
      )
    }
  }

  private fun fetchRemoteRelease(): RemoteRelease? {
    val bucket = System.currentTimeMillis() / 60_000L
    try {
      val conn = openHttpsGet("$MANIFEST_URL?t=$bucket", acceptJson = true)
      try {
        if (conn.responseCode == HttpURLConnection.HTTP_OK) {
          val text = conn.inputStream.bufferedReader().use { it.readText() }
          val json = JSONObject(text)
          val apkUrl = json.optString("apkUrl", "")
          val versionName = json.optString("versionName", "")
          val versionCode = json.optLong("versionCode", 0L)
          val sha256 = json.optString("sha256", "").lowercase(Locale.ROOT)
          if (apkUrl.startsWith(ALLOWED_DOWNLOAD_PREFIX) && versionName.isNotBlank()) {
            return RemoteRelease(
              versionName = versionName,
              versionCode = versionCode,
              apkUrl = apkUrl,
              sha256 = sha256,
            )
          }
        }
      } finally {
        conn.disconnect()
      }
    } catch (_: Exception) {
      // Fall back to GitHub Releases API below.
    }

    val apiConn = openHttpsGet(LATEST_API_URL, acceptJson = true)
    try {
      if (apiConn.responseCode != HttpURLConnection.HTTP_OK) return null
      val text = apiConn.inputStream.bufferedReader().use { it.readText() }
      val json = JSONObject(text)
      val tag = json.optString("tag_name", "").removePrefix("v")
      val assets = json.optJSONArray("assets") ?: return null
      for (i in 0 until assets.length()) {
        val asset = assets.getJSONObject(i)
        val name = asset.optString("name", "")
        val url = asset.optString("browser_download_url", "")
        if (name.endsWith(".apk", ignoreCase = true) && url.startsWith(ALLOWED_DOWNLOAD_PREFIX)) {
          val digest = asset.optString("digest", "")
            .removePrefix("sha256:")
            .lowercase(Locale.ROOT)
          return RemoteRelease(
            versionName = tag.ifBlank { name },
            versionCode = 0L,
            apkUrl = url,
            sha256 = if (digest.length == 64) digest else "",
          )
        }
      }
      return null
    } finally {
      apiConn.disconnect()
    }
  }

  private fun openHttpsGet(urlString: String, acceptJson: Boolean): HttpURLConnection {
    val url = URL(urlString)
    if (url.protocol != "https") {
      throw SecurityException("HTTPS required")
    }
    return (url.openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      instanceFollowRedirects = true
      connectTimeout = 10_000
      readTimeout = 20_000
      useCaches = false
      setRequestProperty("Cache-Control", "no-cache")
      setRequestProperty("User-Agent", "Taxly-Android/$currentVersion")
      if (acceptJson) {
        setRequestProperty("Accept", "application/json")
      }
    }
  }

  private fun isNewer(remote: RemoteRelease): Boolean {
    if (remote.versionCode > 0L) {
      return remote.versionCode > currentCode
    }
    return compareSemver(remote.versionName, currentVersion) > 0
  }

  private fun compareSemver(a: String, b: String): Int {
    val cleanA = a.substringBefore('+').substringBefore('-').split('.')
    val cleanB = b.substringBefore('+').substringBefore('-').split('.')
    val len = maxOf(cleanA.size, cleanB.size)
    for (i in 0 until len) {
      val va = cleanA.getOrNull(i)?.toIntOrNull() ?: 0
      val vb = cleanB.getOrNull(i)?.toIntOrNull() ?: 0
      if (va != vb) return va.compareTo(vb)
    }
    return 0
  }

  private fun apkFileFor(remote: RemoteRelease): File {
    val dir = File(activity.cacheDir, "updates")
    val suffix = if (remote.versionCode > 0L) {
      remote.versionCode.toString()
    } else {
      remote.versionName.replace(Regex("[^A-Za-z0-9._-]"), "_")
    }
    return File(dir, "taxly-update-$suffix.apk")
  }

  private fun verifyFileSha256(file: File, expectedHex: String): Boolean {
    if (expectedHex.isBlank()) return file.length() > 0L
    return try {
      val digest = MessageDigest.getInstance("SHA-256")
      file.inputStream().use { input ->
        val buffer = ByteArray(16 * 1024)
        while (true) {
          val read = input.read(buffer)
          if (read == -1) break
          digest.update(buffer, 0, read)
        }
      }
      digest.digest().toHex().equals(expectedHex, ignoreCase = true)
    } catch (_: Exception) {
      false
    }
  }

  private fun cleanUpdatesDir(keepFileName: String?) {
    val dir = File(activity.cacheDir, "updates")
    val children = dir.listFiles() ?: return
    for (child in children) {
      if (child.name != keepFileName) {
        child.delete()
      }
    }
  }

  private fun isMeteredNetwork(): Boolean {
    return try {
      val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      cm?.isActiveNetworkMetered ?: false
    } catch (_: Exception) {
      false
    }
  }

  private fun buildStateJson(
    phase: String,
    latestVersion: String,
    latestCode: Long,
    progress: Int,
    error: String,
  ): String {
    return JSONObject().apply {
      put("supported", true)
      put("kind", "android")
      put("phase", phase)
      put("currentVersion", currentVersion)
      put("currentCode", currentCode)
      put("latestVersion", latestVersion)
      put("latestCode", latestCode)
      put("progress", progress)
      put("error", error)
    }.toString()
  }

  private fun publishState(
    phase: String,
    latestVersion: String,
    latestCode: Long,
    progress: Int,
    error: String,
  ) {
    val json = buildStateJson(phase, latestVersion, latestCode, progress, error)
    stateJson = json
    mainHandler.post {
      val view = webView ?: return@post
      view.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('taxly-android-update',{detail:$json}));",
        null,
      )
    }
  }

  private fun ByteArray.toHex(): String {
    val sb = StringBuilder(size * 2)
    for (b in this) {
      sb.append(String.format(Locale.ROOT, "%02x", b))
    }
    return sb.toString()
  }
}

class AppUpdaterBridge(private val updater: AppUpdater) {
  @JavascriptInterface
  fun getState(): String = updater.getStateJson()

  @JavascriptInterface
  fun checkForUpdate(manual: Boolean) {
    updater.checkForUpdate(manual)
  }

  @JavascriptInterface
  fun startUpdate() {
    updater.startUpdate()
  }
}
