package com.khonsu.pad.core.profile

import com.khonsu.pad.core.protocol.PadButton
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Qué hace un botón al pulsarlo. */
@Serializable
sealed interface Action {
    @Serializable @SerialName("none")
    data object None : Action

    @Serializable @SerialName("pad")
    data class Pad(val button: PadButton) : Action

    @Serializable @SerialName("trigger")
    data class Trigger(val left: Boolean) : Action

    /** Una tecla o combinación (p. ej. Ctrl+C). */
    @Serializable @SerialName("keys")
    data class Keys(val vks: List<Int>) : Action

    /** 0 izq, 1 der, 2 central, 3 X1, 4 X2 */
    @Serializable @SerialName("mouse")
    data class Mouse(val button: Int) : Action

    @Serializable @SerialName("wheel")
    data class Wheel(val up: Boolean) : Action

    @Serializable @SerialName("gyro")
    data class Gyro(val mode: GyroToggleMode) : Action

    /** Recalibra el giroscopio (deja el móvil quieto 1 s). */
    @Serializable @SerialName("calibrate")
    data object Calibrate : Action
}

@Serializable
enum class GyroToggleMode {
    /** El giroscopio solo apunta mientras mantienes el botón. */
    HOLD_TO_ENABLE,
    /** "Embrague": el giroscopio se pausa mientras lo mantienes (para recolocar el móvil). */
    HOLD_TO_DISABLE,
    /** Cada toque activa o desactiva. */
    TOGGLE,
}

/** Qué produce un joystick o cruceta táctil. */
@Serializable
sealed interface StickOutput {
    /** Stick del mando; [sprint] se pulsa al llevar el stick al borde hacia delante (correr automático). */
    @Serializable @SerialName("pad")
    data class PadStick(val left: Boolean, val sprint: PadButton? = null) : StickOutput

    @Serializable @SerialName("dpad")
    data object PadDpad : StickOutput

    /** WASD o similar; [sprint] se pulsa al llevar el stick al borde. */
    @Serializable @SerialName("keys")
    data class Keys(val up: Int, val down: Int, val left: Int, val right: Int, val sprint: Int? = null) : StickOutput

    /** Mueve el ratón a velocidad constante (cuentas/segundo a tope). */
    @Serializable @SerialName("mouse")
    data class Mouse(val speed: Float = 1500f) : StickOutput

    /** Flick stick: apunta el stick hacia una dirección y la cámara gira al instante hacia ella. */
    @Serializable @SerialName("flick")
    data object Flick : StickOutput
}

/** Qué produce arrastrar el dedo en la zona de apuntado. */
@Serializable
enum class AimOutput { MOUSE, RIGHT_STICK }

@Serializable
enum class ControlType { BUTTON, STICK, DPAD, AIM_PAD }

@Serializable
data class ControlSpec(
    val id: String,
    val type: ControlType,
    /** Centro, en fracción del ancho / alto de la pantalla. */
    val x: Float,
    val y: Float,
    /** Diámetro en fracción del alto de la pantalla (controles redondos). */
    val size: Float = 0.16f,
    /** Ancho y alto en fracción de la pantalla (zona de apuntado). */
    val w: Float = 0.4f,
    val h: Float = 0.5f,
    val label: String = "",
    val action: Action = Action.None,
    val stick: StickOutput? = null,
    val aim: AimOutput = AimOutput.MOUSE,
    /** Pulsar una vez para mantener, otra para soltar. */
    val toggle: Boolean = false,
    /** Joystick flotante: el centro se coloca donde apoyas el dedo. */
    val floating: Boolean = false,
    /** Joystick flotante con zona: aparece donde toques dentro del rectángulo [w]×[h] (estilo shooter de móvil). */
    val zone: Boolean = false,
    /** Botón que además apunta al arrastrar el dedo (típico del botón de disparo). */
    val dragToAim: Boolean = false,
    /** ARGB */
    val color: Long = 0xFFFFFFFF,
    val opacity: Float = 0.55f,
)

@Serializable
enum class GyroOutputMode { MOUSE, RIGHT_STICK }

@Serializable
enum class GyroAxisMode {
    /** Girar el móvil como un volante plano (eje vertical de la pantalla). */
    YAW,
    /** Inclinar como un volante (eje que sale de la pantalla). */
    ROLL,
    /** Mezcla de ambos: cómodo en la mano. */
    YAW_ROLL,
    /** Usa la gravedad: el giro horizontal es siempre "horizontal real", sin importar cómo sostengas el móvil. */
    PLAYER,
}

@Serializable
data class GyroSettings(
    val enabled: Boolean = true,
    val output: GyroOutputMode = GyroOutputMode.MOUSE,
    val axisMode: GyroAxisMode = GyroAxisMode.PLAYER,
    val invertX: Boolean = false,
    val invertY: Boolean = false,
    /** Sensibilidad (grados en el juego por grado real) a velocidad lenta y rápida: aceleración. */
    val minSens: Float = 1.6f,
    val maxSens: Float = 2.6f,
    val minThreshold: Float = 5f,
    val maxThreshold: Float = 75f,
    /** Por debajo de esta velocidad (°/s) se reduce el temblor de la mano de forma suave. */
    val tightening: Float = 1.5f,
    /** Por debajo de esta velocidad (°/s) se aplica suavizado. */
    val smoothThreshold: Float = 6f,
    val smoothTimeSec: Float = 0.06f,
    val autoCalibrate: Boolean = true,
    /** Modo stick: velocidad de giro (°/s) que corresponde a stick a tope. */
    val stickMaxRate: Float = 360f,
    /** Modo stick: compensa la zona muerta interna del juego (0..0.5). */
    val stickDeadzoneComp: Float = 0.18f,
    /** Sensibilidad vertical respecto a la horizontal (muchos prefieren algo menos de 1). */
    val verticalRatio: Float = 1f,
    /** Multiplicador mientras mantienes apuntar (clic derecho o LT), para giroscopio y táctil. */
    val adsMultiplier: Float = 1f,
)

@Serializable
data class AimSettings(
    /** Cuentas de ratón para una vuelta completa en el juego (se calibra una vez por juego). */
    val countsPer360: Float = 3600f,
    /** Cuentas de ratón por dp arrastrado en la zona táctil. */
    val touchSensitivity: Float = 2.2f,
    /** Modo stick: velocidad de arrastre (dp/s) que equivale a stick a tope. */
    val touchStickMaxSpeed: Float = 1400f,
    /** Arrastrar en cualquier zona vacía de la mitad derecha apunta. */
    val freeAimOnEmpty: Boolean = true,
    val freeAimOutput: AimOutput = AimOutput.MOUSE,
    /** Grados de cámara por centímetro arrastrado (modo ratón). 0 = usar [touchSensitivity] en cuentas. */
    val touchDegPerCm: Float = 0f,
    /** Juego del que se calculó [countsPer360] (ver [Games]) y su sensibilidad de ratón. */
    val game: String? = null,
    val gameSens: Float? = null,
)

@Serializable
data class HudSettings(
    val opacity: Float = 1f,
    val brightness: Float = 1f,
    val touchMarkers: Boolean = true,
    val edgeLighting: Boolean = true,
    val hapticOnPress: Boolean = true,
    val snapToGrid: Boolean = true,
    /** Estilo minimalista: solo contornos, para tapar lo mínimo del juego. */
    val outline: Boolean = false,
)

@Serializable
enum class ProfileTarget { PC, CLOUD }

@Serializable
data class Profile(
    val id: String,
    val name: String,
    val target: ProfileTarget = ProfileTarget.PC,
    val controls: List<ControlSpec> = emptyList(),
    val gyro: GyroSettings = GyroSettings(),
    val aim: AimSettings = AimSettings(),
    val hud: HudSettings = HudSettings(),
    /** Ejecutables de juego que activan este perfil automáticamente (p. ej. "cs2.exe"). */
    val games: List<String> = emptyList(),
    /** Para el modo nube: URL del servicio. */
    val cloudUrl: String? = null,
) {
    /** True si algún control usa el mando virtual (y por tanto el PC debe crear un mando Xbox). */
    val usesGamepad: Boolean
        get() = target == ProfileTarget.CLOUD ||
            gyro.enabled && gyro.output == GyroOutputMode.RIGHT_STICK ||
            controls.any { c ->
                c.action is Action.Pad || c.action is Action.Trigger ||
                    c.stick is StickOutput.PadStick || c.stick is StickOutput.PadDpad ||
                    (c.type == ControlType.AIM_PAD && c.aim == AimOutput.RIGHT_STICK)
            }

    fun matchesGame(exe: String): Boolean = games.any { it.equals(exe, ignoreCase = true) }
}
