package com.khonsu.pad.ui.hud

import android.annotation.SuppressLint
import android.os.Build
import android.view.MotionEvent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInteropFilter
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.khonsu.pad.core.hud.TouchEngine
import com.khonsu.pad.core.hud.Vec2
import com.khonsu.pad.core.profile.Action
import com.khonsu.pad.core.profile.AimOutput
import com.khonsu.pad.core.profile.ControlSpec
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.StickOutput
import com.khonsu.pad.game.HudUi
import com.khonsu.pad.ui.theme.KColors
import kotlin.math.abs
import kotlin.math.min

/** Entrada multitáctil del modo juego: pasa cada dedo al motor sin esperar al siguiente fotograma. */
@OptIn(ExperimentalComposeUiApi::class)
@SuppressLint("ModifierFactoryUnreferencedReceiver")
@Composable
fun Modifier.hudTouch(engine: TouchEngine): Modifier {
    val view = LocalView.current
    return this.pointerInteropFilter { ev ->
        val idx = ev.actionIndex
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                if (ev.actionMasked == MotionEvent.ACTION_DOWN && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    // Entrega los eventos táctiles en cuanto llegan (hasta 1 fotograma menos de latencia).
                    view.requestUnbufferedDispatch(ev)
                }
                engine.down(ev.getPointerId(idx).toLong(), ev.getX(idx), ev.getY(idx))
            }
            MotionEvent.ACTION_MOVE -> for (i in 0 until ev.pointerCount) {
                engine.move(ev.getPointerId(i).toLong(), ev.getX(i), ev.getY(i))
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> engine.up(ev.getPointerId(idx).toLong())
            MotionEvent.ACTION_CANCEL -> engine.cancelAll()
        }
        true
    }
}

@Composable
fun HudCanvas(
    profile: Profile,
    ui: HudUi,
    modifier: Modifier = Modifier,
    selectedId: String? = null,
    editMode: Boolean = false,
) {
    val measurer = rememberTextMeasurer()
    Canvas(modifier.fillMaxSize()) {
        if (profile.hud.edgeLighting && ui.gyroActive) drawEdgeLight(ui)
        val globalAlpha = (profile.hud.opacity * profile.hud.brightness).coerceIn(0.05f, 1.5f)
        for (c in profile.controls) {
            drawControl(c, ui, measurer, globalAlpha, c.id == selectedId, editMode, profile.hud.outline)
        }
        if (profile.hud.touchMarkers && !editMode) {
            for (m in ui.markers) {
                drawCircle(Color.White.copy(alpha = 0.25f), radius = 22.dp.toPx(), center = Offset(m.x, m.y))
                drawCircle(Color.White.copy(alpha = 0.6f), radius = 22.dp.toPx(), center = Offset(m.x, m.y), style = Stroke(1.5.dp.toPx()))
            }
        }
        if (ui.calibrating) {
            val text = "Calibrando… deja el móvil quieto"
            val layout = measurer.measure(text, TextStyle(color = KColors.Warn, fontSize = 16.sp, fontWeight = FontWeight.Bold))
            drawText(layout, topLeft = Offset((size.width - layout.size.width) / 2f, size.height * 0.3f))
        }
    }
}

private fun DrawScope.drawControl(
    c: ControlSpec,
    ui: HudUi,
    measurer: TextMeasurer,
    globalAlpha: Float,
    selected: Boolean,
    editMode: Boolean,
    outline: Boolean,
) {
    val base = Color(c.color)
    val alpha = (c.opacity * globalAlpha).coerceIn(0.05f, 1f)
    // Estilo minimalista: casi sin relleno en reposo, para ver el juego a través de los controles.
    val restFill = if (outline) 0.08f else 0.55f
    val center = Offset(c.x * size.width, c.y * size.height)
    val r = c.size * size.height / 2f
    val pressed = c.id in ui.pressed
    val stroke = Stroke(width = 2.dp.toPx())
    val strokeColor = Color.White.copy(alpha = (alpha + 0.25f).coerceAtMost(1f))

    when (c.type) {
        ControlType.BUTTON -> {
            drawCircle(base.copy(alpha = if (pressed) (alpha * 1.8f).coerceAtMost(0.95f) else alpha * restFill), r, center)
            drawCircle(strokeColor, r, center, style = stroke)
            drawLabel(measurer, labelFor(c), center, r * 1.7f, alpha, r)
        }
        ControlType.STICK -> {
            val marker = ui.markers.firstOrNull { it.controlId == c.id }
            val origin = if (c.floating && marker != null) Offset(marker.stickCenterX, marker.stickCenterY) else center
            val v = ui.sticks[c.id] ?: Vec2.ZERO
            if (c.floating && c.zone && editMode) {
                // Zona donde aparece el stick
                val zw = c.w * size.width
                val zh = c.h * size.height
                val tl = Offset(center.x - zw / 2, center.y - zh / 2)
                drawRoundRect(base.copy(alpha = 0.10f), tl, Size(zw, zh), CornerRadius(18.dp.toPx()))
                drawRoundRect(base.copy(alpha = 0.5f), tl, Size(zw, zh), CornerRadius(18.dp.toPx()), style = stroke)
            } else if (c.floating && !c.zone && marker == null) {
                // Zona de toque del stick flotante
                drawCircle(base.copy(alpha = alpha * 0.12f), r * 1.5f, center)
            }
            val keys = c.stick as? StickOutput.Keys
            if (keys != null) {
                drawMoveWheel(keys, v, origin, r, base, alpha, strokeColor, stroke, outline)
                if (marker == null && c.label.isNotBlank()) drawLabel(measurer, c.label, origin, r, alpha, r * 0.42f)
            } else {
                drawCircle(base.copy(alpha = alpha * if (outline) 0.06f else 0.35f), r, origin)
                drawCircle(strokeColor, r, origin, style = stroke)
                val knob = Offset(origin.x + v.x * r * 0.62f, origin.y - v.y * r * 0.62f)
                drawCircle(base.copy(alpha = if (marker != null) (alpha * 1.6f).coerceAtMost(0.9f) else alpha * 0.8f), r * 0.42f, knob)
                drawCircle(strokeColor, r * 0.42f, knob, style = stroke)
                drawLabel(measurer, c.label.ifBlank { stickLabel(c.stick) }, knob, r * 0.8f, alpha, r * 0.42f)
            }
        }
        ControlType.DPAD -> {
            val v = ui.sticks[c.id] ?: Vec2.ZERO
            val arm = r * 0.36f
            val dirs = listOf(Offset(0f, -1f) to (v.y > 0.35f), Offset(0f, 1f) to (v.y < -0.35f),
                Offset(-1f, 0f) to (v.x < -0.35f), Offset(1f, 0f) to (v.x > 0.35f))
            for ((d, on) in dirs) {
                val cx = center.x + d.x * r * 0.62f
                val cy = center.y + d.y * r * 0.62f
                val tl = Offset(cx - arm, cy - arm)
                val sz = Size(arm * 2, arm * 2)
                drawRoundRect(base.copy(alpha = if (on) (alpha * 1.8f).coerceAtMost(0.95f) else alpha * (if (outline) 0.08f else 0.5f)), tl, sz, CornerRadius(arm * 0.4f))
                drawRoundRect(strokeColor, tl, sz, CornerRadius(arm * 0.4f), style = stroke)
            }
        }
        ControlType.AIM_PAD -> {
            val w = c.w * size.width
            val h = c.h * size.height
            val tl = Offset(center.x - w / 2, center.y - h / 2)
            drawRoundRect(base.copy(alpha = alpha * 0.35f), tl, Size(w, h), CornerRadius(18.dp.toPx()))
            drawRoundRect(strokeColor.copy(alpha = alpha), tl, Size(w, h), CornerRadius(18.dp.toPx()), style = stroke)
            drawLabel(measurer, c.label.ifBlank { if (c.aim == AimOutput.MOUSE) "Apuntar (ratón)" else "Apuntar (stick)" },
                Offset(center.x, tl.y + 18.dp.toPx()), w, alpha, 14.dp.toPx())
        }
    }

    if (selected) {
        val rect = c.type == ControlType.AIM_PAD || c.type == ControlType.STICK && c.floating && c.zone
        val extentW = if (rect) c.w * size.width / 2 else r
        val extentH = if (rect) c.h * size.height / 2 else r
        drawRoundRect(KColors.Accent, Offset(center.x - extentW - 6, center.y - extentH - 6),
            Size(extentW * 2 + 12, extentH * 2 + 12), CornerRadius(10.dp.toPx()), style = Stroke(3.dp.toPx()))
    } else if (editMode) {
        drawCircle(Color.White.copy(alpha = 0.4f), 3.dp.toPx(), center)
    }
}

/**
 * Movimiento con teclas como rueda de 8 sectores (como los HUD de PC con giroscopio): se ilumina la dirección
 * activa y, si el stick corre, el arco de arriba. Mismos umbrales que [com.khonsu.pad.core.hud.InputMixer].
 */
private fun DrawScope.drawMoveWheel(
    keys: StickOutput.Keys, v: Vec2, origin: Offset, r: Float, base: Color, alpha: Float,
    strokeColor: Color, stroke: Stroke, outline: Boolean,
) {
    val active = KColors.Cyan
    drawCircle(base.copy(alpha = alpha * if (outline) 0.05f else 0.25f), r, origin)
    val len = v.length
    if (len >= com.khonsu.pad.core.hud.InputMixer.DIRECTION_THRESHOLD) {
        // Sector 0 = derecha y en sentido antihorario; en pantalla los ángulos van en sentido horario.
        val angle = Math.toDegrees(kotlin.math.atan2(v.y.toDouble(), v.x.toDouble())).toFloat()
        val sector = ((angle / 45f).let { kotlin.math.round(it) }.toInt() + 8) % 8
        drawArc(active.copy(alpha = 0.55f), -45f * sector - 22.5f, 45f, true, Offset(origin.x - r, origin.y - r), Size(r * 2, r * 2))
    }
    drawCircle(strokeColor, r, origin, style = stroke)
    for (i in 0 until 8) {
        val a = Math.toRadians((22.5 + 45.0 * i)).toFloat()
        val dir = Offset(kotlin.math.cos(a), -kotlin.math.sin(a))
        drawLine(strokeColor.copy(alpha = strokeColor.alpha * 0.6f), origin + dir * (r * 0.28f), origin + dir * r, stroke.width * 0.7f)
    }
    drawCircle(strokeColor.copy(alpha = strokeColor.alpha * 0.6f), r * 0.28f, origin, style = stroke)
    if (keys.sprint != null) {
        // Arco de correr: empuja hasta aquí hacia delante.
        val sprinting = len >= com.khonsu.pad.core.hud.InputMixer.SPRINT_THRESHOLD && v.y >= len * 0.7f
        val ar = r * 1.14f
        drawArc(
            if (sprinting) active else strokeColor.copy(alpha = strokeColor.alpha * 0.7f),
            -135f, 90f, false, Offset(origin.x - ar, origin.y - ar), Size(ar * 2, ar * 2),
            style = Stroke(width = stroke.width * if (sprinting) 2.5f else 1.4f, cap = androidx.compose.ui.graphics.StrokeCap.Round),
        )
    }
    // Dedo
    val knob = Offset(origin.x + v.x * r * 0.8f, origin.y - v.y * r * 0.8f)
    if (len > 0.01f) drawCircle(Color.White.copy(alpha = 0.5f), r * 0.16f, knob)
}

private fun DrawScope.drawLabel(measurer: TextMeasurer, text: String, center: Offset, maxWidth: Float, alpha: Float, r: Float) {
    if (text.isBlank()) return
    val style = TextStyle(color = Color.White.copy(alpha = (alpha + 0.35f).coerceAtMost(1f)), fontWeight = FontWeight.SemiBold)
    // Reduce la letra hasta que el texto quepa; solo si ni a 8 sp cabe, se recorta con "…".
    var size = (r / density * 0.55f).coerceIn(9f, 20f)
    val natural = measurer.measure(text, style.copy(fontSize = size.sp), maxLines = 1).size.width
    if (natural > maxWidth) size = (size * maxWidth / natural * 0.92f).coerceAtLeast(8f)
    val layout = measurer.measure(
        text,
        style.copy(fontSize = size.sp),
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        constraints = Constraints(maxWidth = maxWidth.toInt().coerceAtLeast(1)),
    )
    drawText(layout, topLeft = Offset(center.x - layout.size.width / 2f, center.y - layout.size.height / 2f))
}

/** Luz en los bordes según el giro: más intensa cuanto más rápido. */
private fun DrawScope.drawEdgeLight(ui: HudUi) {
    val thickness = 26.dp.toPx()
    fun intensity(rate: Float) = min(abs(rate) / 160f, 1f) * 0.75f
    val accent = KColors.Accent
    val yaw = ui.gyroYawRate
    val pitch = ui.gyroPitchRate
    if (abs(yaw) > 3f) {
        val a = intensity(yaw)
        if (yaw > 0) {
            drawRect(Brush.horizontalGradient(listOf(Color.Transparent, accent.copy(alpha = a)), startX = size.width - thickness, endX = size.width),
                Offset(size.width - thickness, 0f), Size(thickness, size.height))
        } else {
            drawRect(Brush.horizontalGradient(listOf(accent.copy(alpha = a), Color.Transparent), startX = 0f, endX = thickness),
                Offset.Zero, Size(thickness, size.height))
        }
    }
    if (abs(pitch) > 3f) {
        val a = intensity(pitch)
        if (pitch > 0) {
            drawRect(Brush.verticalGradient(listOf(accent.copy(alpha = a), Color.Transparent), startY = 0f, endY = thickness),
                Offset.Zero, Size(size.width, thickness))
        } else {
            drawRect(Brush.verticalGradient(listOf(Color.Transparent, accent.copy(alpha = a)), startY = size.height - thickness, endY = size.height),
                Offset(0f, size.height - thickness), Size(size.width, thickness))
        }
    }
}

fun labelFor(c: ControlSpec): String = c.label.ifBlank { actionLabel(c.action) }

fun actionLabel(a: Action): String = when (a) {
    Action.None -> "—"
    is Action.Pad -> a.button.label
    is Action.Trigger -> if (a.left) "LT" else "RT"
    is Action.Keys -> a.vks.joinToString("+") { com.khonsu.pad.core.input.WinKeys.label(it) }
    is Action.Mouse -> listOf("Clic izq.", "Clic der.", "Clic central", "Ratón X1", "Ratón X2").getOrElse(a.button) { "Ratón" }
    is Action.Wheel -> if (a.up) "Rueda ▲" else "Rueda ▼"
    is Action.Gyro -> when (a.mode) {
        com.khonsu.pad.core.profile.GyroToggleMode.HOLD_TO_ENABLE -> "Giro (mantener)"
        com.khonsu.pad.core.profile.GyroToggleMode.HOLD_TO_DISABLE -> "Pausa giro"
        com.khonsu.pad.core.profile.GyroToggleMode.TOGGLE -> "Giro on/off"
    }
    Action.Calibrate -> "Calibrar"
}

fun stickLabel(s: StickOutput?): String = when (s) {
    null -> ""
    is StickOutput.PadStick -> if (s.left) "L" else "R"
    StickOutput.PadDpad -> "Cruceta"
    is StickOutput.Keys -> listOf(s.up, s.left, s.down, s.right).joinToString("") { com.khonsu.pad.core.input.WinKeys.label(it).take(1) }
    is StickOutput.Mouse -> "Ratón"
    StickOutput.Flick -> "Flick"
}
