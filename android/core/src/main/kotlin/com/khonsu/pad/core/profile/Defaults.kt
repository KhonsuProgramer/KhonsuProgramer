package com.khonsu.pad.core.profile

import com.khonsu.pad.core.protocol.PadButton

object Defaults {
    private const val PURPLE = 0xFF7C5CFF
    private const val RED = 0xFFFF5470
    private const val GREEN = 0xFF46D28C
    private const val BLUE = 0xFF4DA3FF
    private const val YELLOW = 0xFFFFC547
    private const val WHITE = 0xFFFFFFFF

    private fun key(vk: Int) = Action.Keys(listOf(vk))

    fun fpsKeyboardMouse() = Profile(
        id = "fps-kbm",
        name = "FPS · Teclado y ratón",
        controls = listOf(
            ControlSpec("move", ControlType.STICK, 0.14f, 0.68f, size = 0.40f, label = "WASD",
                stick = StickOutput.Keys(0x57, 0x53, 0x41, 0x44, sprint = 0x10), floating = true, color = PURPLE),
            ControlSpec("fire", ControlType.BUTTON, 0.83f, 0.56f, size = 0.21f, label = "Disparar", action = Action.Mouse(0), dragToAim = true, color = RED),
            ControlSpec("ads", ControlType.BUTTON, 0.94f, 0.34f, size = 0.15f, label = "Apuntar", action = Action.Mouse(1), color = BLUE),
            ControlSpec("jump", ControlType.BUTTON, 0.93f, 0.78f, size = 0.16f, label = "Saltar", action = key(0x20)),
            ControlSpec("crouch", ControlType.BUTTON, 0.81f, 0.86f, size = 0.13f, label = "Agach.", action = key(0x43)),
            ControlSpec("reload", ControlType.BUTTON, 0.70f, 0.78f, size = 0.12f, label = "R", action = key(0x52)),
            ControlSpec("use", ControlType.BUTTON, 0.72f, 0.38f, size = 0.12f, label = "E", action = key(0x45)),
            ControlSpec("grenade", ControlType.BUTTON, 0.60f, 0.88f, size = 0.11f, label = "G", action = key(0x47)),
            ControlSpec("w1", ControlType.BUTTON, 0.215f, 0.10f, size = 0.10f, label = "1", action = key(0x31)),
            ControlSpec("w2", ControlType.BUTTON, 0.275f, 0.10f, size = 0.10f, label = "2", action = key(0x32)),
            ControlSpec("w3", ControlType.BUTTON, 0.335f, 0.10f, size = 0.10f, label = "3", action = key(0x33)),
            ControlSpec("wup", ControlType.BUTTON, 0.67f, 0.10f, size = 0.09f, label = "▲", action = Action.Wheel(true)),
            ControlSpec("wdown", ControlType.BUTTON, 0.73f, 0.10f, size = 0.09f, label = "▼", action = Action.Wheel(false)),
            ControlSpec("esc", ControlType.BUTTON, 0.05f, 0.09f, size = 0.09f, label = "Esc", action = key(0x1B)),
            ControlSpec("tab", ControlType.BUTTON, 0.13f, 0.09f, size = 0.09f, label = "Tab", action = key(0x09)),
            ControlSpec("gyro", ControlType.BUTTON, 0.33f, 0.88f, size = 0.12f, label = "Pausa",
                action = Action.Gyro(GyroToggleMode.HOLD_TO_DISABLE), color = YELLOW),
        ),
        gyro = GyroSettings(output = GyroOutputMode.MOUSE),
        aim = AimSettings(freeAimOnEmpty = true),
        games = listOf("cs2.exe", "VALORANT-Win64-Shipping.exe", "r5apex.exe", "FortniteClient-Win64-Shipping.exe"),
    )

    private fun xboxControls(): List<ControlSpec> = listOf(
        ControlSpec("ls", ControlType.STICK, 0.15f, 0.62f, size = 0.36f, label = "L", stick = StickOutput.PadStick(left = true), color = PURPLE),
        ControlSpec("rs", ControlType.STICK, 0.68f, 0.78f, size = 0.28f, label = "R", stick = StickOutput.PadStick(left = false), color = PURPLE),
        ControlSpec("dpad", ControlType.DPAD, 0.36f, 0.80f, size = 0.26f, stick = StickOutput.PadDpad),
        ControlSpec("a", ControlType.BUTTON, 0.88f, 0.72f, size = 0.14f, label = "A", action = Action.Pad(PadButton.A), color = GREEN),
        ControlSpec("b", ControlType.BUTTON, 0.955f, 0.55f, size = 0.14f, label = "B", action = Action.Pad(PadButton.B), color = RED),
        ControlSpec("x", ControlType.BUTTON, 0.805f, 0.55f, size = 0.14f, label = "X", action = Action.Pad(PadButton.X), color = BLUE),
        ControlSpec("y", ControlType.BUTTON, 0.88f, 0.38f, size = 0.14f, label = "Y", action = Action.Pad(PadButton.Y), color = YELLOW),
        ControlSpec("lt", ControlType.BUTTON, 0.07f, 0.12f, size = 0.13f, label = "LT", action = Action.Trigger(left = true)),
        ControlSpec("lb", ControlType.BUTTON, 0.17f, 0.12f, size = 0.12f, label = "LB", action = Action.Pad(PadButton.LB)),
        ControlSpec("rb", ControlType.BUTTON, 0.83f, 0.12f, size = 0.12f, label = "RB", action = Action.Pad(PadButton.RB)),
        ControlSpec("rt", ControlType.BUTTON, 0.93f, 0.12f, size = 0.13f, label = "RT", action = Action.Trigger(left = false), dragToAim = true),
        ControlSpec("view", ControlType.BUTTON, 0.42f, 0.26f, size = 0.09f, label = "View", action = Action.Pad(PadButton.BACK)),
        ControlSpec("guide", ControlType.BUTTON, 0.50f, 0.26f, size = 0.09f, label = "Xbox", action = Action.Pad(PadButton.GUIDE)),
        ControlSpec("menu", ControlType.BUTTON, 0.58f, 0.26f, size = 0.09f, label = "Menu", action = Action.Pad(PadButton.START)),
        ControlSpec("l3", ControlType.BUTTON, 0.28f, 0.42f, size = 0.10f, label = "L3", action = Action.Pad(PadButton.L3)),
        ControlSpec("r3", ControlType.BUTTON, 0.58f, 0.60f, size = 0.10f, label = "R3", action = Action.Pad(PadButton.R3)),
        ControlSpec("gyro", ControlType.BUTTON, 0.50f, 0.42f, size = 0.11f, label = "Giro", action = Action.Gyro(GyroToggleMode.TOGGLE), color = YELLOW),
    )

    fun xboxPc() = Profile(
        id = "xbox-pc",
        name = "Mando Xbox (PC)",
        controls = xboxControls(),
        gyro = GyroSettings(output = GyroOutputMode.RIGHT_STICK, minSens = 1.2f, maxSens = 2.2f),
        aim = AimSettings(freeAimOnEmpty = true, freeAimOutput = AimOutput.RIGHT_STICK),
    )

    fun cloud(name: String = "Nube · Mando", url: String = CloudServices.all.first().url) = Profile(
        id = "cloud-pad",
        name = name,
        target = ProfileTarget.CLOUD,
        controls = xboxControls(),
        gyro = GyroSettings(output = GyroOutputMode.RIGHT_STICK, minSens = 1.2f, maxSens = 2.2f),
        aim = AimSettings(freeAimOnEmpty = true, freeAimOutput = AimOutput.RIGHT_STICK),
        hud = HudSettings(opacity = 0.85f),
        cloudUrl = url,
    )

    /**
     * HUD al estilo de los shooters de móvil, para juegos en la nube con mando:
     * joystick flotante en toda la zona izquierda, deslizar a la derecha para mirar,
     * disparo a ambos lados y correr automático al llevar el stick al borde.
     */
    fun cloudShooter(url: String = CloudServices.all.first().url) = Profile(
        id = "cloud-shooter",
        name = "Shooter móvil (nube)",
        target = ProfileTarget.CLOUD,
        controls = listOf(
            // El stick va primero: los botones encima de su zona tienen prioridad.
            ControlSpec("move", ControlType.STICK, 0.17f, 0.70f, size = 0.30f, w = 0.40f, h = 0.62f, label = "Mover",
                stick = StickOutput.PadStick(left = true, sprint = PadButton.L3), floating = true, zone = true, color = PURPLE, opacity = 0.45f),
            ControlSpec("fire", ControlType.BUTTON, 0.80f, 0.62f, size = 0.20f, label = "Disparar",
                action = Action.Trigger(left = false), dragToAim = true, color = RED),
            ControlSpec("fire-left", ControlType.BUTTON, 0.09f, 0.36f, size = 0.14f, label = "Disparar",
                action = Action.Trigger(left = false), dragToAim = true, color = RED),
            ControlSpec("ads", ControlType.BUTTON, 0.93f, 0.42f, size = 0.15f, label = "Mira",
                action = Action.Trigger(left = true), dragToAim = true, color = BLUE),
            ControlSpec("jump", ControlType.BUTTON, 0.93f, 0.78f, size = 0.15f, label = "Saltar", action = Action.Pad(PadButton.A)),
            ControlSpec("crouch", ControlType.BUTTON, 0.82f, 0.88f, size = 0.12f, label = "Agach.", action = Action.Pad(PadButton.B)),
            ControlSpec("reload", ControlType.BUTTON, 0.69f, 0.80f, size = 0.11f, label = "Recargar", action = Action.Pad(PadButton.X)),
            ControlSpec("swap", ControlType.BUTTON, 0.50f, 0.90f, size = 0.12f, label = "Cambiar", action = Action.Pad(PadButton.Y)),
            ControlSpec("grenade", ControlType.BUTTON, 0.70f, 0.42f, size = 0.11f, label = "Granada", action = Action.Pad(PadButton.RB), color = YELLOW),
            ControlSpec("tactical", ControlType.BUTTON, 0.80f, 0.30f, size = 0.10f, label = "Táctica", action = Action.Pad(PadButton.LB)),
            ControlSpec("melee", ControlType.BUTTON, 0.62f, 0.55f, size = 0.10f, label = "Golpe", action = Action.Pad(PadButton.R3)),
            ControlSpec("dpad", ControlType.DPAD, 0.70f, 0.14f, size = 0.20f, stick = StickOutput.PadDpad, opacity = 0.45f),
            ControlSpec("map", ControlType.BUTTON, 0.05f, 0.09f, size = 0.09f, label = "Mapa", action = Action.Pad(PadButton.BACK)),
            ControlSpec("menu", ControlType.BUTTON, 0.13f, 0.09f, size = 0.09f, label = "Menú", action = Action.Pad(PadButton.START)),
            ControlSpec("gyro", ControlType.BUTTON, 0.21f, 0.09f, size = 0.09f, label = "Giro",
                action = Action.Gyro(GyroToggleMode.TOGGLE), color = YELLOW),
        ),
        gyro = GyroSettings(output = GyroOutputMode.RIGHT_STICK, minSens = 1.2f, maxSens = 2.2f),
        aim = AimSettings(freeAimOnEmpty = true, freeAimOutput = AimOutput.RIGHT_STICK, touchStickMaxSpeed = 1100f),
        hud = HudSettings(opacity = 0.85f),
        cloudUrl = url,
    )

    /** Una tecla del HUD de shooter: etiqueta y acción en una posición fija. */
    private class Slot(val id: String, val x: Float, val y: Float, val size: Float, val color: Long = WHITE)

    // Disposición común de los perfiles de shooter de PC (giroscopio como ratón, estilo minimalista).
    // La parte central superior queda libre para la píldora de estado.
    private val slotMap = Slot("map", 0.05f, 0.09f, 0.09f)
    private val slotInv = Slot("inv", 0.13f, 0.09f, 0.09f)
    private val slotEsc = Slot("esc", 0.21f, 0.09f, 0.09f)
    private val slotCal = Slot("cal", 0.29f, 0.09f, 0.09f)
    private val slotW1 = Slot("w1", 0.67f, 0.09f, 0.09f)
    private val slotW2 = Slot("w2", 0.74f, 0.09f, 0.09f)
    private val slotUlt = Slot("ult", 0.91f, 0.17f, 0.11f, YELLOW)
    private val slotTac = Slot("tac", 0.80f, 0.30f, 0.10f)
    private val slotPing = Slot("ping", 0.60f, 0.30f, 0.10f)
    private val slotUse = Slot("use", 0.70f, 0.42f, 0.11f)
    private val slotNade = Slot("nade", 0.62f, 0.57f, 0.10f)
    private val slotMelee = Slot("melee", 0.58f, 0.74f, 0.10f)
    private val slotReload = Slot("reload", 0.69f, 0.80f, 0.11f)
    private val slotHeal = Slot("heal", 0.48f, 0.88f, 0.11f, GREEN)
    private val slotCrouch = Slot("crouch", 0.82f, 0.88f, 0.12f)
    private val slotJump = Slot("jump", 0.93f, 0.77f, 0.15f)

    private fun btn(s: Slot, label: String, action: Action) =
        ControlSpec(s.id, ControlType.BUTTON, s.x, s.y, size = s.size, label = label, action = action, color = s.color, opacity = 0.6f)

    private fun shooterPc(id: String, name: String, game: GameInfo, extra: List<ControlSpec>) = Profile(
        id = id,
        name = name,
        controls = listOf(
            // Rueda de movimiento de 8 sectores en toda la zona izquierda; llevarla al borde hacia delante = correr.
            ControlSpec("move", ControlType.STICK, 0.16f, 0.66f, size = 0.34f, w = 0.33f, h = 0.62f, label = "",
                stick = StickOutput.Keys(0x57, 0x53, 0x41, 0x44, sprint = 0x10), floating = true, zone = true, color = PURPLE, opacity = 0.5f),
            ControlSpec("fire", ControlType.BUTTON, 0.80f, 0.60f, size = 0.19f, label = "Disparar", action = Action.Mouse(0), dragToAim = true, color = RED, opacity = 0.6f),
            ControlSpec("fire-left", ControlType.BUTTON, 0.08f, 0.27f, size = 0.12f, label = "Disparar", action = Action.Mouse(0), dragToAim = true, color = RED, opacity = 0.6f),
            ControlSpec("ads", ControlType.BUTTON, 0.93f, 0.42f, size = 0.15f, label = "Mira", action = Action.Mouse(1), dragToAim = true, color = BLUE, opacity = 0.6f),
            btn(slotJump, "Saltar", key(0x20)),
            btn(slotReload, "Recargar", key(0x52)),
            btn(slotUse, "Usar", key(0x45)),
            btn(slotTac, "Táctica", key(0x51)),
            btn(slotMelee, "Golpe", key(0x56)),
            btn(slotPing, "Ping", Action.Mouse(2)),
            btn(slotEsc, "Esc", key(0x1B)),
            btn(slotCal, "Calibrar", Action.Calibrate),
            // "Embrague": mientras lo mantienes, el giroscopio se pausa para recolocar el móvil.
            ControlSpec("gyro", ControlType.BUTTON, 0.36f, 0.88f, size = 0.11f, label = "Pausa",
                action = Action.Gyro(GyroToggleMode.HOLD_TO_DISABLE), color = YELLOW, opacity = 0.6f),
        ) + extra,
        gyro = GyroSettings(
            output = GyroOutputMode.MOUSE, axisMode = GyroAxisMode.PLAYER,
            minSens = 1.6f, maxSens = 3.2f, minThreshold = 8f, maxThreshold = 90f,
            tightening = 2f, smoothThreshold = 5f, smoothTimeSec = 0.06f, verticalRatio = 0.85f,
        ),
        aim = Games.apply(AimSettings(freeAimOnEmpty = true, freeAimOutput = AimOutput.MOUSE, touchDegPerCm = 16f), game, game.defaultSens),
        hud = HudSettings(outline = true),
        games = game.exes,
    )

    fun apexPc() = shooterPc("apex-pc", "Apex Legends (PC)", Games.apex, listOf(
        btn(slotCrouch, "Agach.", key(0x11)),
        btn(slotUlt, "Ulti", key(0x5A)),
        btn(slotNade, "Granada", key(0x47)),
        btn(slotHeal, "Curar", key(0x34)),
        btn(slotW1, "1", key(0x31)),
        btn(slotW2, "2", key(0x32)),
        btn(slotMap, "Mapa", key(0x4D)),
        btn(slotInv, "Mochila", key(0x09)),
    ))

    /** Las teclas de Warzone cambian entre temporadas: se puede reasignar cualquiera en el editor. */
    fun warzonePc() = shooterPc("warzone-pc", "Warzone (PC)", Games.warzone, listOf(
        btn(slotCrouch, "Agach.", key(0x43)),
        btn(slotUlt, "Tumbarse", key(0x11)),
        btn(slotNade, "Letal", key(0x47)),
        btn(slotHeal, "Placa", key(0x34)),
        btn(slotW1, "Cambiar", Action.Wheel(up = true)),
        btn(slotW2, "Mejora", key(0x58)),
        btn(slotMap, "Mapa", key(0x4D)),
        btn(slotInv, "Marcador", key(0x09)),
    ))

    fun all() = listOf(fpsKeyboardMouse(), xboxPc(), cloud(), cloudShooter(), apexPc(), warzonePc())

    /** Plantillas para "Añadir control" en el editor. */
    fun newControl(type: ControlType, target: ProfileTarget): ControlSpec {
        val id = ProfileCodec.newId()
        val pad = target == ProfileTarget.CLOUD
        return when (type) {
            ControlType.BUTTON -> ControlSpec(id, type, 0.5f, 0.5f, size = 0.13f, label = if (pad) "A" else "Espacio",
                action = if (pad) Action.Pad(PadButton.A) else key(0x20), color = WHITE)
            ControlType.STICK -> ControlSpec(id, type, 0.5f, 0.5f, size = 0.32f,
                stick = if (pad) StickOutput.PadStick(true) else StickOutput.Keys(0x57, 0x53, 0x41, 0x44, 0x10), color = PURPLE)
            ControlType.DPAD -> ControlSpec(id, type, 0.5f, 0.5f, size = 0.26f,
                stick = if (pad) StickOutput.PadDpad else StickOutput.Keys(0x26, 0x28, 0x25, 0x27))
            ControlType.AIM_PAD -> ControlSpec(id, type, 0.72f, 0.5f, w = 0.4f, h = 0.6f, label = "Apuntar",
                aim = if (pad) AimOutput.RIGHT_STICK else AimOutput.MOUSE, opacity = 0.15f)
        }
    }
}

data class CloudService(val name: String, val url: String)

object CloudServices {
    val all = listOf(
        CloudService("GeForce NOW", "https://play.geforcenow.com/"),
        CloudService("Xbox Cloud Gaming", "https://www.xbox.com/play"),
        CloudService("Boosteroid", "https://cloud.boosteroid.com/"),
        CloudService("Amazon Luna", "https://luna.amazon.com/"),
    )
}
