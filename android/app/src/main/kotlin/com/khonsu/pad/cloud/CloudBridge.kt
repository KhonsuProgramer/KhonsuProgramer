package com.khonsu.pad.cloud

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.PadButton
import com.khonsu.pad.game.Haptics
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Modo nube: carga la web del servicio (GeForce NOW, Xbox Cloud…) en un WebView y le presenta un
 * mando Xbox virtual mediante la Gamepad API del navegador. No hace falta root ni mando físico.
 *
 * Nota: las apps nativas (p. ej. la app de GeForce NOW) no aceptan mandos virtuales sin root;
 * por eso se usa la versión web del servicio.
 */
class CloudBridge(private val haptics: Haptics) {
    companion object {
        const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        /** Se inyecta antes que cualquier script de la página. */
        val SHIM = """
            (function () {
              if (window.__khonsuPad) return;
              var buttons = []; for (var i = 0; i < 17; i++) buttons.push(0);
              var axes = [0, 0, 0, 0];
              var ts = (window.performance && performance.now()) || 0;
              var connected = false;
              function btn(v) { return { pressed: v > 0.12, touched: v > 0, value: v }; }
              var actuator = {
                type: 'dual-rumble',
                effects: ['dual-rumble'],
                canPlay: function (t) { return t === 'dual-rumble'; },
                playEffect: function (type, p) {
                  p = p || {};
                  try { KhonsuPadNative.rumble(p.strongMagnitude || 0, p.weakMagnitude || 0, p.duration || 200); } catch (e) {}
                  return Promise.resolve('complete');
                },
                reset: function () { try { KhonsuPadNative.rumble(0, 0, 0); } catch (e) {} return Promise.resolve('complete'); }
              };
              var pad = {
                id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
                index: 0, connected: true, mapping: 'standard',
                vibrationActuator: actuator, hapticActuators: []
              };
              Object.defineProperty(pad, 'timestamp', { get: function () { return ts; } });
              Object.defineProperty(pad, 'axes', { get: function () { return axes.slice(); } });
              Object.defineProperty(pad, 'buttons', { get: function () { return buttons.map(btn); } });
              function list() { return connected ? [pad, null, null, null] : [null, null, null, null]; }
              try { Object.defineProperty(Navigator.prototype, 'getGamepads', { value: list, configurable: true, writable: true }); } catch (e) {}
              try { Object.defineProperty(navigator, 'getGamepads', { value: list, configurable: true, writable: true }); } catch (e) {}
              function announce() {
                if (connected) return;
                connected = true;
                var ev = new Event('gamepadconnected');
                try { Object.defineProperty(ev, 'gamepad', { value: pad }); } catch (e) { ev.gamepad = pad; }
                window.dispatchEvent(ev);
              }
              window.__khonsuPad = {
                set: function (b, a) { buttons = b; axes = a; ts = performance.now(); announce(); },
                connect: announce
              };
            })();
        """.trimIndent()

        private val buttonOrder: List<PadButton?> = List(17) { idx -> PadButton.entries.firstOrNull { it.webIndex == idx } }

        /** Estado → llamada JS. Ejes web: abajo positivo (al revés que XInput). */
        fun toJs(s: ControllerState): String {
            val b = StringBuilder(160).append("window.__khonsuPad&&window.__khonsuPad.set([")
            for (i in 0 until 17) {
                if (i > 0) b.append(',')
                val v = when (i) {
                    6 -> s.lt / 255f
                    7 -> s.rt / 255f
                    else -> if (buttonOrder[i]?.let { s.buttons and it.bit != 0 } == true) 1f else 0f
                }
                b.append(if (v == 0f) "0" else if (v == 1f) "1" else "%.3f".format(java.util.Locale.US, v))
            }
            b.append("],[")
            fun ax(v: Int, invert: Boolean) = "%.4f".format(java.util.Locale.US, (if (invert) -v else v) / 32767f)
            b.append(ax(s.lx, false)).append(',').append(ax(s.ly, true)).append(',')
                .append(ax(s.rx, false)).append(',').append(ax(s.ry, true))
            return b.append("])").toString()
        }
    }

    private var webView: WebView? = null
    private val pending = AtomicReference<ControllerState?>(null)
    private val posted = AtomicBoolean(false)
    private var lastSent: ControllerState? = null
    private var lastSentNs = 0L

    @JavascriptInterface
    fun rumble(strong: Double, weak: Double, durationMs: Double) {
        haptics.rumble((strong * 255).toInt(), (weak * 255).toInt(), durationMs.toLong().coerceIn(0, 5000))
    }

    /** Desde el hilo de entrada: agrupa estados y los envía al hilo principal sin saturarlo. */
    fun submit(s: ControllerState) {
        pending.set(s)
        val wv = webView ?: return
        if (posted.compareAndSet(false, true)) {
            wv.postOnAnimation {
                posted.set(false)
                val st = pending.get() ?: return@postOnAnimation
                val now = System.nanoTime()
                val last = lastSent
                if (last != null && st.sameInputAs(last) && now - lastSentNs < 500_000_000L) return@postOnAnimation
                lastSent = st
                lastSentNs = now
                wv.evaluateJavascript(toJs(st), null)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun createWebView(container: FrameLayout, desktopMode: Boolean): WebView {
        val wv = WebView(container.context)
        with(wv.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportZoom(false)
            builtInZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
            if (desktopMode) userAgentString = DESKTOP_UA
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(wv, true)
        }
        wv.addJavascriptInterface(this, "KhonsuPadNative")
        val docStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(wv, SHIM, setOf("*"))
        }
        wv.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                if (!docStart) view.evaluateJavascript(SHIM, null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                view.evaluateJavascript(SHIM, null) // por si la página reemplazó el documento
                lastSent = null
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return true
                return scheme != "http" && scheme != "https" // bloquea intent:// y similares
            }
        }
        wv.webChromeClient = object : WebChromeClient() {
            private var custom: View? = null
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                custom?.let { container.removeView(it) }
                custom = view
                container.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
            }

            override fun onHideCustomView() {
                custom?.let { container.removeView(it) }
                custom = null
            }
        }
        container.addView(wv, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        webView = wv
        return wv
    }

    fun destroy() {
        haptics.stop()
        webView?.let {
            it.stopLoading()
            (it.parent as? FrameLayout)?.removeView(it)
            it.destroy()
        }
        webView = null
    }
}
