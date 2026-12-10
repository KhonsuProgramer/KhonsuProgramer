package com.khonsu.pad.ui

import android.view.Surface
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.game.GyroSource
import com.khonsu.pad.game.Haptics
import com.khonsu.pad.game.InputLoop
import com.khonsu.pad.ui.hud.HudCanvas
import com.khonsu.pad.ui.hud.hudTouch
import com.khonsu.pad.ui.theme.KColors

/** Estado de una partida: bucle de entrada, sensores y perfil activo (se recarga al editarlo). */
class GameSession(val loop: InputLoop, val gyro: GyroSource, val haptics: Haptics, val target: ProfileTarget) {
    var activeId by mutableStateOf(KhonsuApp.instance.profiles.active(target).id)
}

@Composable
fun rememberGameSession(target: ProfileTarget): GameSession {
    val context = LocalContext.current
    val session = remember {
        val haptics = Haptics(context)
        val gyro = GyroSource(context)
        GameSession(InputLoop(gyro, haptics), gyro, haptics, target)
    }
    // La rotación de la pantalla cambia cómo se interpretan los ejes del giroscopio.
    val view = LocalView.current
    val config = LocalConfiguration.current
    LaunchedEffect(config) {
        @Suppress("DEPRECATION")
        session.gyro.rotation = view.display?.rotation ?: Surface.ROTATION_90
    }
    DisposableEffect(Unit) {
        session.loop.start()
        onDispose { session.loop.stop() }
    }
    return session
}

@Composable
fun sessionProfile(session: GameSession): Profile {
    val all by KhonsuApp.instance.profiles.all.collectAsState()
    val profile = all.firstOrNull { it.id == session.activeId && it.target == session.target }
        ?: KhonsuApp.instance.profiles.active(session.target)
    LaunchedEffect(profile) { session.loop.setProfile(profile) }
    return profile
}

/** Capa del HUD que recibe el multitáctil. */
@Composable
fun HudLayer(session: GameSession, profile: Profile, modifier: Modifier = Modifier) {
    val hud by session.loop.ui.collectAsState()
    val density = LocalDensity.current.density
    Box(
        modifier
            .fillMaxSize()
            .onSizeChanged { session.loop.touch.setScreen(it.width.toFloat(), it.height.toFloat(), density) }
            .hudTouch(session.loop.touch),
    ) {
        HudCanvas(profile, hud)
    }
}

/** Marca discreta arriba en el centro: estado y acceso al menú. */
@Composable
fun StatusPill(text: String, color: Color, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .padding(top = 6.dp)
            .background(Color.Black.copy(alpha = 0.45f), RoundedCornerShape(50))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.size(8.dp).background(color, CircleShape))
        Text(text, color = Color(0xFFB8B8C8), fontSize = 12.sp)
    }
}

data class MenuItem(val label: String, val action: () -> Unit)

@Composable
fun PauseMenu(session: GameSession, current: Profile, extra: List<MenuItem>, onDismiss: () -> Unit) {
    val all by KhonsuApp.instance.profiles.all.collectAsState()
    val profiles = all.filter { it.target == session.target }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Menú") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                Text("Perfil", color = KColors.AccentSoft, fontSize = 13.sp)
                for (p in profiles) {
                    val selected = p.id == current.id
                    Text(
                        (if (selected) "● " else "○ ") + p.name,
                        Modifier.fillMaxWidth().clickable {
                            session.activeId = p.id
                            KhonsuApp.instance.profiles.setActive(session.target, p.id)
                            onDismiss()
                        }.padding(vertical = 8.dp),
                        color = if (selected) KColors.AccentSoft else Color.White,
                    )
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                if (session.gyro.available) {
                    MenuRow("Calibrar giroscopio (deja el móvil quieto)") { session.gyro.calibrate(); onDismiss() }
                } else {
                    Text("Este móvil no tiene giroscopio.", color = KColors.Muted, fontSize = 13.sp)
                }
                for (item in extra) MenuRow(item.label) { item.action(); onDismiss() }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Seguir jugando") } },
    )
}

@Composable
private fun MenuRow(label: String, onClick: () -> Unit) {
    Text(label, Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 10.dp))
}

/** Aviso centrado mientras se conecta. */
@Composable
fun CenterNotice(text: String, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(
            text,
            Modifier.background(Color.Black.copy(alpha = 0.6f), RoundedCornerShape(14.dp)).padding(16.dp),
            color = Color.White,
        )
    }
}
