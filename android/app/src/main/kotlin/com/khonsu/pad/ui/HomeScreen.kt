package com.khonsu.pad.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.net.ConnState
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.game.PcConnection
import com.khonsu.pad.ui.theme.KColors

@Composable
fun HomeScreen(nav: Navigator) {
    val conn by PcConnection.ui.collectAsState()
    val profiles by KhonsuApp.instance.profiles.all.collectAsState()
    val store = KhonsuApp.instance.profiles
    val pcProfile = remember(profiles) { store.active(ProfileTarget.PC) }
    val cloudProfile = remember(profiles) { store.active(ProfileTarget.CLOUD) }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("KhonsuPad", fontSize = 34.sp, fontWeight = FontWeight.Black, color = KColors.Accent)
        Text("Tu móvil como mando: táctil + giroscopio, para PC y juegos en la nube.", color = KColors.Muted)

        if (conn.state != ConnState.STOPPED) {
            HomeCard(
                icon = Icons.Default.PlayArrow,
                title = "Volver a la partida",
                subtitle = "${conn.pcName} · ${if (conn.state == ConnState.CONNECTED) "${conn.rttMs} ms" else conn.detail}",
                tint = KColors.Good,
            ) { nav.go(Screen.Play) }
        }

        HomeCard(Icons.Default.Home, "Jugar en el PC", "WiFi, USB sin depuración o USB con ADB · Perfil: ${pcProfile.name}") {
            nav.go(Screen.Connect)
        }
        HomeCard(Icons.Default.Star, "Jugar en la nube", "GeForce NOW, Xbox Cloud… sin mando físico · Perfil: ${cloudProfile.name}") {
            nav.go(Screen.CloudPicker)
        }
        HomeCard(Icons.AutoMirrored.Filled.List, "Perfiles y diseños", "Crea botones, cambia de perfil según el juego, comparte por QR") {
            nav.go(Screen.Profiles(ProfileTarget.PC))
        }
        HomeCard(Icons.Default.Build, "Editar HUD (PC)", "Mover, redimensionar y asignar botones") {
            nav.go(Screen.Editor(pcProfile.id))
        }
        HomeCard(Icons.Default.Settings, "Giroscopio y sensibilidad (PC)", "Suavizado, aceleración, flick stick, calibración") {
            nav.go(Screen.Settings(pcProfile.id))
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "Necesitas el receptor KhonsuPad abierto en tu PC con Windows. Para el modo nube no hace falta PC.",
            color = KColors.Muted, fontSize = 12.sp,
        )
    }
}

@Composable
private fun HomeCard(icon: ImageVector, title: String, subtitle: String, tint: Color = KColors.Accent, onClick: () -> Unit) {
    Card(
        Modifier.fillMaxWidth().clickable(onClick = onClick),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = KColors.Surface),
    ) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(30.dp))
            Column(Modifier.padding(start = 16.dp)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = KColors.Muted, fontSize = 13.sp)
            }
        }
    }
}
