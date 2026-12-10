package com.khonsu.pad.core.profile

import com.khonsu.pad.core.protocol.PadButton

/**
 * Convierte un perfil de PC en uno para la nube. En la nube el juego solo ve un mando Xbox,
 * así que las teclas y el ratón se traducen a su equivalente habitual en un shooter de consola.
 */
object CloudConverter {
    class Result(
        val profile: Profile,
        /** Controles que no tienen equivalente en el mando: quedan sin acción para asignarlos en el editor. */
        val unmapped: List<String>,
    )

    /** Tecla virtual de Windows → botón del mando. */
    private val keyMap: Map<Int, Action> = buildMap {
        fun pad(b: PadButton) = Action.Pad(b)
        put(0x20, pad(PadButton.A))                        // Espacio: saltar
        for (vk in listOf(0x43, 0x11, 0xA2, 0xA3, 0x5A)) put(vk, pad(PadButton.B)) // C, Ctrl, Z: agacharse
        for (vk in listOf(0x52, 0x45, 0x46)) put(vk, pad(PadButton.X))             // R, E, F: recargar / usar
        for (vk in listOf(0x31, 0x32)) put(vk, pad(PadButton.Y))                   // 1, 2: cambiar arma
        put(0x51, pad(PadButton.LB))                       // Q: táctica
        put(0x47, pad(PadButton.RB))                       // G: granada
        for (vk in listOf(0x10, 0xA0, 0xA1)) put(vk, pad(PadButton.L3))            // Shift: correr
        put(0x56, pad(PadButton.R3))                       // V: cuerpo a cuerpo
        put(0x33, pad(PadButton.DPAD_UP))                  // 3, 4, 5: objetos / rachas
        put(0x34, pad(PadButton.DPAD_RIGHT))
        put(0x35, pad(PadButton.DPAD_DOWN))
        put(0x1B, pad(PadButton.START))                    // Esc: menú
        for (vk in listOf(0x09, 0x4D)) put(vk, pad(PadButton.BACK))                // Tab, M: mapa / marcador
        put(0x26, pad(PadButton.DPAD_UP))                  // flechas
        put(0x28, pad(PadButton.DPAD_DOWN))
        put(0x25, pad(PadButton.DPAD_LEFT))
        put(0x27, pad(PadButton.DPAD_RIGHT))
    }

    fun mapKey(vk: Int): Action? = keyMap[vk]

    fun toCloud(pc: Profile, newId: String = ProfileCodec.newId()): Result {
        if (pc.target == ProfileTarget.CLOUD) return Result(pc, emptyList())
        val unmapped = ArrayList<String>()

        val controls = pc.controls.map { c ->
            when (c.type) {
                ControlType.BUTTON -> {
                    val action = convertAction(c.action)
                    if (action == null) {
                        unmapped += c.label.ifBlank { c.id }
                        c.copy(action = Action.None)
                    } else {
                        c.copy(action = action)
                    }
                }
                ControlType.STICK, ControlType.DPAD -> c.copy(stick = convertStick(c))
                ControlType.AIM_PAD -> c.copy(aim = AimOutput.RIGHT_STICK)
            }
        }

        val gyro = if (pc.gyro.output == GyroOutputMode.MOUSE) {
            // La sensibilidad de ratón no equivale a la de stick: se parte de los valores de nube.
            pc.gyro.copy(output = GyroOutputMode.RIGHT_STICK, minSens = 1.2f, maxSens = 2.2f)
        } else pc.gyro

        val profile = pc.copy(
            id = newId,
            name = "${pc.name} (nube)",
            target = ProfileTarget.CLOUD,
            controls = controls,
            gyro = gyro,
            aim = pc.aim.copy(freeAimOutput = AimOutput.RIGHT_STICK),
            games = emptyList(),
            cloudUrl = pc.cloudUrl ?: CloudServices.all.first().url,
        )
        return Result(profile, unmapped)
    }

    /** null si no hay equivalente. */
    private fun convertAction(a: Action): Action? = when (a) {
        is Action.Keys -> a.vks.firstNotNullOfOrNull { keyMap[it] }
        is Action.Mouse -> when (a.button) {
            0 -> Action.Trigger(left = false)   // clic izq.: disparar (RT)
            1 -> Action.Trigger(left = true)    // clic der.: apuntar (LT)
            2 -> Action.Pad(PadButton.R3)
            3 -> Action.Pad(PadButton.LB)
            4 -> Action.Pad(PadButton.RB)
            else -> null
        }
        is Action.Wheel -> Action.Pad(PadButton.Y) // rueda: cambiar arma
        else -> a // mando, gatillos, giroscopio, calibrar, ninguna: ya valen en la nube
    }

    private fun convertStick(c: ControlSpec): StickOutput? = when (val s = c.stick) {
        is StickOutput.Keys -> when {
            c.type == ControlType.DPAD -> StickOutput.PadDpad
            // Flechas → cruceta; WASD (u otras) → stick izquierdo, con correr si lo tenía.
            s.up == 0x26 && s.down == 0x28 -> if (c.type == ControlType.STICK) StickOutput.PadStick(left = true) else StickOutput.PadDpad
            else -> StickOutput.PadStick(left = true, sprint = if (s.sprint != null) PadButton.L3 else null)
        }
        is StickOutput.Mouse, StickOutput.Flick -> StickOutput.PadStick(left = false)
        else -> s
    }
}
