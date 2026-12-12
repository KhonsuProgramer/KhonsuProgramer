package com.khonsu.pad.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.profile.CloudConverter
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.game.PcConnection
import com.khonsu.pad.ui.theme.KColors

private sealed interface ProfileDialog {
    data class Rename(val p: Profile) : ProfileDialog
    data class Games(val p: Profile) : ProfileDialog
    data class Share(val p: Profile) : ProfileDialog
    data class Delete(val p: Profile) : ProfileDialog
    data object Import : ProfileDialog
    data object New : ProfileDialog
    data object FromPc : ProfileDialog
    data class Converted(val r: CloudConverter.Result) : ProfileDialog
}

@Composable
fun ProfilesScreen(nav: Navigator, initialTarget: ProfileTarget) {
    val context = LocalContext.current
    val store = KhonsuApp.instance.profiles
    val all by store.all.collectAsState()
    var target by remember { mutableStateOf(initialTarget) }
    var dialog by remember { mutableStateOf<ProfileDialog?>(null) }
    var activeId by remember(target, all) { mutableStateOf(store.active(target).id) }

    fun import(text: String) {
        runCatching { ProfileCodec.fromShareCode(text.removePrefix("khonsupad://profile/")) }
            .onSuccess {
                if (it.target == ProfileTarget.PC && target == ProfileTarget.CLOUD) {
                    // Importado desde la pestaña Nube: se adapta al mando directamente.
                    dialog = ProfileDialog.Converted(importPcProfileToCloud(it))
                } else {
                    store.save(it); target = it.target
                    Toast.makeText(context, "Perfil «${it.name}» importado", Toast.LENGTH_SHORT).show()
                }
            }
            .onFailure { Toast.makeText(context, "Código no válido", Toast.LENGTH_SHORT).show() }
    }

    val scanner = rememberLauncherForActivityResult(ScanContract()) { r -> r.contents?.let(::import) }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.back() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Atrás") }
            Text("Perfiles", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = target == ProfileTarget.PC, onClick = { target = ProfileTarget.PC }, label = { Text("PC") })
            FilterChip(selected = target == ProfileTarget.CLOUD, onClick = { target = ProfileTarget.CLOUD }, label = { Text("Nube") })
        }
        if (target == ProfileTarget.PC) {
            Text("Asigna juegos (.exe) a un perfil y se activará solo cuando abras ese juego en el PC.", color = KColors.Muted, fontSize = 13.sp)
        } else {
            Text("En la nube el juego ve un mando Xbox. Puedes adaptar cualquier perfil de PC.", color = KColors.Muted, fontSize = 13.sp)
            OutlinedButton(onClick = { dialog = ProfileDialog.FromPc }) { Text("Usar un perfil de PC") }
        }

        for (p in all.filter { it.target == target }) {
            ProfileCard(
                p = p,
                active = p.id == activeId,
                onUse = { store.setActive(target, p.id); activeId = p.id },
                onEdit = { nav.go(Screen.Editor(p.id)) },
                onSettings = { nav.go(Screen.Settings(p.id)) },
                onShare = { dialog = ProfileDialog.Share(p) },
                onRename = { dialog = ProfileDialog.Rename(p) },
                onGames = { dialog = ProfileDialog.Games(p) },
                onDuplicate = { store.duplicate(p.id) },
                onDelete = { dialog = ProfileDialog.Delete(p) },
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { dialog = ProfileDialog.New }) { Text("Nuevo perfil") }
            OutlinedButton(onClick = { dialog = ProfileDialog.Import }) { Text("Importar") }
        }
        TextButton(onClick = { store.restoreDefaults() }) { Text("Restaurar perfiles de ejemplo") }
    }

    when (val d = dialog) {
        null -> {}
        is ProfileDialog.Rename -> TextDialog("Nombre del perfil", d.p.name, onDismiss = { dialog = null }) {
            store.save(d.p.copy(name = it.ifBlank { d.p.name })); dialog = null
        }
        is ProfileDialog.Games -> GamesDialog(d.p, onDismiss = { dialog = null }) { games ->
            store.save(d.p.copy(games = games)); dialog = null
        }
        is ProfileDialog.Share -> ShareDialog(context, d.p) { dialog = null }
        is ProfileDialog.Delete -> AlertDialog(
            onDismissRequest = { dialog = null },
            title = { Text("¿Eliminar «${d.p.name}»?") },
            confirmButton = { TextButton(onClick = { store.delete(d.p.id); dialog = null }) { Text("Eliminar") } },
            dismissButton = { TextButton(onClick = { dialog = null }) { Text("Cancelar") } },
        )
        ProfileDialog.Import -> ImportDialog(
            onDismiss = { dialog = null },
            onScan = {
                dialog = null
                scanner.launch(ScanOptions().setPrompt("Escanea el QR del perfil").setBeepEnabled(false)
                    .setOrientationLocked(false).setDesiredBarcodeFormats(ScanOptions.QR_CODE))
            },
        ) { import(it); dialog = null }
        ProfileDialog.FromPc -> ImportPcProfileDialog(onDismiss = { dialog = null }) { dialog = ProfileDialog.Converted(it) }
        is ProfileDialog.Converted -> ConversionResultDialog(
            d.r,
            onEdit = { dialog = null; nav.go(Screen.Editor(d.r.profile.id)) },
            onDismiss = { dialog = null },
        )
        ProfileDialog.New -> NewProfileDialog(target, onDismiss = { dialog = null }) { p ->
            store.save(p); dialog = null; nav.go(Screen.Editor(p.id))
        }
    }
}

@Composable
private fun ProfileCard(
    p: Profile, active: Boolean,
    onUse: () -> Unit, onEdit: () -> Unit, onSettings: () -> Unit, onShare: () -> Unit,
    onRename: () -> Unit, onGames: () -> Unit, onDuplicate: () -> Unit, onDelete: () -> Unit,
) {
    var more by remember { mutableStateOf(false) }
    Card(colors = CardDefaults.cardColors(containerColor = if (active) KColors.SurfaceHigh else KColors.Surface), shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text((if (active) "● " else "") + p.name, fontWeight = FontWeight.SemiBold, color = if (active) KColors.AccentSoft else Color.White)
                    val details = buildList {
                        add("${p.controls.size} controles")
                        add(if (p.usesGamepad) "mando Xbox" else "teclado y ratón")
                        if (p.games.isNotEmpty()) add("juegos: " + p.games.joinToString(", "))
                    }
                    Text(details.joinToString(" · "), color = KColors.Muted, fontSize = 12.sp)
                }
                Box {
                    IconButton(onClick = { more = true }) { Icon(Icons.Default.MoreVert, "Más") }
                    DropdownMenu(expanded = more, onDismissRequest = { more = false }) {
                        DropdownMenuItem(text = { Text("Renombrar") }, onClick = { more = false; onRename() })
                        if (p.target == ProfileTarget.PC) DropdownMenuItem(text = { Text("Juegos asociados") }, onClick = { more = false; onGames() })
                        DropdownMenuItem(text = { Text("Duplicar") }, onClick = { more = false; onDuplicate() })
                        DropdownMenuItem(text = { Text("Eliminar") }, onClick = { more = false; onDelete() })
                    }
                }
            }
            Row {
                if (!active) TextButton(onClick = onUse) { Text("Usar") }
                TextButton(onClick = onEdit) { Text("Editar HUD") }
                TextButton(onClick = onSettings) { Text("Ajustes") }
                TextButton(onClick = onShare) { Text("Compartir") }
            }
        }
    }
}

@Composable
fun TextDialog(title: String, initial: String, onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { OutlinedTextField(text, { text = it }, singleLine = true) },
        confirmButton = { TextButton(onClick = { onConfirm(text.trim()) }) { Text("Aceptar") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun GamesDialog(p: Profile, onDismiss: () -> Unit, onConfirm: (List<String>) -> Unit) {
    var text by remember { mutableStateOf(p.games.joinToString("\n")) }
    val current = PcConnection.ui.collectAsState().value.foreground
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Juegos de «${p.name}»") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Un ejecutable por línea (p. ej. cs2.exe). El receptor detecta el juego abierto y cambia de perfil.", color = KColors.Muted, fontSize = 13.sp)
                OutlinedTextField(text, { text = it }, minLines = 3)
                if (current.isNotBlank()) {
                    TextButton(onClick = { text = (text.lines() + current).map { it.trim() }.filter { it.isNotEmpty() }.distinct().joinToString("\n") }) {
                        Text("Añadir el juego abierto ahora: $current")
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(text.lines().map { it.trim() }.filter { it.isNotEmpty() }.distinct()) }) { Text("Guardar") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun ShareDialog(context: Context, p: Profile, onDismiss: () -> Unit) {
    val code = remember(p) { ProfileCodec.toShareCode(p) }
    val link = "khonsupad://profile/$code"
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Compartir «${p.name}»") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
                QrImage(code)
                Text("Escanéalo desde Perfiles → Importar en otro móvil.", color = KColors.Muted, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, "Perfil KhonsuPad «${p.name}»: $link")
                }, "Compartir perfil"))
            }) { Text("Enviar") }
        },
        dismissButton = {
            TextButton(onClick = {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("KhonsuPad", code))
                Toast.makeText(context, "Código copiado", Toast.LENGTH_SHORT).show()
            }) { Text("Copiar código") }
        },
    )
}

@Composable
private fun ImportDialog(onDismiss: () -> Unit, onScan: () -> Unit, onImport: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Importar perfil") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(text, { text = it }, label = { Text("Pega el código (KP1.…)") }, minLines = 2)
                OutlinedButton(onClick = onScan) { Text("Escanear QR") }
            }
        },
        confirmButton = { TextButton(enabled = text.isNotBlank(), onClick = { onImport(text) }) { Text("Importar") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun NewProfileDialog(target: ProfileTarget, onDismiss: () -> Unit, onCreate: (Profile) -> Unit) {
    var name by remember { mutableStateOf("") }
    val templates = if (target == ProfileTarget.CLOUD) {
        listOf(
            "Shooter móvil" to Defaults.cloudShooter(),
            "Mando Xbox" to Defaults.cloud(),
            "Vacío" to Defaults.cloud().copy(controls = emptyList()),
        )
    } else {
        listOf(
            "Apex Legends" to Defaults.apexPc(),
            "Warzone" to Defaults.warzonePc(),
            "FPS teclado y ratón" to Defaults.fpsKeyboardMouse(),
            "Mando Xbox" to Defaults.xboxPc(),
            "Vacío" to Defaults.fpsKeyboardMouse().copy(controls = emptyList()),
        )
    }
    var chosen by remember { mutableStateOf(0) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Nuevo perfil") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Nombre") }, singleLine = true)
                Text("Empezar desde:", color = KColors.Muted, fontSize = 13.sp)
                templates.forEachIndexed { i, (label, _) ->
                    FilterChip(selected = chosen == i, onClick = { chosen = i }, label = { Text(label) })
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val base = templates[chosen].second
                onCreate(base.copy(id = ProfileCodec.newId(), name = name.ifBlank { templates[chosen].first }, games = emptyList()))
            }) { Text("Crear") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}
