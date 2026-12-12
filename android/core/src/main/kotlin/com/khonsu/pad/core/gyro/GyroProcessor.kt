package com.khonsu.pad.core.gyro

import com.khonsu.pad.core.profile.GyroAxisMode
import com.khonsu.pad.core.profile.GyroSettings
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sqrt

/** Resultado de un paso: rotación de cámara en grados (ya con sensibilidad) y velocidad en °/s. */
data class GyroStep(val yawDeg: Float, val pitchDeg: Float, val yawRate: Float, val pitchRate: Float) {
    companion object { val ZERO = GyroStep(0f, 0f, 0f, 0f) }
}

/**
 * Convierte la velocidad angular del móvil en giro de cámara.
 *
 * Entradas en el "marco de pantalla" (ya rotado según la orientación del móvil):
 *   x = derecha de la pantalla, y = arriba de la pantalla, z = sale de la pantalla hacia ti.
 *
 * Etapas: calibración (sesgo) → elección de ejes → reducción de temblor → suavizado suave por niveles
 * → aceleración (sensibilidad variable según la velocidad).
 */
class GyroProcessor(var settings: GyroSettings) {
    companion object {
        const val RAD_TO_DEG = 57.29578f
        /**
         * Calibración automática. Antes bastaba con girar a menos de 2,5 °/s durante 1,2 s para que el giro
         * se tomara por deriva y se absorbiera en ~0,1 s: al seguir despacio a un enemigo la cámara se paraba.
         * Ahora el móvil tiene que estar de verdad en reposo (media cerca del sesgo y poco ruido) y la
         * corrección es lenta, así que un giro lento y constante nunca se pierde.
         */
        private const val STILL_MEAN = 1.0f        // °/s: media (filtrada) máxima respecto al sesgo
        private const val STILL_NOISE = 0.8f       // °/s: ruido máximo (desviación típica)
        private const val STILL_TIME_SEC = 1.5f
        private const val MEAN_TAU_SEC = 0.25f
        private const val AUTO_CAL_TAU_SEC = 3f
        private const val SMOOTH_BUFFER = 64
        private const val PLAYER_YAW_RELAX = 1.41f
    }

    private val bias = FloatArray(3)
    private val mean = FloatArray(3)
    private var noiseVar = 0f
    private var stillTime = 0f
    private var manualCalTime = -1f
    private val manualSum = FloatArray(3)
    private var manualCount = 0

    private val smoothYaw = FloatArray(SMOOTH_BUFFER)
    private val smoothPitch = FloatArray(SMOOTH_BUFFER)
    private val smoothDt = FloatArray(SMOOTH_BUFFER)
    private var smoothIndex = 0

    /** Gravedad normalizada en el marco de pantalla (apunta hacia ARRIBA, como TYPE_GRAVITY de Android). */
    private val up = floatArrayOf(0f, 1f, 0f)

    val isCalibrating get() = manualCalTime >= 0f
    val currentBias: FloatArray get() = bias.copyOf()

    /** Calibración manual: deja el móvil quieto ~1 s. */
    fun startCalibration() {
        manualCalTime = 0f
        manualSum.fill(0f)
        manualCount = 0
    }

    fun setBias(b: FloatArray) { b.copyInto(bias) }

    fun updateGravity(gx: Float, gy: Float, gz: Float) {
        val n = sqrt(gx * gx + gy * gy + gz * gz)
        if (n < 1e-3f) return
        up[0] = gx / n; up[1] = gy / n; up[2] = gz / n
    }

    /** @param wx,wy,wz velocidad angular en rad/s (marco de pantalla). */
    fun update(wx: Float, wy: Float, wz: Float, dt: Float): GyroStep {
        if (dt <= 0f || dt > 0.1f) return GyroStep.ZERO
        val raw = floatArrayOf(wx * RAD_TO_DEG, wy * RAD_TO_DEG, wz * RAD_TO_DEG)

        // 1. Calibración
        if (manualCalTime >= 0f) {
            for (i in 0..2) manualSum[i] += raw[i]
            manualCount++
            manualCalTime += dt
            if (manualCalTime >= 1.0f && manualCount > 0) {
                for (i in 0..2) bias[i] = manualSum[i] / manualCount
                manualCalTime = -1f
            }
            return GyroStep.ZERO
        }
        val g = FloatArray(3) { raw[it] - bias[it] }
        val mag = sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2])
        if (settings.autoCalibrate) {
            val k = min(1f, dt / MEAN_TAU_SEC)
            var dev2 = 0f
            var off2 = 0f
            for (i in 0..2) {
                val d = raw[i] - mean[i]
                dev2 += d * d
                mean[i] += d * k
                val o = mean[i] - bias[i]
                off2 += o * o
            }
            noiseVar += (dev2 - noiseVar) * k
            val still = mag < 4f * STILL_MEAN && sqrt(off2) < STILL_MEAN && sqrt(noiseVar) < STILL_NOISE
            if (still) {
                stillTime += dt
                if (stillTime > STILL_TIME_SEC) {
                    val c = min(1f, dt / AUTO_CAL_TAU_SEC)
                    for (i in 0..2) bias[i] += (mean[i] - bias[i]) * c
                }
            } else {
                stillTime = 0f
            }
        }

        // 2. Ejes. Girar a la derecha = rotación negativa sobre "arriba"; inclinar la parte de arriba hacia ti = mirar arriba.
        var yaw = when (settings.axisMode) {
            GyroAxisMode.YAW -> -g[1]
            GyroAxisMode.ROLL -> -g[2]
            GyroAxisMode.YAW_ROLL -> -(g[1] + g[2])
            GyroAxisMode.PLAYER -> {
                // "Player space": proyectar sobre la vertical real (gravedad), con un margen de relajación.
                val worldYaw = g[1] * up[1] + g[2] * up[2]
                val limit = hypot(g[1], g[2])
                -sign(worldYaw) * min(abs(worldYaw) * PLAYER_YAW_RELAX, limit)
            }
        }
        var pitch = g[0]
        if (settings.invertX) yaw = -yaw
        if (settings.invertY) pitch = -pitch

        // 3. Reducción de temblor: escala suave por debajo del umbral (sin zona muerta brusca).
        val speed0 = hypot(yaw, pitch)
        if (settings.tightening > 0f && speed0 < settings.tightening) {
            val k = speed0 / settings.tightening
            yaw *= k; pitch *= k
        }

        // 4. Suavizado por niveles: solo afecta a movimientos lentos, los rápidos pasan directos.
        val (sy, sp) = smooth(yaw, pitch, dt)
        val t = settings.smoothThreshold
        val speed = hypot(yaw, pitch)
        val direct = if (t <= 0f) 1f else ((speed - t / 2f) / (t / 2f)).coerceIn(0f, 1f)
        yaw = yaw * direct + sy * (1f - direct)
        pitch = pitch * direct + sp * (1f - direct)

        // 5. Aceleración
        val range = (settings.maxThreshold - settings.minThreshold).coerceAtLeast(1e-3f)
        val f = ((speed - settings.minThreshold) / range).coerceIn(0f, 1f)
        val sens = settings.minSens + (settings.maxSens - settings.minSens) * f

        val yawRate = yaw * sens
        val pitchRate = pitch * sens * settings.verticalRatio
        return GyroStep(yawRate * dt, pitchRate * dt, yawRate, pitchRate)
    }

    private fun smooth(yaw: Float, pitch: Float, dt: Float): Pair<Float, Float> {
        smoothYaw[smoothIndex] = yaw
        smoothPitch[smoothIndex] = pitch
        smoothDt[smoothIndex] = dt
        smoothIndex = (smoothIndex + 1) % SMOOTH_BUFFER
        var acc = 0f
        var sy = 0f
        var sp = 0f
        var i = smoothIndex
        repeat(SMOOTH_BUFFER) {
            i = (i - 1 + SMOOTH_BUFFER) % SMOOTH_BUFFER
            val d = smoothDt[i]
            if (d <= 0f || acc >= settings.smoothTimeSec) return@repeat
            sy += smoothYaw[i] * d
            sp += smoothPitch[i] * d
            acc += d
        }
        return if (acc > 0f) (sy / acc) to (sp / acc) else yaw to pitch
    }
}
