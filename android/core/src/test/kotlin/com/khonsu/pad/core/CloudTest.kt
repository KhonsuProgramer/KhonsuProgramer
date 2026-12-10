package com.khonsu.pad.core

import com.khonsu.pad.core.hud.GyroInput
import com.khonsu.pad.core.hud.InputMixer
import com.khonsu.pad.core.hud.TouchEngine
import com.khonsu.pad.core.profile.Action
import com.khonsu.pad.core.profile.AimOutput
import com.khonsu.pad.core.profile.CloudConverter
import com.khonsu.pad.core.profile.ControlSpec
import com.khonsu.pad.core.profile.ControlType
import com.khonsu.pad.core.profile.Defaults
import com.khonsu.pad.core.profile.GyroOutputMode
import com.khonsu.pad.core.profile.ProfileCodec
import com.khonsu.pad.core.profile.ProfileTarget
import com.khonsu.pad.core.profile.StickOutput
import com.khonsu.pad.core.protocol.ControllerState
import com.khonsu.pad.core.protocol.PadButton
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class CloudTest {
    private val w = 2000f
    private val h = 1000f
    private val shooter = Defaults.cloudShooter()

    private fun engine() = TouchEngine { 0L }.apply { setScreen(w, h, 2f); setLayout(shooter.controls, shooter.aim.freeAimOnEmpty) }

    private fun action(p: com.khonsu.pad.core.profile.Profile, id: String) = p.controls.first { it.id == id }.action

    @Test
    fun fpsProfileConvertsToGamepadWithoutLosingControls() {
        val pc = Defaults.fpsKeyboardMouse()
        val r = CloudConverter.toCloud(pc, newId = "conv")
        val p = r.profile
        assertEquals(emptyList(), r.unmapped, "todas las teclas del perfil FPS tienen equivalente")
        assertEquals(ProfileTarget.CLOUD, p.target)
        assertEquals("conv", p.id)
        assertEquals(pc.controls.size, p.controls.size)
        assertEquals(Action.Trigger(left = false), action(p, "fire"))
        assertEquals(Action.Trigger(left = true), action(p, "ads"))
        assertEquals(Action.Pad(PadButton.A), action(p, "jump"))
        assertEquals(Action.Pad(PadButton.B), action(p, "crouch"))
        assertEquals(Action.Pad(PadButton.X), action(p, "reload"))
        assertEquals(Action.Pad(PadButton.RB), action(p, "grenade"))
        assertEquals(Action.Pad(PadButton.Y), action(p, "wup"))
        assertEquals(Action.Pad(PadButton.START), action(p, "esc"))
        assertEquals(StickOutput.PadStick(left = true, sprint = PadButton.L3), p.controls.first { it.id == "move" }.stick)
        assertEquals(GyroOutputMode.RIGHT_STICK, p.gyro.output)
        assertEquals(AimOutput.RIGHT_STICK, p.aim.freeAimOutput)
        // Posiciones y textos se conservan
        assertEquals(pc.controls.map { it.x to it.label }, p.controls.map { it.x to it.label })
        assertTrue(p.usesGamepad)
        // Y sobrevive al guardado
        assertEquals(p, ProfileCodec.fromJson(ProfileCodec.toJson(p)))
    }

    @Test
    fun keysWithoutEquivalentAreReported() {
        val pc = Defaults.fpsKeyboardMouse().let {
            it.copy(controls = it.controls + ControlSpec("j", ControlType.BUTTON, 0.5f, 0.5f, label = "Linterna", action = Action.Keys(listOf(0x4A))))
        }
        val r = CloudConverter.toCloud(pc)
        assertEquals(listOf("Linterna"), r.unmapped)
        assertEquals(Action.None, action(r.profile, "j"))
        // Combinación: vale la primera tecla con equivalente
        assertEquals(Action.Pad(PadButton.B), CloudConverter.toCloud(pc.copy(controls = listOf(
            ControlSpec("c", ControlType.BUTTON, 0.5f, 0.5f, action = Action.Keys(listOf(0x4A, 0x11)))))).profile.controls[0].action)
    }

    @Test
    fun xboxPcProfileConvertsUnchangedControls() {
        val pc = Defaults.xboxPc()
        val r = CloudConverter.toCloud(pc)
        assertEquals(emptyList(), r.unmapped)
        assertEquals(pc.controls, r.profile.controls)
    }

    @Test
    fun zoneJoystickAppearsWhereverYouTouchOnTheLeft() {
        val e = engine()
        val mixer = InputMixer()
        // Lejos del centro por defecto del stick, pero dentro de su zona
        val x = 0.04f * w
        val y = 0.95f * h
        e.down(1, x, y)
        var f = e.poll()
        assertEquals("move", f.markers.single().controlId)
        assertEquals(x, f.markers.single().stickCenterX)
        // Empujar hacia delante hasta el borde: stick izq. arriba + L3 (correr)
        e.move(1, x, y - 0.3f * h)
        var s = mixer.mix(shooter, e.poll(), GyroInput(), 0.004f, 0).state
        assertEquals(32767, s.ly)
        assertNotEquals(0, s.buttons and PadButton.L3.bit)
        assertEquals(ControllerState.FLAG_GAMEPAD, s.flags and ControllerState.FLAG_GAMEPAD)
        // De lado al borde: se mueve, pero sin correr
        e.move(1, x + 0.3f * h, y - 0.3f * h)
        e.move(1, x + 0.6f * h, y - 0.3f * h)
        s = mixer.mix(shooter, e.poll(), GyroInput(), 0.004f, 0).state
        assertTrue(s.lx > 30000)
        assertEquals(0, s.buttons and PadButton.L3.bit)
        e.up(1)
    }

    @Test
    fun rightSideSwipeLooksAndFireButtonsPullTrigger() {
        val e = engine()
        val mixer = InputMixer()
        // Deslizar en zona vacía de la derecha → stick derecho
        e.down(1, 0.55f * w, 0.30f * h)
        assertEquals(TouchEngine.FREE_AIM, e.poll().markers.single().controlId)
        e.move(1, 0.55f * w + 20f, 0.30f * h)
        var s = mixer.mix(shooter, e.poll(), GyroInput(), 0.004f, 0).state
        assertTrue(s.rx > 0)
        e.up(1)
        // Disparo izquierdo (encima de la zona del stick) → RT, no el stick
        e.down(2, 0.09f * w, 0.36f * h)
        s = mixer.mix(shooter, e.poll(), GyroInput(), 0.004f, 0).state
        assertEquals(255, s.rt)
        assertEquals(0, s.ly)
        e.up(2)
    }

    @Test
    fun shooterControlsDoNotOverlap() {
        val buttons = shooter.controls.filter { it.type != ControlType.STICK }
        for (i in buttons.indices) for (j in i + 1 until buttons.size) {
            val a = buttons[i]; val b = buttons[j]
            val dist = kotlin.math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
            assertTrue(dist >= (a.size + b.size) * h / 2f, "${a.id} se solapa con ${b.id}")
        }
    }
}
