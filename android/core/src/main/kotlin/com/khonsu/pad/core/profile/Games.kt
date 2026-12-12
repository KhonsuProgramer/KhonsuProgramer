package com.khonsu.pad.core.profile

/**
 * Juegos con conversión exacta de sensibilidad: grados que gira la cámara por cada cuenta de ratón
 * con sensibilidad 1. Con esto, "1 grado de móvil = 1 grado en el juego" sin tener que calibrar a mano.
 */
data class GameInfo(
    val id: String,
    val name: String,
    /** Grados por cuenta con sensibilidad 1. */
    val yawPerCount: Double,
    val defaultSens: Float,
    val exes: List<String>,
    /** Ajustes recomendados dentro del juego. */
    val tips: String,
)

object Games {
    val apex = GameInfo(
        "apex", "Apex Legends", 0.022, 5f, listOf("r5apex.exe", "r5apex_dx12.exe"),
        "Ratón: deja el multiplicador de ADS por mira en 1.0 para que apuntar se sienta igual que sin apuntar. " +
            "Mando (nube): activa los controles de apuntado avanzados, curva de respuesta 0 (lineal), zona muerta mínima " +
            "y sin tiempo de aceleración, y sube «Compensar zona muerta» si los movimientos pequeños no responden.",
    )
    val warzone = GameInfo(
        "warzone", "Call of Duty: Warzone", 0.0066, 5f, listOf("cod.exe", "ModernWarfare.exe", "cod24-cod.exe"),
        "Ratón: multiplicador de ADS 1.00. Mando (nube): tipo de curva de respuesta «Lineal», zona muerta mínima del " +
            "stick derecho en 0 y sin aceleración de apuntado; así el giroscopio responde igual a cualquier velocidad.",
    )
    val all = listOf(
        apex,
        warzone,
        GameInfo("cs2", "Counter-Strike 2", 0.022, 1.25f, listOf("cs2.exe"), "Desactiva la aceleración del ratón (por defecto ya lo está)."),
        GameInfo("valorant", "Valorant", 0.07, 0.4f, listOf("VALORANT-Win64-Shipping.exe"), "Valorant no tiene aceleración: la conversión es exacta."),
        GameInfo("overwatch", "Overwatch 2", 0.0066, 15f, listOf("Overwatch.exe"), "Desactiva el suavizado del ratón si lo tienes activado."),
    )

    fun byId(id: String?): GameInfo? = all.firstOrNull { it.id == id }

    /** Grados que gira la cámara por cada cuenta: cuanto menor, más fino el giroscopio en movimientos pequeños. */
    fun stepDegrees(game: GameInfo, sens: Float): Double = game.yawPerCount * sens

    /** Cuentas de ratón para una vuelta completa con esa sensibilidad del juego. */
    fun countsPer360(game: GameInfo, sens: Float): Float = (360.0 / (game.yawPerCount * sens.coerceAtLeast(0.001f))).toFloat()

    /** Aplica la sensibilidad del juego al perfil. */
    fun apply(aim: AimSettings, game: GameInfo, sens: Float): AimSettings =
        aim.copy(game = game.id, gameSens = sens, countsPer360 = countsPer360(game, sens))
}
