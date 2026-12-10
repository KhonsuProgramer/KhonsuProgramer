package com.khonsu.pad.ui

import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.cloud.CloudBridge
import com.khonsu.pad.core.profile.CloudConverter
import com.khonsu.pad.core.profile.CloudServices
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.ui.theme.KColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CloudPickerScreen(nav: Navigator) {
    var custom by remember { mutableStateOf("https://") }
    var desktop by remember { mutableStateOf(true) }
    val store = KhonsuApp.instance.profiles
    val all by store.all.collectAsState()
    var activeId by remember(all) { mutableStateOf(store.active(ProfileTarget.CLOUD).id) }
    val active = all.firstOrNull { it.id == activeId } ?: store.active(ProfileTarget.CLOUD)
    var importDialog by remember { mutableStateOf(false) }
    var converted by remember { mutableStateOf<CloudConverter.Result?>(null) }
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.back() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Atrás") }
            Text("Jugar en la nube", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        }
        Text(
            "Se abre la versión web del servicio dentro de KhonsuPad y el juego ve un mando Xbox controlado por tu HUD táctil y el giroscopio. " +
                "Inicia sesión con los controles ocultos y después pulsa «Mostrar controles».",
            color = KColors.Muted, fontSize = 13.sp,
        )
        SectionTitle("Controles")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (p in all.filter { it.target == ProfileTarget.CLOUD }) {
                FilterChip(
                    selected = p.id == active.id,
                    onClick = { store.setActive(ProfileTarget.CLOUD, p.id); activeId = p.id },
                    label = { Text(p.name) },
                )
            }
        }
        FlowRow {
            TextButton(onClick = { nav.go(Screen.Editor(active.id)) }) { Text("Editar HUD") }
            TextButton(onClick = { nav.go(Screen.Settings(active.id)) }) { Text("Giroscopio") }
            TextButton(onClick = { importDialog = true }) { Text("Usar perfil de PC") }
            TextButton(onClick = { nav.go(Screen.Profiles(ProfileTarget.CLOUD)) }) { Text("Perfiles") }
        }
        SectionTitle("Servicio")
        for (s in CloudServices.all) {
            Card(
                Modifier.fillMaxWidth().clickable { nav.go(Screen.Cloud(s.url, desktop)) },
                colors = CardDefaults.cardColors(containerColor = KColors.Surface),
                shape = RoundedCornerShape(16.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Text(s.name, fontWeight = FontWeight.SemiBold)
                    Text(s.url, color = KColors.Muted, fontSize = 12.sp)
                }
            }
        }
        OutlinedTextField(custom, { custom = it.trim() }, Modifier.fillMaxWidth(), label = { Text("Otra web (URL)") }, singleLine = true)
        Button(enabled = custom.startsWith("https://") && custom.length > 10, onClick = { nav.go(Screen.Cloud(custom, desktop)) }) {
            Text("Abrir")
        }
        LabeledSwitch("Modo escritorio", desktop,
            "Recomendado: algunos servicios solo ofrecen el juego en navegadores de ordenador.") { desktop = it }
    }

    if (importDialog) {
        ImportPcProfileDialog(onDismiss = { importDialog = false }) { importDialog = false; converted = it; activeId = it.profile.id }
    }
    converted?.let { r ->
        ConversionResultDialog(r, onEdit = { converted = null; nav.go(Screen.Editor(r.profile.id)) }, onDismiss = { converted = null })
    }
}

@Composable
fun CloudScreen(nav: Navigator, url: String, desktopMode: Boolean) {
    GameWindow()
    val session = rememberGameSession(ProfileTarget.CLOUD)
    val profile = sessionProfile(session)
    val bridge = remember { CloudBridge(session.haptics) }
    var controlsVisible by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var confirmExit by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        session.loop.sink = bridge::submit
        onDispose {
            session.loop.stop()
            session.loop.sink = null
            bridge.destroy()
        }
    }
    BackHandler { confirmExit = true }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx ->
                FrameLayout(ctx).also { container ->
                    bridge.createWebView(container, desktopMode).loadUrl(url)
                }
            },
            modifier = Modifier.fillMaxSize(),
        )
        if (controlsVisible) HudLayer(session, profile)

        Row(Modifier.align(Alignment.TopCenter), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusPill(if (controlsVisible) profile.name else "Navegador", if (controlsVisible) KColors.Good else KColors.Muted) {
                menu = true
            }
            Text(
                if (controlsVisible) "Ocultar controles" else "Mostrar controles",
                Modifier.padding(top = 6.dp)
                    .background(KColors.Accent.copy(alpha = 0.85f), RoundedCornerShape(50))
                    .clickable { controlsVisible = !controlsVisible }
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold,
            )
        }
    }

    if (menu) {
        PauseMenu(
            session, profile,
            // El editor y los ajustes se abren desde la pantalla anterior: salir de aquí cerraría la sesión web.
            extra = listOf(MenuItem("Salir del modo nube") { confirmExit = true }),
            onDismiss = { menu = false },
        )
    }
    if (confirmExit) {
        AlertDialog(
            onDismissRequest = { confirmExit = false },
            title = { Text("¿Salir del modo nube?") },
            text = { Text("Se cerrará la sesión de juego en la web.") },
            confirmButton = { TextButton(onClick = { confirmExit = false; nav.back() }) { Text("Salir") } },
            dismissButton = { TextButton(onClick = { confirmExit = false }) { Text("Cancelar") } },
        )
    }
}
