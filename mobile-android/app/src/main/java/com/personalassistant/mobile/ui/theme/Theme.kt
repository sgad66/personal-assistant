package com.personalassistant.mobile.ui.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object MacaronPalette {
    val Paper = Color(0xFFFFF8F3)
    val Paper2 = Color(0xFFFFF3F0)
    val Surface = Color(0xFFFFFFFF)
    val Surface2 = Color(0xFFFFF6F8)
    val Ink = Color(0xFF4A3F4F)
    val Ink2 = Color(0xFF6A5D6E)
    val Muted = Color(0xFF9A8C98)
    val Line = Color(0x29FF8FAB)
    val LineStrong = Color(0x4DFF8FAB)
    val Accent = Color(0xFFFF8FAB)
    val Accent2 = Color(0xFFFFB3C6)
    val Peach = Color(0xFFFFD3B8)
    val PeachDeep = Color(0xFFFFB38A)
    val Mint = Color(0xFFBDEBDC)
    val Sage = Color(0xFF4FB892)
    val Butter = Color(0xFFFFE8A3)
    val Warn = Color(0xFFE9A93A)
    val Lav = Color(0xFFB9A7F5)
    val Sky = Color(0xFFBFE3FF)
    val Pink = Color(0xFFFFD1DC)
    val Danger = Color(0xFFF07A7A)
}

private val LightColors = lightColorScheme(
    primary = MacaronPalette.Accent,
    onPrimary = Color.White,
    primaryContainer = MacaronPalette.Pink,
    onPrimaryContainer = MacaronPalette.Ink,
    secondary = MacaronPalette.Lav,
    onSecondary = Color.White,
    secondaryContainer = MacaronPalette.Mint,
    onSecondaryContainer = MacaronPalette.Ink,
    tertiary = MacaronPalette.Sage,
    background = MacaronPalette.Paper,
    onBackground = MacaronPalette.Ink,
    surface = MacaronPalette.Surface,
    onSurface = MacaronPalette.Ink,
    surfaceVariant = MacaronPalette.Surface2,
    onSurfaceVariant = MacaronPalette.Muted,
    outline = MacaronPalette.LineStrong,
    error = MacaronPalette.Danger
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFFFF9DB8),
    onPrimary = Color(0xFF241926),
    primaryContainer = Color(0xFF5B3345),
    onPrimaryContainer = Color(0xFFF6EEF6),
    secondary = Color(0xFF463B70),
    background = Color(0xFF1F1A26),
    onBackground = Color(0xFFF6EEF6),
    surface = Color(0xFF2B2433),
    onSurface = Color(0xFFF6EEF6),
    surfaceVariant = Color(0xFF332B3D),
    onSurfaceVariant = Color(0xFFB9A9BC),
    outline = Color(0x42FF9DB8),
    error = Color(0xFFF28B8B)
)

private val AppShapes = Shapes(
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(30.dp)
)

private val AppTypography = Typography(
    headlineMedium = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    titleLarge = TextStyle(fontSize = 19.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontSize = 13.5.sp, lineHeight = 19.sp),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium)
)

@Composable
fun PaMobileTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        shapes = AppShapes,
        typography = AppTypography,
        content = content
    )
}

@Composable
fun MacaronBackground(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(
                        MacaronPalette.Paper,
                        Color(0xFFFFF1F5),
                        MacaronPalette.Paper2
                    )
                )
            )
    ) {
        content()
    }
}
