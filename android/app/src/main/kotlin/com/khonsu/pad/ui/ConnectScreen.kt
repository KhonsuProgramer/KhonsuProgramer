package com.khonsu.pad.ui

import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.net.Discovery
import com.khonsu.pad.core.net.FoundPc
import com.khonsu.pad.core.net.PairingInfo
import com.khonsu.pad.core.security.Base32
import com.khonsu.pad.core.security.KeyMaterial
import com.khonsu.pad.core.security.toHex
import com.khonsu.pad.data.SavedPc
import com.khonsu.pad.game.PcConnection
import com.khonsu.pad.ui.theme.KColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

@Composable
fun ConnectScreen(nav: Navigator) {
    val context = LocalContext.current
    val saved by KhonsuApp.instance.pairings.all.collectAsState()
    var found by remember { mutableStateOf<List<FoundPc>>(emptyList()) }
    var scanning by remember { mutableStateOf(true) }
    var keyDialogFor by remember { mutableStateOf<FoundPc?>(null) }
    var showKeyDialog by remember { mutableStateOf(false) }

    // Búsqueda continua de receptores en la red (WiFi y anclaje USB).
    LaunchedEffect(Unit) {
        while (true) {
            scanning = true
            found = withContext(Dispatchers.IO) { runCatching { Discovery.scan() }.getOrDefault(emptyList()) }
            scanning = false
            delay(2500)
        }
    }

    fun connect(pc: SavedPc, adb: Boolean, host: String? = null) {
        PcConnection.connect(context, pc, adb, host)
        nav.replace(Screen.Play)
    }

    val scanner = androidx.activity.compose.rememberLauncherForActivityResult(ScanContract()) { result ->
        val text = result.contents ?: return@rememberLauncherForActivityResult
        val info = PairingInfo.parseUri(text)
        if (info == null) {
            Toast.makeText(context, "Ese QR no es de KhonsuPad", Toast.LENGTH_SHORT).show()
        } else {
            val pc = SavedPc.from(info)
            KhonsuApp.instance.pairings.save(pc)
            val host = found.firstOrNull { it.pcIdHex == pc.pcIdHex }?.address
            connect(pc, adb = false, host = host)
        }
    }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.back() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Atrás") }
            Text("Conectar con tu PC", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            if (scanning) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = {
                scanner.launch(ScanOptions().setPrompt("Escanea el QR del receptor KhonsuPad").setBeepEnabled(false)
                    .setOrientationLocked(false).setDesiredBarcodeFormats(ScanOptions.QR_CODE))
            }) { Text("Escanear QR") }
            OutlinedButton(onClick = { keyDialogFor = null; showKeyDialog = true }) { Text("Escribir clave") }
        }

        if (saved.isNotEmpty()) SectionTitle("Tus PCs")
        for (pc in saved) {
            val onNetwork = found.firstOrNull { it.pcIdHex == pc.pcIdHex }
            Card(colors = CardDefaults.cardColors(containerColor = KColors.Surface), shape = RoundedCornerShape(16.dp)) {
                Column(Modifier.fillMaxWidth().padding(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(pc.name, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (onNetwork != null) "● En la red · ${onNetwork.address}" else "No encontrado ahora (se probará igualmente)",
                                color = if (onNetwork != null) KColors.Good else KColors.Muted, fontSize = 12.sp,
                            )
                        }
                        IconButton(onClick = { KhonsuApp.instance.pairings.forget(pc.pcIdHex) }) {
                            Icon(Icons.Default.Delete, "Olvidar", tint = KColors.Muted)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { connect(pc, adb = false, host = onNetwork?.address) }) { Text("Conectar") }
                        OutlinedButton(onClick = { connect(pc, adb = true) }) { Text("USB con ADB") }
                    }
                }
            }
        }

        val unpaired = found.filter { f -> saved.none { it.pcIdHex == f.pcIdHex } }
        if (unpaired.isNotEmpty()) SectionTitle("Encontrados en la red (sin emparejar)")
        for (f in unpaired) {
            Card(colors = CardDefaults.cardColors(containerColor = KColors.Surface), shape = RoundedCornerShape(16.dp)) {
                Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(f.name, fontWeight = FontWeight.SemiBold)
                        Text(f.address, color = KColors.Muted, fontSize = 12.sp)
                    }
                    Button(onClick = { keyDialogFor = f; showKeyDialog = true }) { Text("Emparejar") }
                }
            }
        }
        if (saved.isEmpty() && found.isEmpty() && !scanning) {
            Text("No se encuentra ningún PC. Abre el receptor KhonsuPad en Windows y comprueba que estáis en la misma red.",
                color = KColors.Muted)
        }

        SectionTitle("Formas de conectar")
        HelpItem("WiFi", "Móvil y PC en la misma red. Para menos latencia, usa WiFi de 5 GHz o conecta el PC por cable al router.")
        HelpItem("USB sin depuración (recomendado)",
            "Conecta el cable y activa «Anclaje USB» en el móvil. No hace falta activar las opciones de desarrollador. Después pulsa «Conectar».")
        OutlinedButton(onClick = {
            val tether = Intent().setComponent(ComponentName("com.android.settings", "com.android.settings.TetherSettings"))
            runCatching { context.startActivity(tether) }
                .onFailure { runCatching { context.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS)) } }
        }) { Text("Abrir ajustes de anclaje USB") }
        HelpItem("USB con ADB", "Requiere depuración USB. El receptor ejecuta «adb reverse» automáticamente; después pulsa «USB con ADB».")
    }

    if (showKeyDialog) {
        KeyDialog(
            found = keyDialogFor,
            onDismiss = { showKeyDialog = false },
            onConfirm = { key, host, name ->
                showKeyDialog = false
                val info = PairingInfo(key, name, listOfNotNull(host?.takeIf { it.isNotBlank() }) +
                    found.filter { it.pcIdHex == KeyMaterial.pcId(key).toHex() }.map { it.address })
                val pc = SavedPc.from(info)
                KhonsuApp.instance.pairings.save(pc)
                connect(pc, adb = false, host = info.hosts.firstOrNull())
            },
        )
    }
}

@Composable
private fun HelpItem(title: String, text: String) {
    Column {
        Text(title, fontWeight = FontWeight.SemiBold)
        Text(text, color = KColors.Muted, fontSize = 13.sp)
    }
}

@Composable
private fun KeyDialog(found: FoundPc?, onDismiss: () -> Unit, onConfirm: (ByteArray, String?, String) -> Unit) {
    var keyText by remember { mutableStateOf("") }
    var host by remember { mutableStateOf(found?.address ?: "") }
    val key = Base32.parsePairingKey(keyText)
    val mismatch = key != null && found != null && KeyMaterial.pcId(key).toHex() != found.pcIdHex
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (found != null) "Emparejar con ${found.name}" else "Escribir clave") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Escribe la clave que muestra el receptor en el PC.", color = KColors.Muted, fontSize = 13.sp)
                OutlinedTextField(
                    value = keyText,
                    onValueChange = { keyText = it.uppercase() },
                    label = { Text("Clave (XXXX-XXXX-…)") },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Monospace),
                    isError = keyText.isNotBlank() && (key == null || mismatch),
                    supportingText = {
                        when {
                            mismatch -> Text("Esta clave es de otro PC")
                            keyText.isNotBlank() && key == null -> Text("Clave incompleta o con errores")
                        }
                    },
                )
                if (found == null) {
                    OutlinedTextField(value = host, onValueChange = { host = it.trim() }, singleLine = true,
                        label = { Text("IP del PC (opcional)") })
                }
            }
        },
        confirmButton = {
            TextButton(enabled = key != null && !mismatch, onClick = {
                onConfirm(key!!, host.ifBlank { null }, found?.name ?: "PC")
            }) { Text("Conectar") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
    Spacer(Modifier.width(0.dp))
}
