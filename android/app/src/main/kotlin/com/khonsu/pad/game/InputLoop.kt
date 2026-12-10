package com.khonsu.pad.game

import com.khonsu.pad.core.hud.GyroInput
import com.khonsu.pad.core.hud.InputMixer
import com.khonsu.pad.core.hud.TouchEngine
import com.khonsu.pad.core.hud.TouchMarker
import com.khonsu.pad.core.hud.Vec2
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.protocol.ControllerState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.locks.LockSupport

/** Lo que el HUD necesita para dibujarse. */
data class HudUi(
    val pressed: Set<String> = emptySet(),
    val sticks: Map<String, Vec2> = emptyMap(),
    val markers: List<TouchMarker> = emptyList(),
    val gyroActive: Boolean = false,
    val gyroYawRate: Float = 0f,
    val gyroPitchRate: Float = 0f,
    val calibrating: Boolean = false,
)

/**
 * Bucle de entrada a 250 Hz en un hilo propio: táctil + giroscopio → perfil → estado → destino.
 * Independiente del destino (PC o nube).
 */
class InputLoop(
    private val gyro: GyroSource?,
    private val haptics: Haptics?,
) {
    companion object {
        private const val PERIOD_NS = 4_000_000L
        private const val UI_PERIOD_NS = 16_000_000L
    }

    val touch = TouchEngine()
    private val mixer = InputMixer()
    @Volatile var profile: Profile? = null
        private set
    @Volatile var sink: ((ControllerState) -> Unit)? = null
    @Volatile private var running = false
    private var thread: Thread? = null
    @Volatile private var injectedMouseX = 0f
    @Volatile private var lastState = ControllerState()

    private val _ui = MutableStateFlow(HudUi())
    val ui: StateFlow<HudUi> = _ui

    fun setProfile(p: Profile) {
        profile = p
        touch.setLayout(p.controls, p.aim.freeAimOnEmpty)
        gyro?.settings = p.gyro
        synchronized(mixer) { mixer.reset() }
    }

    /** Prueba de calibración: gira exactamente 360° según el perfil (repartido en ~1 s). */
    fun test360() {
        injectedMouseX += profile?.aim?.countsPer360 ?: 0f
    }

    /** Continúa los contadores del ratón de un estado ya enviado (misma conexión, otra pantalla). */
    fun seedFrom(state: ControllerState?) {
        if (state == null) return
        synchronized(mixer) { mixer.seedCounters(state.mouseX, state.mouseY, state.wheel) }
        lastState = state
    }

    fun start() {
        if (running) return
        running = true
        gyro?.start()
        thread = Thread(::loop, "KhonsuPad-input").apply { priority = Thread.MAX_PRIORITY; isDaemon = true; start() }
    }

    /** Para el bucle y suelta todo en el destino, conservando los contadores del ratón. Idempotente. */
    fun stop() {
        if (!running) return
        running = false
        thread?.let { LockSupport.unpark(it); runCatching { it.join(100) } }
        thread = null
        gyro?.stop()
        touch.cancelAll()
        val l = lastState
        sink?.invoke(ControllerState(timeMs = l.timeMs, mouseX = l.mouseX, mouseY = l.mouseY, wheel = l.wheel, flags = l.flags))
    }

    private fun loop() {
        var last = System.nanoTime()
        var lastUi = 0L
        var injectedLeft = 0f
        while (running) {
            val now = System.nanoTime()
            val dt = ((now - last) / 1e9f).coerceIn(0.0005f, 0.05f)
            last = now
            val p = profile
            if (p != null) {
                val frame = touch.poll()
                val g = gyro?.take() ?: GyroInput()
                // Prueba de 360°: una vuelta completa repartida en ~1 s.
                if (injectedMouseX != 0f) { injectedLeft += injectedMouseX; injectedMouseX = 0f }
                var extra = 0f
                if (injectedLeft > 0f) {
                    extra = minOf(injectedLeft, p.aim.countsPer360 * dt)
                    injectedLeft -= extra
                }
                val r = synchronized(mixer) {
                    mixer.mix(p, frame, g, dt, System.currentTimeMillis() and 0xFFFFFFFFL, extra)
                }
                lastState = r.state
                sink?.invoke(r.state)
                if (r.newPresses > 0 && p.hud.hapticOnPress) haptics?.tick()
                if (r.calibrateRequested) gyro?.calibrate()
                if (now - lastUi >= UI_PERIOD_NS) {
                    lastUi = now
                    val ui = HudUi(frame.pressed, frame.sticks, frame.markers, r.gyroActive && gyro?.available == true,
                        g.yawRate, g.pitchRate, gyro?.isCalibrating == true)
                    if (ui != _ui.value) _ui.value = ui
                }
            }
            LockSupport.parkNanos(this, PERIOD_NS)
        }
    }
}
