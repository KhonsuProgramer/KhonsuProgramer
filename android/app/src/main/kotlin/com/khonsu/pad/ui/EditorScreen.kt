package com.khonsu.pad.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.input.WinKeys
import com.khonsu.pad.core.profile.Action
import com.khonsu.pad.core.profile.AimOutput
import com.khonsu.pad.core.profile.ControlSpec
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.GyroToggleMode
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.core.profile.StickOutput
import com.khonsu.pad.core.protocol.PadButton
import com.khonsu.pad.game.HudUi
import com.khonsu.pad.ui.hud.HudCanvas
import com.khonsu.pad.ui.hud.actionLabel
import com.khonsu.pad.ui.theme.KColors
import kotlin.math.hypot
import kotlin.math.roundToInt

private val SWATCHES = listOf(0xFFFFFFFF, 0xFF7C5CFF, 0xFFFF5470, 0xFF46D28C, 0xFF4DA3FF, 0xFFFFC547, 0xFFFF8A3D, 0xFF2B2B36)

@Composable
fun EditorScreen(nav: Navigator, profileId: String) {
    GameWindow()
    val store = KhonsuApp.instance.profiles
    val original = remember { store.get(profileId) }
    if (original == null) {
        CenterNotice("Perfil no encontrado"); return
    }
    var profile by remember { mutableStateOf(original) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var size by remember { mutableStateOf(IntSize(1, 1)) }
    var addMenu by remember { mutableStateOf(false) }
    var confirmDiscard by remember { mutableStateOf(false) }
    val dirty = profile != original

    fun update(c: ControlSpec) { profile = profile.copy(controls = profile.controls.map { if (it.id == c.id) c else it }) }
    fun hitTest(p: Offset): String? = profile.controls.asReversed().firstOrNull { c ->
        val cx = c.x * size.width
        val cy = c.y * size.height
        if (c.type == ControlType.AIM_PAD) {
            kotlin.math.abs(p.x - cx) <= c.w * size.width / 2 && kotlin.math.abs(p.y - cy) <= c.h * size.height / 2
        } else {
            hypot(p.x - cx, p.y - cy) <= c.size * size.height / 2 * 1.15f
        }
    }?.id
    fun snap(v: Float) = if (profile.hud.snapToGrid) (v * 100f).roundToInt() / 100f else v

    BackHandler { if (dirty) confirmDiscard = true else nav.back() }

    Box(Modifier.fillMaxSize().background(Color(0xFF0E0E14))) {
        // Rejilla de referencia
        HudCanvas(
            profile, HudUi(), editMode = true, selectedId = selectedId,
            modifier = Modifier
                .fillMaxSize()
                .onSizeChanged { size = it }
                .pointerInput(Unit) { detectTapGestures { pos -> selectedId = hitTest(pos) } }
                .pointerInput(Unit) {
                    detectDragGestures(
                        onDragStart = { pos -> hitTest(pos)?.let { selectedId = it } },
                        onDragEnd = {
                            val c = profile.controls.firstOrNull { it.id == selectedId } ?: return@detectDragGestures
                            update(c.copy(x = snap(c.x), y = snap(c.y)))
                        },
                    ) { change, drag ->
                        val c = profile.controls.firstOrNull { it.id == selectedId } ?: return@detectDragGestures
                        change.consume()
                        update(c.copy(
                            x = (c.x + drag.x / size.width).coerceIn(0f, 1f),
                            y = (c.y + drag.y / size.height).coerceIn(0f, 1f),
                        ))
                    }
                },
        )

        // Barra superior
        Row(
            Modifier.align(Alignment.TopCenter).padding(top = 6.dp)
                .background(Color.Black.copy(alpha = 0.6f), RoundedCornerShape(50)).padding(horizontal = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Solo iconos: la barra ocupa el centro superior, que los perfiles por defecto dejan libre.
            IconButton(onClick = { if (dirty) confirmDiscard = true else nav.back() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Atrás") }
            Box {
                IconButton(onClick = { addMenu = true }) { Icon(Icons.Filled.Add, "Añadir control") }
                DropdownMenu(addMenu, { addMenu = false }) {
                    listOf(ControlType.BUTTON to "Botón", ControlType.STICK to "Joystick", ControlType.DPAD to "Cruceta",
                        ControlType.AIM_PAD to "Zona de apuntado").forEach { (t, label) ->
                        DropdownMenuItem(text = { Text(label) }, onClick = {
                            addMenu = false
                            val c = Defaults.newControl(t, profile.target)
                            profile = profile.copy(controls = profile.controls + c)
                            selectedId = c.id
                        })
                    }
                }
            }
            IconButton(enabled = dirty, onClick = { store.save(profile); nav.back() }) {
                Icon(Icons.Filled.Check, "Guardar", tint = if (dirty) KColors.Good else KColors.Muted)
            }
        }

        val selected = profile.controls.firstOrNull { it.id == selectedId }
        if (selected != null) {
            val alignEnd = selected.x < 0.5f
            PropertiesPanel(
                c = selected,
                target = profile.target,
                modifier = Modifier.align(if (alignEnd) Alignment.CenterEnd else Alignment.CenterStart),
                onChange = ::update,
                onDuplicate = {
                    val copy = selected.copy(id = ProfileCodec.newId(), x = (selected.x + 0.05f).coerceAtMost(1f), y = (selected.y + 0.05f).coerceAtMost(1f))
                    profile = profile.copy(controls = profile.controls + copy)
                    selectedId = copy.id
                },
                onDelete = {
                    profile = profile.copy(controls = profile.controls.filterNot { it.id == selected.id })
                    selectedId = null
                },
                onClose = { selectedId = null },
            )
        } else {
            Text(
                "Toca un control para editarlo · arrástralo para moverlo",
                Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp)
                    .background(Color.Black.copy(alpha = 0.5f), RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 4.dp),
                color = KColors.Muted, fontSize = 12.sp,
            )
        }
    }

    if (confirmDiscard) {
        AlertDialog(
            onDismissRequest = { confirmDiscard = false },
            title = { Text("¿Guardar los cambios?") },
            confirmButton = { TextButton(onClick = { store.save(profile); nav.back() }) { Text("Guardar") } },
            dismissButton = { TextButton(onClick = { nav.back() }) { Text("Descartar") } },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PropertiesPanel(
    c: ControlSpec,
    target: ProfileTarget,
    modifier: Modifier,
    onChange: (ControlSpec) -> Unit,
    onDuplicate: () -> Unit,
    onDelete: () -> Unit,
    onClose: () -> Unit,
) {
    var picker by remember { mutableStateOf(false) }
    val pc = target == ProfileTarget.PC
    Card(
        modifier.width(310.dp).fillMaxHeight().padding(8.dp),
        colors = CardDefaults.cardColors(containerColor = KColors.Surface),
        shape = RoundedCornerShape(16.dp),
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    when (c.type) { ControlType.BUTTON -> "Botón"; ControlType.STICK -> "Joystick"; ControlType.DPAD -> "Cruceta"; ControlType.AIM_PAD -> "Zona de apuntado" },
                    fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onClose) { Text("Listo") }
            }
            OutlinedTextField(c.label, { onChange(c.copy(label = it.take(16))) }, label = { Text("Texto") }, singleLine = true)

            when (c.type) {
                ControlType.BUTTON -> {
                    OutlinedButton(onClick = { picker = true }, modifier = Modifier.fillMaxWidth()) { Text("Acción: ${actionLabel(c.action)}") }
                    LabeledSwitch("Enclavar (tocar para mantener)", c.toggle) { onChange(c.copy(toggle = it)) }
                    LabeledSwitch("Apuntar al arrastrar", c.dragToAim, "Útil en el botón de disparo") { onChange(c.copy(dragToAim = it)) }
                }
                ControlType.STICK, ControlType.DPAD -> {
                    Text("Salida", color = KColors.Muted, fontSize = 13.sp)
                    val options = buildList {
                        if (c.type == ControlType.STICK) {
                            add("Stick izq." to StickOutput.PadStick(true))
                            add("Stick der." to StickOutput.PadStick(false))
                        }
                        add("Cruceta mando" to StickOutput.PadDpad)
                        if (pc) {
                            add("WASD + Shift" to StickOutput.Keys(0x57, 0x53, 0x41, 0x44, 0x10))
                            add("Flechas" to StickOutput.Keys(0x26, 0x28, 0x25, 0x27))
                            if (c.type == ControlType.STICK) {
                                add("Ratón" to StickOutput.Mouse())
                                add("Flick stick" to StickOutput.Flick)
                            }
                        }
                    }
                    val current = c.stick
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for ((label, out) in options) {
                            // El stick del mando conserva su opción de correr al cambiar de lado.
                            val selected = if (current is StickOutput.PadStick && out is StickOutput.PadStick) current.left == out.left else current == out
                            FilterChip(selected = selected, onClick = { onChange(c.copy(stick = out)) }, label = { Text(label) })
                        }
                    }
                    if (current is StickOutput.PadStick) {
                        LabeledSwitch("Correr al llevarlo al borde", current.sprint != null, "Pulsa L3 al empujar el stick a tope hacia delante") {
                            onChange(c.copy(stick = current.copy(sprint = if (it) PadButton.L3 else null)))
                        }
                    }
                    if (c.type == ControlType.STICK) {
                        LabeledSwitch("Flotante", c.floating, "El centro aparece donde apoyas el dedo") { onChange(c.copy(floating = it)) }
                        if (c.floating) {
                            LabeledSwitch("Zona amplia", c.zone, "Aparece en cualquier punto del recuadro, como en los shooters de móvil") {
                                onChange(c.copy(zone = it))
                            }
                        }
                    }
                }
                ControlType.AIM_PAD -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (pc) FilterChip(selected = c.aim == AimOutput.MOUSE, onClick = { onChange(c.copy(aim = AimOutput.MOUSE)) }, label = { Text("Ratón") })
                        FilterChip(selected = c.aim == AimOutput.RIGHT_STICK, onClick = { onChange(c.copy(aim = AimOutput.RIGHT_STICK)) }, label = { Text("Stick der.") })
                    }
                }
            }

            if (c.type == ControlType.STICK && c.floating && c.zone) {
                LabeledSlider("Ancho de la zona", c.w, 0.1f..1f, { "${(it * 100).roundToInt()}%" }) { onChange(c.copy(w = it)) }
                LabeledSlider("Alto de la zona", c.h, 0.1f..1f, { "${(it * 100).roundToInt()}%" }) { onChange(c.copy(h = it)) }
            }
            if (c.type == ControlType.AIM_PAD) {
                LabeledSlider("Ancho", c.w, 0.1f..1f, { "${(it * 100).roundToInt()}%" }) { onChange(c.copy(w = it)) }
                LabeledSlider("Alto", c.h, 0.1f..1f, { "${(it * 100).roundToInt()}%" }) { onChange(c.copy(h = it)) }
            } else {
                LabeledSlider("Tamaño", c.size, 0.06f..0.6f, { "${(it * 100).roundToInt()}" }) { onChange(c.copy(size = it)) }
            }
            LabeledSlider("Opacidad", c.opacity, 0.05f..1f, { "${(it * 100).roundToInt()}%" }) { onChange(c.copy(opacity = it)) }
            Text("Color", color = KColors.Muted, fontSize = 13.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (sw in SWATCHES) {
                    Box(
                        Modifier.size(30.dp).background(Color(sw), CircleShape)
                            .border(if (c.color == sw) 3.dp else 1.dp, if (c.color == sw) KColors.Accent else Color.Gray, CircleShape)
                            .clickable { onChange(c.copy(color = sw)) },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onDuplicate) { Text("Duplicar") }
                Button(onClick = onDelete) { Text("Eliminar") }
            }
        }
    }

    if (picker) {
        ActionPicker(c.action, pc, onDismiss = { picker = false }) { a ->
            picker = false
            val autoLabel = c.label.isBlank() || c.label == actionLabel(c.action)
            onChange(c.copy(action = a, label = if (autoLabel) actionLabel(a).take(12) else c.label))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ActionPicker(current: Action, pc: Boolean, onDismiss: () -> Unit, onPick: (Action) -> Unit) {
    var tab by remember { mutableStateOf(if (pc && current !is Action.Pad && current !is Action.Trigger) 1 else 0) }
    var keys by remember { mutableStateOf((current as? Action.Keys)?.vks ?: emptyList()) }
    val tabs = if (pc) listOf("Mando", "Teclado", "Ratón", "Especial") else listOf("Mando", "Especial")
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Elegir acción") },
        text = {
            Column(Modifier.heightIn(max = 420.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    tabs.forEachIndexed { i, t -> FilterChip(selected = tab == i, onClick = { tab = i }, label = { Text(t) }) }
                }
                Column(Modifier.verticalScroll(rememberScrollState()).padding(top = 8.dp)) {
                    when (tabs[tab]) {
                        "Mando" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (b in PadButton.entries) Chip(b.label) { onPick(Action.Pad(b)) }
                            Chip("LT") { onPick(Action.Trigger(true)) }
                            Chip("RT") { onPick(Action.Trigger(false)) }
                        }
                        "Teclado" -> {
                            Text("Elige hasta 3 teclas para una combinación (p. ej. Ctrl + C).", color = KColors.Muted, fontSize = 12.sp)
                            Text(if (keys.isEmpty()) "Ninguna" else keys.joinToString(" + ") { WinKeys.label(it) },
                                color = KColors.AccentSoft, modifier = Modifier.padding(vertical = 6.dp))
                            for (group in WinKeys.groups) {
                                Text(group, color = KColors.Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    for (k in WinKeys.all.filter { it.group == group }) {
                                        FilterChip(
                                            selected = k.vk in keys,
                                            onClick = {
                                                keys = if (k.vk in keys) keys - k.vk else (keys + k.vk).takeLast(3)
                                            },
                                            label = { Text(k.label) },
                                        )
                                    }
                                }
                            }
                        }
                        "Ratón" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("Clic izq.", "Clic der.", "Clic central", "X1 (atrás)", "X2 (adelante)").forEachIndexed { i, l ->
                                Chip(l) { onPick(Action.Mouse(i)) }
                            }
                            Chip("Rueda ▲") { onPick(Action.Wheel(true)) }
                            Chip("Rueda ▼") { onPick(Action.Wheel(false)) }
                        }
                        else -> Column {
                            Chip("Giroscopio: mantener para apuntar") { onPick(Action.Gyro(GyroToggleMode.HOLD_TO_ENABLE)) }
                            Chip("Giroscopio: mantener para pausar (embrague)") { onPick(Action.Gyro(GyroToggleMode.HOLD_TO_DISABLE)) }
                            Chip("Giroscopio: activar/desactivar") { onPick(Action.Gyro(GyroToggleMode.TOGGLE)) }
                            Chip("Calibrar giroscopio") { onPick(Action.Calibrate) }
                            Chip("Ninguna") { onPick(Action.None) }
                        }
                    }
                }
            }
        },
        confirmButton = {
            if (tabs[tab] == "Teclado") TextButton(enabled = keys.isNotEmpty(), onClick = { onPick(Action.Keys(keys)) }) { Text("Usar teclas") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun Chip(label: String, onClick: () -> Unit) {
    FilterChip(selected = false, onClick = onClick, label = { Text(label) }, modifier = Modifier.padding(vertical = 2.dp))
}
