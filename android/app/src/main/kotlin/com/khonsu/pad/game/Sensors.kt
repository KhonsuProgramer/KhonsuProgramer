package com.khonsu.pad.game

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Surface
import com.khonsu.pad.core.gyro.GyroProcessor
import com.khonsu.pad.core.hud.GyroInput
import com.khonsu.pad.core.profile.GyroSettings

/**
 * Lee el giroscopio a la máxima frecuencia, lo pasa al marco de pantalla según la rotación
 * y acumula el giro procesado hasta que el bucle de entrada lo recoge.
 */
class GyroSource(context: Context) : SensorEventListener {
    private val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val gyroSensor: Sensor? = sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val gravitySensor: Sensor? = sm.getDefaultSensor(Sensor.TYPE_GRAVITY) ?: sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val processor = GyroProcessor(GyroSettings())
    private var thread: HandlerThread? = null
    private var lastTs = 0L
    private val lock = Any()
    private var accYaw = 0f
    private var accPitch = 0f
    private var rateYaw = 0f
    private var ratePitch = 0f
    private val grav = FloatArray(3)

    val available get() = gyroSensor != null

    /** Surface.ROTATION_* de la pantalla actual. */
    @Volatile var rotation: Int = Surface.ROTATION_90

    var settings: GyroSettings
        get() = processor.settings
        set(v) { processor.settings = v }

    val isCalibrating get() = processor.isCalibrating

    fun start() {
        if (gyroSensor == null || thread != null) return
        val t = HandlerThread("KhonsuPad-gyro", android.os.Process.THREAD_PRIORITY_URGENT_DISPLAY).apply { start() }
        thread = t
        val h = Handler(t.looper)
        lastTs = 0L
        sm.registerListener(this, gyroSensor, 2500, h) // 400 Hz si el hardware lo permite
        gravitySensor?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME, h) }
    }

    fun stop() {
        sm.unregisterListener(this)
        thread?.quitSafely()
        thread = null
    }

    fun calibrate() = processor.startCalibration()

    /** Devuelve el giro acumulado desde la última llamada y lo reinicia. */
    fun take(): GyroInput = synchronized(lock) {
        val r = GyroInput(accYaw, accPitch, rateYaw, ratePitch)
        accYaw = 0f; accPitch = 0f
        r
    }

    private fun toScreen(x: Float, y: Float, z: Float): Triple<Float, Float, Float> = when (rotation) {
        Surface.ROTATION_90 -> Triple(-y, x, z)
        Surface.ROTATION_180 -> Triple(-x, -y, z)
        Surface.ROTATION_270 -> Triple(y, -x, z)
        else -> Triple(x, y, z)
    }

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_GYROSCOPE -> {
                val dt = if (lastTs == 0L) 0f else (e.timestamp - lastTs) / 1e9f
                lastTs = e.timestamp
                val (x, y, z) = toScreen(e.values[0], e.values[1], e.values[2])
                val step = processor.update(x, y, z, dt)
                synchronized(lock) {
                    accYaw += step.yawDeg
                    accPitch += step.pitchDeg
                    rateYaw = step.yawRate
                    ratePitch = step.pitchRate
                }
            }
            Sensor.TYPE_GRAVITY, Sensor.TYPE_ACCELEROMETER -> {
                // Con acelerómetro, un filtro paso bajo aproxima la gravedad.
                val a = if (e.sensor.type == Sensor.TYPE_GRAVITY) 1f else 0.1f
                for (i in 0..2) grav[i] += (e.values[i] - grav[i]) * a
                val (x, y, z) = toScreen(grav[0], grav[1], grav[2])
                processor.updateGravity(x, y, z)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}

/** Vibración: confirmación de pulsación y vibración del juego (rumble). */
class Haptics(context: Context) {
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }
    @Volatile private var rumbling = false
    private var lastTickNs = 0L

    fun tick() {
        val v = vibrator ?: return
        if (rumbling) return
        val now = System.nanoTime()
        if (now - lastTickNs < 30_000_000L) return
        lastTickNs = now
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            v.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK))
        } else {
            v.vibrate(VibrationEffect.createOneShot(12, 90))
        }
    }

    /** large/small en 0..255. 0/0 detiene. La vibración se mantiene hasta el siguiente cambio. */
    fun rumble(large: Int, small: Int, durationMs: Long = 4000) {
        val v = vibrator ?: return
        val amp = maxOf(large, (small * 0.6f).toInt()).coerceIn(0, 255)
        if (amp < 8) {
            if (rumbling) v.cancel()
            rumbling = false
            return
        }
        rumbling = true
        val a = if (v.hasAmplitudeControl()) amp.coerceAtLeast(1) else VibrationEffect.DEFAULT_AMPLITUDE
        v.vibrate(VibrationEffect.createOneShot(durationMs, a))
    }

    fun stop() {
        rumbling = false
        vibrator?.cancel()
    }
}
