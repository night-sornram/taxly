package app.taxly.desktop

import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null
  private lateinit var appUpdater: AppUpdater

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    appUpdater = AppUpdater(this)
    super.onCreate(savedInstanceState)
    // Keep the page clear of system bars, camera cutout, and the soft keyboard
    // (including split keyboard when unfolded on foldables).
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime(),
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    appUpdater.attachWebView(webView)
  }

  override fun onResume() {
    super.onResume()
    if (::appUpdater.isInitialized) {
      appUpdater.checkIfStale()
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // Ensure WebView re-measures immediately after fold/unfold transitions on MagicOS.
    appWebView?.post {
      appWebView?.requestLayout()
      appWebView?.evaluateJavascript(
        "window.dispatchEvent(new Event('resize'));",
        null,
      )
    }
  }
}
