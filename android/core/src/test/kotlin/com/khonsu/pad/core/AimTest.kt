package com.khonsu.pad.core

import com.khonsu.pad.core.gyro.GyroProcessor
import com.khonsu.pad.core.hud.GyroInput
import com.khonsu.pad.core.hud.InputMixer
import com.khonsu.pad.core.hud.TouchEngine
import com.khonsu.pad.core.hud.TouchFrame
import com.khonsu.pad.core.hud.Vec2
import com.khonsu.pad.core.profile.CloudConverter
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.GyroAxisMode
import com.khonsu.pad.core.profile.GyroSettings
import com.khonsu.pad.core.profile.Games
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileCodec
import java.util.Random
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AimTest {
    private val rad = 1f / GyroProcessor.RAD_TO_DEG

    private fun idle() = TouchFrame(emptySet(), emptyMap(), emptyMap(), emptyList())

    /** Grados que gira la cámara del juego con esas cuentas de ratón. */
    private fun gameDegrees(counts: Int, p: Profile): Double {
        val g = Games.byId(p.aim.game)!!
        return counts * g.yawPerCount * p.aim.gameSens!!
    }

    /** Una cuenta de ratón en grados: la resolución máxima (el resto se acumula para el siguiente envío). */
    private fun stepDeg(p: Profile) = Games.byId(p.aim.game)!!.yawPerCount * p.aim.gameSens!!

    @Test
    fun gameSensitivityGivesExactCountsPer360() {
        assertEquals(3272.7f, Games.countsPer360(Games.apex, 5f), 0.1f)
        assertEquals(10909.1f, Games.countsPer360(Games.warzone, 5f), 0.1f)
        assertEquals(Games.countsPer360(Games.apex, 5f), Defaults.apexPc().aim.countsPer360)
    }

    @Test
    fun oneDegreeOfPhoneIsOneDegreeInGame() {
        for (base in listOf(Defaults.apexPc(), Defaults.warzonePc())) {
            val p = base.copy(gyro = base.gyro.copy(minSens = 1f, maxSens = 1f, verticalRatio = 1f))
            val s = InputMixer().mix(p, idle(), GyroInput(yawDeg = 30f), 0.004f, 0).state
            assertEquals(30.0, gameDegrees(s.mouseX, p), stepDeg(p), base.name)
        }
    }

    @Test
    fun touchDragUsesDegreesPerCentimetre() {
        val p = Defaults.apexPc() // 16 °/cm
        val frame = TouchFrame(emptySet(), emptyMap(), mapOf(TouchEngine.FREE_AIM to Vec2(InputMixer.DP_PER_CM, 0f)), emptyList())
        val s = InputMixer().mix(p, frame, GyroInput(), 0.004f, 0).state
        assertEquals(16.0, gameDegrees(s.mouseX, p), stepDeg(p))
        // Mismo arrastre en Warzone: mismos grados aunque las cuentas sean distintas
        val w = Defaults.warzonePc()
        val sw = InputMixer().mix(w, frame, GyroInput(), 0.004f, 0).state
        assertEquals(16.0, gameDegrees(sw.mouseX, w), stepDeg(w))
    }

    @Test
    fun adsMultiplierScalesGyroWhileAiming() {
        val base = Defaults.apexPc()
        val p = base.copy(gyro = base.gyro.copy(adsMultiplier = 0.5f))
        val hip = InputMixer().mix(p, idle(), GyroInput(yawDeg = 10f), 0.004f, 0).state.mouseX
        val aiming = TouchFrame(setOf("ads"), emptyMap(), emptyMap(), emptyList())
        val ads = InputMixer().mix(p, aiming, GyroInput(yawDeg = 10f), 0.004f, 0).state.mouseX
        assertEquals(hip / 2f, ads.toFloat(), 1f)
        assertTrue(aiming.pressed.isNotEmpty())
    }

    @Test
    fun verticalRatioSlowsPitchOnly() {
        val g = GyroProcessor(GyroSettings(axisMode = GyroAxisMode.YAW, minSens = 1f, maxSens = 1f, tightening = 0f,
            smoothThreshold = 0f, autoCalibrate = false, verticalRatio = 0.5f))
        val s = g.update(100f * rad, -100f * rad, 0f, 0.004f)
        assertEquals(100f, s.yawRate, 0.01f)
        assertEquals(50f, s.pitchRate, 0.01f)
    }

    /** El fallo de antes: seguir despacio a un objetivo (2 °/s) hacía que la calibración se comiera el giro. */
    @Test
    fun slowSteadyTrackingIsNotCalibratedAway() {
        val g = GyroProcessor(GyroSettings(axisMode = GyroAxisMode.YAW, minSens = 1f, maxSens = 1f, autoCalibrate = true))
        val rnd = Random(1)
        var total = 0f
        val dt = 0.0025f
        repeat((8f / dt).toInt()) { // 8 s a 2 °/s, con el ruido típico del sensor
            val noise = (rnd.nextGaussian() * 0.15).toFloat()
            total += g.update(noise * rad, -(2f + noise) * rad, noise * rad, dt).yawDeg
        }
        assertTrue(total > 15f, "debería girar ~16°, giró $total°")
    }

    @Test
    fun restingDriftIsRemoved() {
        val g = GyroProcessor(GyroSettings(axisMode = GyroAxisMode.YAW, minSens = 1f, maxSens = 1f, autoCalibrate = true))
        val rnd = Random(2)
        val dt = 0.0025f
        var last = 0f
        repeat((20f / dt).toInt()) { i -> // sesgo de 0,6 °/s con el móvil apoyado
            val n = (rnd.nextGaussian() * 0.1).toFloat()
            val s = g.update(n * rad, (0.6f + n) * rad, n * rad, dt)
            if (i > (19f / dt)) last += s.yawDeg
        }
        assertTrue(abs(last) < 0.1f, "deriva residual en el último segundo: $last°")
    }

    @Test
    fun shooterPresetsAreTidyAndConvertible() {
        for (p in listOf(Defaults.apexPc(), Defaults.warzonePc())) {
            val w = 2000f; val h = 900f
            val buttons = p.controls.filter { it.type == ControlType.BUTTON }
            for (i in buttons.indices) for (j in i + 1 until buttons.size) {
                val a = buttons[i]; val b = buttons[j]
                assertTrue(hypot((a.x - b.x) * w, (a.y - b.y) * h) >= (a.size + b.size) * h / 2f, "${p.name}: ${a.id} se solapa con ${b.id}")
            }
            // Centro superior libre para la píldora de estado
            assertTrue(p.controls.none { it.y < 0.2f && it.x in 0.36f..0.64f }, p.name)
            assertEquals(p.controls.size, p.controls.map { it.id }.toSet().size, "ids únicos")
            assertTrue(p.games.isNotEmpty() && p.hud.outline)
            assertEquals(p, ProfileCodec.fromJson(ProfileCodec.toJson(p)))
            val cloud = CloudConverter.toCloud(p).profile
            assertTrue(cloud.usesGamepad)
        }
    }
}
