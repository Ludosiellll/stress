package com.ludosiellll.stresstrainer

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private lateinit var content: View

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    content = findViewById(android.R.id.content)
    paintBehindBars()
    keepClearOfSystemBars(content)
  }

  // The page asks for the screen to stay on during «Как на тесте» (src/ui/phone/wakeLock.ts): `window.TrainerScreen`. Wry
  // calls this before the page is loaded, so the interface is there from the first script on.
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(KeepScreenOn(this), "TrainerScreen")
  }

  // The activity is not recreated when the system switches night mode (configChanges has uiMode): the icons of the bars
  // and the strip behind them follow it here.
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    enableEdgeToEdge()
    paintBehindBars()
  }

  /**
   * Edge-to-edge cannot be turned off at this target SDK, so the page would run under the status bar, the cutout, the
   * navigation bar and the keyboard. The «zeroing» way of the Android guide «Understand window insets in WebView»: the
   * frame around the WebView is padded by those insets, and the WebView gets them as zero — the page starts below the
   * status bar and ends above the navigation bar or the keyboard, and adds nothing of its own (env(safe-area-inset-*) is
   * 0), so nothing is padded twice.
   */
  private fun keepClearOfSystemBars(root: View) {
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      val bars = insets.getInsets(types)
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.Builder(insets).setInsets(types, Insets.NONE).build()
    }
  }

  /**
   * The strip under the status bar and over the navigation bar: light in the system's day mode, dark in its night mode —
   * the mode enableEdgeToEdge picks the icons of the bars by (dark icons on the light strip, light ones on the dark), so
   * they are readable whatever theme the page has. The two colours are the paper of the app's light and dark themes.
   */
  private fun paintBehindBars() {
    val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    content.setBackgroundColor(if (night) Color.rgb(0x1F, 0x1F, 0x1F) else Color.rgb(0xF7, 0xF9, 0xFC))
  }
}

/**
 * The screen stays on while the page says so: FLAG_KEEP_SCREEN_ON of the window, set and cleared on the UI thread (the
 * page calls in on a thread of the WebView). The flag needs no permission and lasts only while the window is shown; it
 * is the window's, so it ends with the activity. The method names are kept by proguard-rules.pro.
 */
class KeepScreenOn(private val activity: Activity) {
  @JavascriptInterface
  fun keepOn(on: Boolean) {
    activity.runOnUiThread {
      if (on) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } else {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
    }
  }
}
