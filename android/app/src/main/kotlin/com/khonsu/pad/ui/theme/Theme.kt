package com.khonsu.pad.ui.theme

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color

object KColors {
    val Bg = Color(0xFF121218)
    val Surface = Color(0xFF1C1C26)
    val SurfaceHigh = Color(0xFF262634)
    val Accent = Color(0xFF7C5CFF)
    val AccentSoft = Color(0xFF9F86FF)
    val Muted = Color(0xFF9A9AB0)
    val Good = Color(0xFF46D28C)
    val Warn = Color(0xFFFFC547)
    val Bad = Color(0xFFFF5470)
    val Cyan = Color(0xFF5CE1E6)
}

private val scheme = darkColorScheme(
    primary = KColors.Accent,
    onPrimary = Color.White,
    secondary = KColors.AccentSoft,
    background = KColors.Bg,
    onBackground = Color.White,
    surface = KColors.Surface,
    onSurface = Color.White,
    surfaceVariant = KColors.SurfaceHigh,
    onSurfaceVariant = KColors.Muted,
    error = KColors.Bad,
)

@Composable
fun KhonsuTheme(content: @Composable () -> Unit) = MaterialTheme(colorScheme = scheme) {
    // Fuera de un Surface el color de texto por defecto sería negro sobre fondo oscuro.
    CompositionLocalProvider(LocalContentColor provides scheme.onBackground, content = content)
}
