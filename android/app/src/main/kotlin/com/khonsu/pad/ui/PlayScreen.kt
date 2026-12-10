package com.khonsu.pad.ui

import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.net.ConnState
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.game.PcConnection
import com.khonsu.pad.ui.theme.KColors

@Composable
fun PlayScreen(nav: Navigator) {
    GameWindow()
    val context = LocalContext.current
    val session = rememberGameSession(ProfileTarget.PC)
    val profile = sessionProfile(session)
    val conn by PcConnection.ui.collectAsState()
    var menu by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        val main = Handler(Looper.getMainLooper())
        PcConnection.haptics = session.haptics
        // Perfil automático según el juego abierto en el PC.
        PcConnection.onForeground = { exe ->
            val match = KhonsuApp.instance.profiles.findForGame(exe)
            if (match != null && match.id != session.activeId) main.post {
                session.activeId = match.id
                KhonsuApp.instance.profiles.setActive(ProfileTarget.PC, match.id)
                Toast.makeText(context, "Perfil «${match.name}» para $exe", Toast.LENGTH_SHORT).show()
            }
        }
        session.loop.seedFrom(PcConnection.lastSubmitted)
        session.loop.sink = PcConnection::submit
        onDispose {
            session.loop.stop() // suelta las teclas en el PC aunque la conexión siga abierta
            session.loop.sink = null
            PcConnection.onForeground = null
        }
    }

    Box(Modifier.fillMaxSize()) {
        HudLayer(session, profile)

        val (text, color) = when (conn.state) {
            ConnState.CONNECTED -> "${conn.rttMs} ms · ${profile.name}" to KColors.Good
            ConnState.CONNECTING, ConnState.RECONNECTING -> conn.detail to KColors.Warn
            ConnState.STOPPED -> "Sin conexión" to KColors.Bad
        }
        StatusPill(text, color, Modifier.align(Alignment.TopCenter)) { menu = true }

        if (conn.state == ConnState.CONNECTING || conn.state == ConnState.RECONNECTING) {
            CenterNotice("${conn.pcName}: ${conn.detail}")
        } else if (conn.state == ConnState.CONNECTED && profile.usesGamepad && !conn.xboxAvailable) {
            CenterNotice("Este perfil usa mando Xbox, pero el PC no tiene ViGEmBus instalado.\nInstálalo desde el receptor o usa un perfil de teclado y ratón.")
        }
    }

    if (menu) {
        PauseMenu(
            session, profile,
            extra = listOf(
                MenuItem("Editar HUD de «${profile.name}»") { nav.go(Screen.Editor(profile.id)) },
                MenuItem("Giroscopio y sensibilidad") { nav.go(Screen.Settings(profile.id)) },
                MenuItem("Prueba de giro de 360° (calibrar sensibilidad)") { session.loop.test360() },
                MenuItem("Volver al inicio (sigue conectado)") { nav.back() },
                MenuItem("Desconectar y salir") { PcConnection.disconnect(); nav.back() },
            ),
            onDismiss = { menu = false },
        )
    }
}
