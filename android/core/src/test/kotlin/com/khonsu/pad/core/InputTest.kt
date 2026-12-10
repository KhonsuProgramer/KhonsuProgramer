package com.khonsu.pad.core

import com.khonsu.pad.core.gyro.FlickStick
import com.khonsu.pad.core.gyro.GyroProcessor
import com.khonsu.pad.core.hud.GyroInput
import com.khonsu.pad.core.hud.InputMixer
import com.khonsu.pad.core.hud.TouchEngine
import com.khonsu.pad.core.profile.Action
import com.khonsu.pad.core.profile.ControlSpec
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.GyroAxisMode
import com.khonsu.pad.core.profile.GyroSettings
import com.khonsu.pad.core.profile.GyroToggleMode
import com.khonsu.pad.core.profile.Profile
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.StickOutput
import com.khonsu.pad.core.protocol.PadButton
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class InputTest {
    private var now = 0L
    private fun engine(vararg controls: ControlSpec, freeAim: Boolean = false) =
        TouchEngine { now }.apply { setScreen(2000f, 1000f, 2f); setLayout(controls.toList(), freeAim) }

    private val wasd = ControlSpec("move", ControlType.STICK, 0.2f, 0.5f, size = 0.4f,
        stick = StickOutput.Keys(0x57, 0x53, 0x41, 0x44, sprint = 0x10))
    private val jump = ControlSpec("jump", ControlType.BUTTON, 0.8f, 0.5f, size = 0.2f, action = Action.Keys(listOf(0x20)))
    private val crouch = ControlSpec("crouch", ControlType.BUTTON, 0.9f, 0.5f, size = 0.15f, action = Action.Keys(listOf(0x43)))

    @Test
    fun stickDiagonalPressesTwoKeysAndSprintAtEdge() {
        val e = engine(wasd)
        val p = Profile("t", "t", controls = listOf(wasd))
        val mixer = InputMixer()
        e.down(1, 400f, 500f)
        e.move(1, 400f + 70f, 500f - 70f) // radio = 200 px → ~0.5 en diagonal arriba-derecha
        var keys = mixer.mix(p, e.poll(), GyroInput(), 0.01f, 0).state.keys
        assertContentEquals(intArrayOf(0x44, 0x57), keys)
        e.move(1, 400f, 290f) // fuera del radio, arriba
        keys = mixer.mix(p, e.poll(), GyroInput(), 0.01f, 0).state.keys
        assertContentEquals(intArrayOf(0x10, 0x57), keys)
        e.up(1)
        assertEquals(0, mixer.mix(p, e.poll(), GyroInput(), 0.01f, 0).state.keys.size)
    }

    @Test
    fun quickTapLastsAtLeastMinimumDuration() {
        val e = engine(jump)
        e.down(1, 1600f, 500f)
        e.up(1)
        assertTrue("jump" in e.poll().pressed)
        now += TouchEngine.MIN_PRESS_NS + 1
        assertFalse("jump" in e.poll().pressed)
    }

    @Test
    fun slidingBetweenButtonsTransfersThePress() {
        val e = engine(jump, crouch)
        e.down(1, 1600f, 500f)
        now += TouchEngine.MIN_PRESS_NS * 2
        e.move(1, 1800f, 500f)
        val f = e.poll()
        assertTrue("crouch" in f.pressed)
        assertFalse("jump" in f.pressed)
    }

    @Test
    fun toggleButtonLatches() {
        val t = jump.copy(toggle = true)
        val e = engine(t)
        e.down(1, 1600f, 500f); e.up(1)
        now += TouchEngine.MIN_PRESS_NS * 2
        assertTrue("jump" in e.poll().pressed)
        e.down(2, 1600f, 500f); e.up(2)
        assertFalse("jump" in e.poll().pressed)
    }

    @Test
    fun freeAimProducesFractionalMouseWithoutLoss() {
        val e = engine(freeAim = true)
        val p = Profile("t", "t").let { it.copy(aim = it.aim.copy(touchSensitivity = 0.3f)) }
        val mixer = InputMixer()
        e.down(1, 1500f, 500f)
        var last = 0
        repeat(10) {
            e.move(1, 1500f + (it + 1) * 2f, 500f) // 1 dp por paso × 0.3 = 0.3 cuentas
            last = mixer.mix(p, e.poll(), GyroInput(), 0.01f, 0).state.mouseX
        }
        assertEquals(3, last) // 10 × 0.3 = 3, sin perder los decimales
        e.down(2, 100f, 500f) // mitad izquierda: no apunta
        e.move(2, 300f, 500f)
        assertEquals(3, mixer.mix(p, e.poll(), GyroInput(), 0.01f, 0).state.mouseX)
    }

    @Test
    fun seededCountersContinueWithoutJump() {
        val p = Profile("t", "t")
        val mixer = InputMixer()
        mixer.seedCounters(5000, -300, 240)
        val s = mixer.mix(p, engine().poll(), GyroInput(yawDeg = 0.5f), 0.01f, 0).state
        assertEquals(5005, s.mouseX)
        assertEquals(-300, s.mouseY)
        assertEquals(240, s.wheel)
    }

    @Test
    fun gyroHoldToDisableActsAsClutch() {
        val clutch = ControlSpec("g", ControlType.BUTTON, 0.5f, 0.5f, size = 0.2f, action = Action.Gyro(GyroToggleMode.HOLD_TO_DISABLE))
        val p = Profile("t", "t", controls = listOf(clutch))
        val e = engine(clutch)
        val mixer = InputMixer()
        val turn = GyroInput(yawDeg = 1f)
        assertEquals(10, mixer.mix(p, e.poll(), turn, 0.01f, 0).state.mouseX) // 3600/360 = 10 cuentas por grado
        e.down(1, 1000f, 500f)
        val r = mixer.mix(p, e.poll(), turn, 0.01f, 0)
        assertFalse(r.gyroActive)
        assertEquals(10, r.state.mouseX)
    }

    @Test
    fun padDefaultsSetGamepadFlagAndButtons() {
        val p = Defaults.xboxPc()
        assertTrue(p.usesGamepad)
        val e = TouchEngine { now }.apply { setScreen(2000f, 1000f, 2f); setLayout(p.controls, false) }
        val a = p.controls.first { it.id == "a" }
        e.down(1, a.x * 2000f, a.y * 1000f)
        val s = InputMixer().mix(p, e.poll(), GyroInput(), 0.01f, 0).state
        assertEquals(PadButton.A.bit, s.buttons and PadButton.A.bit)
        assertTrue(s.wantsGamepad)
        assertFalse(Defaults.fpsKeyboardMouse().usesGamepad)
    }

    @Test
    fun gyroDirectionsAndCalibration() {
        val g = GyroProcessor(GyroSettings(axisMode = GyroAxisMode.YAW, minSens = 1f, maxSens = 1f, tightening = 0f, smoothThreshold = 0f, autoCalibrate = false))
        // Girar a la derecha (rotación negativa sobre el eje "arriba" de la pantalla) → yaw positivo.
        var yaw = 0f
        repeat(100) { yaw += g.update(0f, -Math.toRadians(90.0).toFloat(), 0f, 0.01f).yawDeg }
        assertTrue(abs(yaw - 90f) < 0.5f, "yaw=$yaw")
        // Sesgo constante: tras calibrar, quieto = 0.
        g.startCalibration()
        repeat(120) { g.update(0.01f, 0.02f, -0.01f, 0.01f) }
        val s = g.update(0.01f, 0.02f, -0.01f, 0.01f)
        assertTrue(abs(s.yawDeg) < 1e-4f && abs(s.pitchDeg) < 1e-4f)
    }

    @Test
    fun playerSpaceUsesGravityWhenPhoneIsFlat() {
        val g = GyroProcessor(GyroSettings(axisMode = GyroAxisMode.PLAYER, minSens = 1f, maxSens = 1f, tightening = 0f, smoothThreshold = 0f, autoCalibrate = false))
        g.updateGravity(0f, 0f, 9.8f) // boca arriba sobre la mesa
        // Girar en sentido horario visto desde arriba = rotación negativa sobre z → girar a la derecha.
        val s = g.update(0f, 0f, -1f, 0.01f)
        assertTrue(s.yawRate > 50f, "yawRate=${s.yawRate}")
    }

    @Test
    fun flickStickTurnsTowardsDirection() {
        val f = FlickStick()
        var total = 0f
        repeat(30) { total += f.update(1f, 0f, 0.01f) } // derecha a tope
        assertTrue(abs(total - 90f) < 0.01f, "total=$total")
        // Rotar el stick de derecha (90°) a abajo (180°) suma 90° más.
        total += f.update(0.7071f, -0.7071f, 0.01f)
        total += f.update(0f, -1f, 0.01f)
        assertTrue(abs(total - 180f) < 0.1f, "total=$total")
    }

    @Test
    fun shareCodeRoundTrip() {
        for (p in Defaults.all()) {
            val code = ProfileCodec.toShareCode(p)
            assertTrue(code.length < 2000, "código de ${p.name}: ${code.length}")
            val back = ProfileCodec.fromShareCode(code)
            assertEquals(p.copy(id = back.id), back)
        }
        val fromJson = ProfileCodec.fromShareCode(ProfileCodec.toJson(Defaults.xboxPc()))
        assertEquals(Defaults.xboxPc().controls, fromJson.controls)
    }
}
