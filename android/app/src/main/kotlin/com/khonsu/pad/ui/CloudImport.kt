package com.khonsu.pad.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.profile.CloudConverter
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.ui.theme.KColors

/** Convierte un perfil de PC en perfil de nube, lo guarda y lo deja activo. */
fun importPcProfileToCloud(pc: Profile): CloudConverter.Result {
    val store = KhonsuApp.instance.profiles
    val r = CloudConverter.toCloud(pc)
    store.save(r.profile)
    store.setActive(ProfileTarget.CLOUD, r.profile.id)
    return r
}

@Composable
fun ImportPcProfileDialog(onDismiss: () -> Unit, onImported: (CloudConverter.Result) -> Unit) {
    val all by KhonsuApp.instance.profiles.all.collectAsState()
    val pcProfiles = all.filter { it.target == ProfileTarget.PC }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Usar un perfil de PC en la nube") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    "Se crea una copia para la nube con la misma disposición. Las teclas y el ratón se traducen al mando Xbox, " +
                        "que es lo que entienden los juegos en la nube.",
                    color = KColors.Muted, fontSize = 13.sp,
                )
                if (pcProfiles.isEmpty()) Text("No tienes perfiles de PC.", color = KColors.Warn)
                for (p in pcProfiles) {
                    OutlinedButton(onClick = { onImported(importPcProfileToCloud(p)) }, modifier = Modifier.fillMaxWidth()) {
                        Text(p.name)
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
fun ConversionResultDialog(r: CloudConverter.Result, onEdit: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("«${r.profile.name}» listo") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Ya es tu perfil activo en la nube. Equivalencias usadas:", fontSize = 14.sp)
                Text(
                    "Clic izq. → RT (disparar) · Clic der. → LT (apuntar)\n" +
                        "WASD → stick izquierdo (Shift → correr, L3)\n" +
                        "Ratón y zona de apuntado → stick derecho\n" +
                        "Espacio → A · C/Ctrl → B · R/E/F → X · 1/2/rueda → Y\n" +
                        "Q → LB · G → RB · V → R3 · Esc → Menu · Tab/M → View",
                    color = KColors.Muted, fontSize = 12.sp,
                )
                if (r.unmapped.isNotEmpty()) {
                    Text(
                        "Sin equivalente (quedan sin acción, asígnalas en el editor): " + r.unmapped.joinToString(", "),
                        color = KColors.Warn, fontSize = 13.sp,
                    )
                }
            }
        },
        confirmButton = { TextButton(onClick = onEdit) { Text("Editar HUD") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Aceptar") } },
    )
}
