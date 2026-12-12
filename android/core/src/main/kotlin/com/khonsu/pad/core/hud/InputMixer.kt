package com.khonsu.pad.core.hud

import com.khonsu.pad.core.gyro.FlickStick
import com.khonsu.pad.core.profile.Action
import com.khonsu.pad.core.profile.AimOutput
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.GyroOutputMode
import com.khonsu.pad.core.profile.GyroToggleMode
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.StickOutput
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.PadButton
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt

/** Giro acumulado del giroscopio desde el último fotograma. */
data class GyroInput(val yawDeg: Float = 0f, val pitchDeg: Float = 0f, val yawRate: Float = 0f, val pitchRate: Float = 0f)

class MixResult(
    val state: ControllerState,
    val gyroActive: Boolean,
    /** Botones recién pulsados en este fotograma (para la vibración de confirmación). */
    val newPresses: Int,
    val calibrateRequested: Boolean,
)

/** Combina el táctil, el giroscopio y el perfil en un [ControllerState]. Con estado (contadores, flancos). */
class InputMixer {
    companion object {
        const val STICK_DEADZONE = 0.08f
        const val DIRECTION_THRESHOLD = 0.35f
        const val SPRINT_THRESHOLD = 0.92f
        private const val AIM_STICK_SMOOTH_SEC = 0.05f
        /** dp por centímetro físico (160 dp = 1 pulgada). */
        const val DP_PER_CM = 160f / 2.54f

        /** Cuentas de ratón por dp arrastrado según los ajustes (grados/cm si están definidos). */
        fun touchCountsPerDp(aim: com.khonsu.pad.core.profile.AimSettings): Float =
            if (aim.touchDegPerCm > 0f) aim.touchDegPerCm / DP_PER_CM * aim.countsPer360 / 360f else aim.touchSensitivity
    }

    private var mouseRemX = 0f
    private var mouseRemY = 0f
    private var mouseX = 0
    private var mouseY = 0
    private var wheel = 0
    private var prevPressed: Set<String> = emptySet()
    private var gyroToggled = false
    private val flicks = HashMap<String, FlickStick>()
    private val aimStick = HashMap<String, FloatArray>()

    /** Continúa los contadores acumulados de una sesión anterior (evita saltos del ratón en el PC). */
    fun seedCounters(mouseX: Int, mouseY: Int, wheel: Int) {
        this.mouseX = mouseX
        this.mouseY = mouseY
        this.wheel = wheel
        mouseRemX = 0f
        mouseRemY = 0f
    }

    fun reset() {
        prevPressed = emptySet()
        gyroToggled = false
        flicks.clear()
        aimStick.clear()
    }

    /** @param extraMouseX cuentas de ratón añadidas tal cual (p. ej. la prueba de 360°). */
    fun mix(profile: Profile, frame: TouchFrame, gyro: GyroInput, dt: Float, nowMs: Long, extraMouseX: Float = 0f): MixResult {
        val newly = frame.pressed - prevPressed
        prevPressed = frame.pressed
        val controls = profile.controls

        // --- Puerta del giroscopio ---
        var holdEnableExists = false
        var holdEnableHeld = false
        var holdDisableHeld = false
        var calibrate = false
        for (c in controls) {
            val a = c.action as? Action.Gyro
            if (c.action == Action.Calibrate && c.id in newly) calibrate = true
            if (a == null) continue
            when (a.mode) {
                GyroToggleMode.HOLD_TO_ENABLE -> { holdEnableExists = true; if (c.id in frame.pressed) holdEnableHeld = true }
                GyroToggleMode.HOLD_TO_DISABLE -> if (c.id in frame.pressed) holdDisableHeld = true
                GyroToggleMode.TOGGLE -> if (c.id in newly) gyroToggled = !gyroToggled
            }
        }
        val gyroActive = profile.gyro.enabled &&
            (if (holdEnableExists) holdEnableHeld else !gyroToggled) && !holdDisableHeld

        var buttons = 0
        var lt = 0
        var rt = 0
        var mouseButtons = 0
        val keys = sortedSetOf<Int>()
        var lx = 0f; var ly = 0f
        var rx = 0f; var ry = 0f
        var mdx = extraMouseX; var mdy = 0f
        val countsPerDeg = profile.aim.countsPer360 / 360f
        // Apuntando (clic derecho o LT): el giroscopio y el táctil usan el multiplicador de ADS.
        val ads = controls.any { c ->
            c.type == ControlType.BUTTON && c.id in frame.pressed &&
                (c.action == Action.Mouse(1) || c.action == Action.Trigger(left = true))
        }
        val aimScale = if (ads) profile.gyro.adsMultiplier else 1f
        val vertical = profile.gyro.verticalRatio

        // --- Botones ---
        for (c in controls) {
            if (c.type != ControlType.BUTTON || c.id !in frame.pressed) continue
            when (val a = c.action) {
                is Action.Pad -> buttons = buttons or a.button.bit
                is Action.Trigger -> if (a.left) lt = 255 else rt = 255
                is Action.Keys -> keys.addAll(a.vks.filter { it in 1..254 })
                is Action.Mouse -> mouseButtons = mouseButtons or (1 shl a.button.coerceIn(0, 4))
                is Action.Wheel -> if (c.id in newly) wheel += if (a.up) 120 else -120
                else -> {}
            }
        }

        // --- Sticks y crucetas ---
        for (c in controls) {
            val v = frame.sticks[c.id]
            if (c.stick is StickOutput.Flick) {
                val f = flicks.getOrPut(c.id) { FlickStick() }
                if (v == null) f.reset() else mdx += f.update(v.x, v.y, dt) * countsPerDeg
                continue
            }
            if (v == null) continue
            when (val s = c.stick) {
                is StickOutput.PadStick -> {
                    val d = deadzone(v)
                    if (s.left) { lx += d.x; ly += d.y } else { rx += d.x; ry += d.y }
                    // Correr: stick al borde y apuntando hacia delante (±45°).
                    if (s.sprint != null && v.length >= SPRINT_THRESHOLD && v.y >= v.length * 0.7f) buttons = buttons or s.sprint.bit
                }
                StickOutput.PadDpad -> {
                    val dir = directions(v)
                    if (dir and UP != 0) buttons = buttons or PadButton.DPAD_UP.bit
                    if (dir and DOWN != 0) buttons = buttons or PadButton.DPAD_DOWN.bit
                    if (dir and LEFT != 0) buttons = buttons or PadButton.DPAD_LEFT.bit
                    if (dir and RIGHT != 0) buttons = buttons or PadButton.DPAD_RIGHT.bit
                }
                is StickOutput.Keys -> {
                    val dir = directions(v)
                    if (dir and UP != 0) keys += s.up
                    if (dir and DOWN != 0) keys += s.down
                    if (dir and LEFT != 0) keys += s.left
                    if (dir and RIGHT != 0) keys += s.right
                    if (s.sprint != null && v.length >= SPRINT_THRESHOLD) keys += s.sprint
                }
                is StickOutput.Mouse -> {
                    val d = deadzone(v)
                    mdx += d.x * s.speed * dt
                    mdy -= d.y * s.speed * dt
                }
                else -> {}
            }
        }

        // --- Zonas de apuntado táctil ---
        val aimTargets = HashMap<String, AimOutput>()
        for (c in controls) if (c.type == ControlType.AIM_PAD) aimTargets[c.id] = c.aim
        aimTargets[TouchEngine.FREE_AIM] = profile.aim.freeAimOutput
        for ((id, output) in aimTargets) {
            val d = frame.aim[id] ?: Vec2.ZERO
            when (output) {
                AimOutput.MOUSE -> {
                    val k = touchCountsPerDp(profile.aim) * aimScale
                    mdx += d.x * k
                    mdy += d.y * k * vertical
                }
                AimOutput.RIGHT_STICK -> {
                    // Velocidad de arrastre → deflexión del stick, suavizada para que no tiemble.
                    val s = aimStick.getOrPut(id) { FloatArray(2) }
                    val max = profile.aim.touchStickMaxSpeed
                    val tx = if (dt > 0f) (d.x * aimScale / dt / max).coerceIn(-1f, 1f) else 0f
                    val ty = if (dt > 0f) (-d.y * aimScale * vertical / dt / max).coerceIn(-1f, 1f) else 0f
                    val k = min(1f, dt / AIM_STICK_SMOOTH_SEC)
                    s[0] += (tx - s[0]) * k
                    s[1] += (ty - s[1]) * k
                    if (abs(s[0]) < 0.01f && abs(s[1]) < 0.01f) { s[0] = 0f; s[1] = 0f }
                    rx += s[0]; ry += s[1]
                }
            }
        }

        // --- Giroscopio ---
        if (gyroActive) {
            when (profile.gyro.output) {
                GyroOutputMode.MOUSE -> {
                    mdx += gyro.yawDeg * countsPerDeg * aimScale
                    mdy -= gyro.pitchDeg * countsPerDeg * aimScale
                }
                GyroOutputMode.RIGHT_STICK -> {
                    val max = profile.gyro.stickMaxRate.coerceAtLeast(1f)
                    var vx = gyro.yawRate * aimScale / max
                    var vy = gyro.pitchRate * aimScale / max
                    val m = hypot(vx, vy)
                    if (m > 0.002f) {
                        val comp = profile.gyro.stickDeadzoneComp.coerceIn(0f, 0.5f)
                        val target = comp + (1f - comp) * min(m, 1f)
                        vx *= target / m; vy *= target / m
                        rx += vx; ry += vy
                    }
                }
            }
        }

        // --- Ratón: acumular con resto para no perder fracciones ---
        mouseRemX += mdx
        mouseRemY += mdy
        val ix = floor(mouseRemX).toInt()
        val iy = floor(mouseRemY).toInt()
        mouseRemX -= ix
        mouseRemY -= iy
        mouseX += ix
        mouseY += iy

        val state = ControllerState(
            timeMs = nowMs,
            buttons = buttons,
            lx = axis(lx), ly = axis(ly), rx = axis(rx), ry = axis(ry),
            lt = lt, rt = rt,
            mouseButtons = mouseButtons,
            mouseX = mouseX, mouseY = mouseY, wheel = wheel,
            flags = if (profile.usesGamepad) ControllerState.FLAG_GAMEPAD else 0,
            keys = keys.toIntArray(),
        )
        return MixResult(state, gyroActive, newly.size, calibrate)
    }

    private fun axis(v: Float): Int = (v.coerceIn(-1f, 1f) * 32767f).roundToInt()

    private fun deadzone(v: Vec2): Vec2 {
        val m = v.length
        if (m < STICK_DEADZONE) return Vec2.ZERO
        val k = ((m - STICK_DEADZONE) / (1f - STICK_DEADZONE)).coerceAtMost(1f) / m
        return Vec2(v.x * k, v.y * k)
    }

    private val UP = 1
    private val DOWN = 2
    private val LEFT = 4
    private val RIGHT = 8

    /** 8 direcciones por sectores de 45°: las diagonales activan dos teclas a la vez. */
    private fun directions(v: Vec2): Int {
        if (v.length < DIRECTION_THRESHOLD) return 0
        val angle = atan2(v.y.toDouble(), v.x.toDouble()) // 0 = derecha, π/2 = arriba
        val sector = ((angle / (PI / 4)).roundToInt() + 8) % 8
        return when (sector) {
            0 -> RIGHT
            1 -> RIGHT or UP
            2 -> UP
            3 -> UP or LEFT
            4 -> LEFT
            5 -> LEFT or DOWN
            6 -> DOWN
            else -> DOWN or RIGHT
        }
    }
}
