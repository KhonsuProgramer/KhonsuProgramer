package com.khonsu.pad.core.gyro

import kotlin.math.atan2
import kotlin.math.hypot

/**
 * Flick stick: al empujar el stick, la cámara gira enseguida hacia esa dirección
 * (arriba = delante, derecha = 90° a la derecha...). Al girar el stick en círculo, la cámara le sigue.
 * El giro vertical se deja al giroscopio. Devuelve grados de giro horizontal por paso.
 */
class FlickStick(
    private val threshold: Float = 0.9f,
    private val releaseThreshold: Float = 0.75f,
    private val flickTimeSec: Float = 0.1f,
) {
    private var active = false
    private var flickRemaining = 0f
    private var flickTotal = 0f
    private var flickElapsed = 0f
    private var lastAngle = 0f

    /** @param x,y stick en -1..1, arriba positivo. */
    fun update(x: Float, y: Float, dt: Float): Float {
        val mag = hypot(x, y)
        val angle = Math.toDegrees(atan2(x.toDouble(), y.toDouble())).toFloat()
        var out = 0f

        if (!active && mag >= threshold) {
            active = true
            flickTotal = angle
            flickRemaining = angle
            flickElapsed = 0f
            lastAngle = angle
        } else if (active && mag < releaseThreshold) {
            active = false
        } else if (active) {
            // Rotación del stick: seguir la diferencia de ángulo (con vuelta en ±180°).
            out += wrap(angle - lastAngle)
            lastAngle = angle
        }

        // Ejecutar el flick con una curva de salida suave a lo largo de flickTimeSec.
        if (flickRemaining != 0f) {
            flickElapsed += dt
            val p = (flickElapsed / flickTimeSec).coerceIn(0f, 1f)
            val eased = 1f - (1f - p) * (1f - p)
            val targetDone = flickTotal * eased
            val step = targetDone - (flickTotal - flickRemaining)
            out += step
            flickRemaining -= step
            if (p >= 1f) flickRemaining = 0f
        }
        return out
    }

    fun reset() {
        active = false
        flickRemaining = 0f
    }

    private fun wrap(d: Float): Float {
        var a = d
        while (a > 180f) a -= 360f
        while (a < -180f) a += 360f
        return a
    }
}
