package com.khonsu.pad.ui

import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.ui.text.input.KeyboardType
import com.khonsu.pad.core.hud.InputMixer
import com.khonsu.pad.core.profile.Games

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.KhonsuApp
import com.khonsu.pad.core.profile.AimOutput
import com.khonsu.pad.core.profile.GyroAxisMode
import com.khonsu.pad.core.profile.GyroOutputMode
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.game.GyroSource
import com.khonsu.pad.ui.theme.KColors
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.math.roundToInt

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(nav: Navigator, profileId: String) {
    val store = KhonsuApp.instance.profiles
    var profile by remember { mutableStateOf(store.get(profileId)) }
    val p = profile ?: run { CenterNotice("Perfil no encontrado"); return }
    fun save(n: Profile) { profile = n; store.save(n) }
    val g = p.gyro
    val a = p.aim
    val h = p.hud
    val pc = p.target == ProfileTarget.PC

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.back() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Atrás") }
            Column {
                Text("Ajustes", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(p.name, color = KColors.Muted, fontSize = 13.sp)
            }
        }

        GyroPreview(p)

        if (pc) GameSection(p, ::save)

        SectionTitle("Giroscopio")
        LabeledSwitch("Apuntar con giroscopio", g.enabled) { save(p.copy(gyro = g.copy(enabled = it))) }
        Text("Salida", color = KColors.Muted, fontSize = 13.sp)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (pc) FilterChip(g.output == GyroOutputMode.MOUSE, { save(p.copy(gyro = g.copy(output = GyroOutputMode.MOUSE))) }, { Text("Ratón (más preciso)") })
            FilterChip(g.output == GyroOutputMode.RIGHT_STICK, { save(p.copy(gyro = g.copy(output = GyroOutputMode.RIGHT_STICK))) }, { Text("Stick derecho") })
        }
        Text("Ejes", color = KColors.Muted, fontSize = 13.sp)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(GyroAxisMode.PLAYER to "Automático (gravedad)", GyroAxisMode.YAW to "Girar", GyroAxisMode.ROLL to "Inclinar",
                GyroAxisMode.YAW_ROLL to "Girar + inclinar").forEach { (m, l) ->
                FilterChip(g.axisMode == m, { save(p.copy(gyro = g.copy(axisMode = m))) }, { Text(l) })
            }
        }
        LabeledSwitch("Invertir horizontal", g.invertX) { save(p.copy(gyro = g.copy(invertX = it))) }
        LabeledSwitch("Invertir vertical", g.invertY) { save(p.copy(gyro = g.copy(invertY = it))) }
        LabeledSlider("Sensibilidad lenta", g.minSens, 0.1f..8f, { "%.1f×".format(it) },
            "Para apuntar con precisión al moverte despacio") { save(p.copy(gyro = g.copy(minSens = it, maxSens = maxOf(it, g.maxSens)))) }
        LabeledSlider("Sensibilidad rápida", g.maxSens, 0.1f..12f, { "%.1f×".format(it) },
            "Para girar rápido. Igual a la lenta = sin aceleración") { save(p.copy(gyro = g.copy(maxSens = maxOf(it, g.minSens)))) }
        LabeledSlider("Velocidad para sensibilidad rápida", g.maxThreshold, 10f..300f, { "${it.roundToInt()} °/s" }) {
            save(p.copy(gyro = g.copy(maxThreshold = maxOf(it, g.minThreshold + 1f))))
        }
        LabeledSlider("Anti-temblor", g.tightening, 0f..8f, { "%.1f °/s".format(it) },
            "Reduce el pulso de la mano sin zona muerta brusca") { save(p.copy(gyro = g.copy(tightening = it))) }
        LabeledSlider("Suavizado", g.smoothThreshold, 0f..20f, { "%.0f °/s".format(it) },
            "Suaviza solo los movimientos lentos; los rápidos van directos") { save(p.copy(gyro = g.copy(smoothThreshold = it))) }
        LabeledSlider("Sensibilidad vertical", g.verticalRatio, 0.3f..1.5f, { "${(it * 100).roundToInt()}%" },
            "Respecto a la horizontal. Algo menos del 100% ayuda a no perder la altura de la mira") {
            save(p.copy(gyro = g.copy(verticalRatio = (it * 20f).roundToInt() / 20f)))
        }
        LabeledSlider("Multiplicador al apuntar (ADS)", g.adsMultiplier, 0.2f..1.5f, { "${(it * 100).roundToInt()}%" },
            "Mientras mantienes Mira (clic derecho o LT), para el giroscopio y el táctil") {
            save(p.copy(gyro = g.copy(adsMultiplier = (it * 20f).roundToInt() / 20f)))
        }
        LabeledSwitch("Calibración automática", g.autoCalibrate, "Corrige la deriva solo cuando el móvil está en reposo") {
            save(p.copy(gyro = g.copy(autoCalibrate = it)))
        }
        if (g.output == GyroOutputMode.RIGHT_STICK) {
            LabeledSlider("Giro máximo del stick", g.stickMaxRate, 60f..900f, { "${it.roundToInt()} °/s" },
                "Velocidad de giro que equivale a empujar el stick a tope") { save(p.copy(gyro = g.copy(stickMaxRate = it))) }
            LabeledSlider("Compensar zona muerta del juego", g.stickDeadzoneComp, 0f..0.5f, { "${(it * 100).roundToInt()}%" },
                "Súbelo si los movimientos pequeños no hacen nada en el juego") { save(p.copy(gyro = g.copy(stickDeadzoneComp = it))) }
        }

        SectionTitle("Apuntado")
        if (pc) {
            if (Games.byId(a.game) == null) {
                LabeledSlider("Cuentas de ratón por vuelta (360°)", a.countsPer360, 300f..60000f, { "${it.roundToInt()}" },
                    "Calíbralo con «Prueba de 360°» en el menú de juego, o elige tu juego arriba para calcularlo exacto") {
                    save(p.copy(aim = a.copy(countsPer360 = (it / 10f).roundToInt() * 10f)))
                }
            }
            // Grados por centímetro: la cámara táctil se siente igual en cualquier juego.
            val degPerCm = if (a.touchDegPerCm > 0f) a.touchDegPerCm else
                a.touchSensitivity * InputMixer.DP_PER_CM * 360f / a.countsPer360.coerceAtLeast(1f)
            LabeledSlider("Cámara táctil", degPerCm.coerceIn(2f, 60f), 2f..60f, { "%.0f° por cm".format(it) },
                "Cuánto gira la cámara al arrastrar 1 cm en la zona de apuntado") {
                save(p.copy(aim = a.copy(touchDegPerCm = it.roundToInt().toFloat())))
            }
        }
        LabeledSwitch("Apuntar en zonas vacías", a.freeAimOnEmpty, "Arrastra en cualquier zona libre de la mitad derecha") {
            save(p.copy(aim = a.copy(freeAimOnEmpty = it)))
        }
        if (pc) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(a.freeAimOutput == AimOutput.MOUSE, { save(p.copy(aim = a.copy(freeAimOutput = AimOutput.MOUSE))) }, { Text("Como ratón") })
                FilterChip(a.freeAimOutput == AimOutput.RIGHT_STICK, { save(p.copy(aim = a.copy(freeAimOutput = AimOutput.RIGHT_STICK))) }, { Text("Como stick derecho") })
            }
        }
        LabeledSlider("Velocidad táctil para stick a tope", a.touchStickMaxSpeed, 300f..4000f, { "${it.roundToInt()} dp/s" }) {
            save(p.copy(aim = a.copy(touchStickMaxSpeed = it)))
        }

        SectionTitle("HUD")
        LabeledSlider("Opacidad general", h.opacity, 0.1f..1.5f, { "${(it * 100).roundToInt()}%" }) { save(p.copy(hud = h.copy(opacity = it))) }
        LabeledSlider("Brillo", h.brightness, 0.3f..1.5f, { "${(it * 100).roundToInt()}%" }) { save(p.copy(hud = h.copy(brightness = it))) }
        LabeledSwitch("Estilo minimalista", h.outline, "Controles solo con contorno: tapan menos el juego") { save(p.copy(hud = h.copy(outline = it))) }
        LabeledSwitch("Marcadores de toque", h.touchMarkers) { save(p.copy(hud = h.copy(touchMarkers = it))) }
        LabeledSwitch("Luz en los bordes al girar", h.edgeLighting, "Indica la dirección y la velocidad del giroscopio") {
            save(p.copy(hud = h.copy(edgeLighting = it)))
        }
        LabeledSwitch("Vibrar al pulsar", h.hapticOnPress) { save(p.copy(hud = h.copy(hapticOnPress = it))) }
        LabeledSwitch("Ajustar a la rejilla en el editor", h.snapToGrid) { save(p.copy(hud = h.copy(snapToGrid = it))) }
    }
}

/** Vista en vivo del giroscopio con los ajustes actuales, para afinarlos sin entrar al juego. */
@Composable
private fun GyroPreview(p: Profile) {
    val context = LocalContext.current
    val gyro = remember { GyroSource(context) }
    var yaw by remember { mutableFloatStateOf(0f) }
    var pitch by remember { mutableFloatStateOf(0f) }
    var calibrating by remember { mutableStateOf(false) }
    val view = LocalView.current
    LaunchedEffect(p.gyro) { gyro.settings = p.gyro }
    DisposableEffect(Unit) {
        @Suppress("DEPRECATION")
        gyro.rotation = view.display?.rotation ?: 0
        gyro.start()
        onDispose { gyro.stop() }
    }
    LaunchedEffect(Unit) {
        while (true) {
            val s = gyro.take()
            yaw = s.yawRate; pitch = s.pitchRate
            calibrating = gyro.isCalibrating
            delay(50)
        }
    }
    Card(colors = CardDefaults.cardColors(containerColor = KColors.Surface), shape = RoundedCornerShape(16.dp), modifier = Modifier.padding(top = 8.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (!gyro.available) {
                Text("Este móvil no tiene giroscopio.", color = KColors.Warn)
                return@Column
            }
            Text(if (calibrating) "Calibrando… deja el móvil quieto" else "Mueve el móvil para probar", color = KColors.Muted, fontSize = 13.sp)
            RateBar("Horizontal", yaw)
            RateBar("Vertical", pitch)
            OutlinedButton(onClick = { gyro.calibrate() }) { Text("Calibrar ahora") }
        }
    }
}

@Composable
private fun RateBar(label: String, rate: Float) {
    val frac = (abs(rate) / 300f).coerceIn(0f, 1f)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.padding(end = 8.dp), fontSize = 12.sp, color = KColors.Muted)
        Box(Modifier.weight(1f).height(10.dp).background(KColors.SurfaceHigh, RoundedCornerShape(5.dp))) {
            Row(Modifier.fillMaxSize()) {
                val left = rate < 0
                Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.CenterEnd) {
                    if (left) Box(Modifier.fillMaxWidth(frac).fillMaxHeight().background(KColors.Accent, RoundedCornerShape(5.dp)))
                }
                Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.CenterStart) {
                    if (!left) Box(Modifier.fillMaxWidth(frac).fillMaxHeight().background(KColors.Accent, RoundedCornerShape(5.dp)))
                }
            }
        }
        Text("${rate.roundToInt()}°/s", Modifier.padding(start = 8.dp), fontSize = 12.sp)
    }
}

/** Juego y sensibilidad: con la sensibilidad del juego se calcula la conversión exacta (1° de móvil = 1° en el juego). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GameSection(p: Profile, save: (Profile) -> Unit) {
    val a = p.aim
    val game = Games.byId(a.game)
    SectionTitle("Juego y sensibilidad")
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (g in Games.all) {
            FilterChip(game?.id == g.id, {
                // Al elegir el juego también se asocian sus ejecutables para el cambio automático de perfil.
                save(p.copy(aim = Games.apply(a, g, a.gameSens?.takeIf { game?.id == g.id } ?: g.defaultSens),
                    games = (p.games + g.exes).distinct()))
            }, { Text(g.name) })
        }
        FilterChip(game == null, { save(p.copy(aim = a.copy(game = null, gameSens = null))) }, { Text("Otro (a mano)") })
    }
    if (game == null) return
    var text by remember(game.id) { mutableStateOf("%s".format(a.gameSens ?: game.defaultSens)) }
    OutlinedTextField(
        text,
        { t ->
            text = t
            t.replace(',', '.').toFloatOrNull()?.takeIf { it > 0f && it < 1000f }?.let { save(p.copy(aim = Games.apply(a, game, it))) }
        },
        Modifier.fillMaxWidth().padding(top = 6.dp),
        label = { Text("Sensibilidad del ratón en ${game.name}") },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    )
    val step = Games.stepDegrees(game, a.gameSens ?: game.defaultSens)
    Text(
        "1° de móvil = 1° en el juego × la sensibilidad del giroscopio. Vuelta completa: ${a.countsPer360.roundToInt()} cuentas. " +
            "Cada cuenta gira %.3f°".format(step) +
            if (step > 0.05) ": para más precisión en movimientos pequeños baja la sensibilidad del juego (y escribe aquí la misma)." else ".",
        color = if (step > 0.05) KColors.Warn else KColors.Muted, fontSize = 12.sp,
    )
    Text(game.tips, color = KColors.Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
}
