package com.khonsu.pad.game

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.net.ConnState
import com.khonsu.pad.core.net.PcClient
import com.khonsu.pad.core.net.PcClientListener
import com.khonsu.pad.core.net.Transport
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.data.SavedPc
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Conexión activa con el PC, compartida por las pantallas. */
object PcConnection {
    data class Ui(
        val state: ConnState = ConnState.STOPPED,
        val detail: String = "",
        val pcName: String = "",
        val via: String = "",
        val rttMs: Int = 0,
        val xboxAvailable: Boolean = false,
        val foreground: String = "",
    )

    private val _ui = MutableStateFlow(Ui())
    val ui: StateFlow<Ui> = _ui

    @Volatile private var client: PcClient? = null
    private var wifiLock: WifiManager.WifiLock? = null
    @Volatile var haptics: Haptics? = null
    /** Se llama (en un hilo de red) cuando cambia el juego en primer plano del PC. */
    @Volatile var onForeground: ((String) -> Unit)? = null

    val isActive get() = client != null

    fun connect(context: Context, pc: SavedPc, overUsbAdb: Boolean, preferredHost: String? = null) {
        disconnect()
        val transport = if (overUsbAdb) {
            Transport.Tcp("127.0.0.1", pc.tcpPort)
        } else {
            Transport.Udp(listOfNotNull(preferredHost).plus(pc.hosts).distinct(), pc.udpPort)
        }
        _ui.value = Ui(ConnState.CONNECTING, "Conectando…", pc.name)
        val c = PcClient(transport, pc.keyBytes, deviceName(context), Listener(pc))
        client = c
        acquireWifiLock(context)
        c.start()
        KhonsuApp.instance.pairings.touch(pc.pcIdHex, preferredHost)
    }

    fun disconnect() {
        client?.stop()
        client = null
        lastSubmitted = null
        haptics?.stop()
        wifiLock?.let { if (it.isHeld) it.release() }
        wifiLock = null
        _ui.value = Ui()
    }

    /** Último estado enviado en esta conexión (para continuar los contadores del ratón). */
    @Volatile var lastSubmitted: ControllerState? = null
        private set

    fun submit(s: ControllerState) {
        val c = client ?: return
        lastSubmitted = s
        c.submit(s)
    }

    private class Listener(private val pc: SavedPc) : PcClientListener {
        override fun onStateChanged(state: ConnState, detail: String) {
            _ui.value = _ui.value.copy(state = state, detail = detail, pcName = pc.name)
            if (state != ConnState.CONNECTED) haptics?.rumble(0, 0)
        }

        override fun onWelcome(xboxAvailable: Boolean, foreground: String, via: String) {
            _ui.value = _ui.value.copy(xboxAvailable = xboxAvailable, foreground = foreground, via = via)
            if (foreground.isNotEmpty()) onForeground?.invoke(foreground)
        }

        override fun onRumble(large: Int, small: Int) { haptics?.rumble(large, small) }

        override fun onForeground(exe: String) {
            _ui.value = _ui.value.copy(foreground = exe)
            onForeground?.invoke(exe)
        }

        override fun onLatency(rttMs: Int) {
            if (rttMs != _ui.value.rttMs) _ui.value = _ui.value.copy(rttMs = rttMs)
        }
    }

    /** Evita que el WiFi entre en ahorro de energía durante el juego (menos latencia y menos picos). */
    private fun acquireWifiLock(context: Context) {
        val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            WifiManager.WIFI_MODE_FULL_LOW_LATENCY
        } else {
            @Suppress("DEPRECATION")
            WifiManager.WIFI_MODE_FULL_HIGH_PERF
        }
        wifiLock = runCatching { wm.createWifiLock(mode, "KhonsuPad").apply { setReferenceCounted(false); acquire() } }.getOrNull()
    }

    fun deviceName(context: Context): String =
        runCatching { Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) }.getOrNull()
            ?.takeIf { it.isNotBlank() } ?: "${Build.MANUFACTURER} ${Build.MODEL}"
}
