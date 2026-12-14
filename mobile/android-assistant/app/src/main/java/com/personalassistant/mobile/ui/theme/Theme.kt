package com.personalassistant.mobile.ui.theme

import com.personalassistant.mobile.ui.Appearance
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Neutral "paper + single accent" palette, kept in sync with the desktop renderer
 * (`src/renderer/styles/theme.css`). The object name is intentionally preserved so
 * existing call sites keep compiling.
 */
object MacaronPalette {
    val Paper get() = Appearance.style.paper
    val Paper2 = Color(0xFFF4F2ED)
    val Surface = Color(0xFFFFFFFF)
    val Surface2 get() = Appearance.style.tint
    val Ink = Color(0xFF191816)
    val Ink2 = Color(0xFF4A4742)
    val Muted = Color(0xFF847F77)
    val Line = Color(0x12191816)
    val LineStrong = Color(0x24191816)
    val Accent get() = Appearance.style.accent
    val Accent2 = Color(0xFFEC8871)
    val Sage = Color(0xFF3D8B74)
    val Warn = Color(0xFFC98A2E)
    val Danger = Color(0xFFD15B5B)

    // Former candy fills — now neutral card backgrounds.
    val Peach = Color(0xFFF6F5F1)
    val PeachDeep = Color(0xFFF4F2ED)
    val Mint = Color(0xFFF6F5F1)
    val Butter = Color(0xFFF6F5F1)
    val Lav = Color(0xFFF6F5F1)
    val Sky = Color(0xFFF6F5F1)
    val Pink = Color(0xFFF6F5F1)
}

private val LightColors = lightColorScheme(
    primary = MacaronPalette.Accent,
    onPrimary = Color.White,
    primaryContainer = MacaronPalette.Surface2,
    onPrimaryContainer = MacaronPalette.Ink,
    secondary = MacaronPalette.Sage,
    onSecondary = Color.White,
    secondaryContainer = MacaronPalette.Surface2,
    onSecondaryContainer = MacaronPalette.Ink,
    tertiary = MacaronPalette.Accent2,
    background = MacaronPalette.Paper,
    onBackground = MacaronPalette.Ink,
    surface = MacaronPalette.Surface,
    onSurface = MacaronPalette.Ink,
    surfaceVariant = MacaronPalette.Surface2,
    onSurfaceVariant = MacaronPalette.Muted,
    outline = MacaronPalette.LineStrong,
    outlineVariant = MacaronPalette.Line,
    error = MacaronPalette.Danger,
    onError = Color.White,
    errorContainer = MacaronPalette.Surface2,
    onErrorContainer = MacaronPalette.Danger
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
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(28.dp)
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
        colorScheme = if (darkTheme) DarkColors else LightColors.copy(
            primary = MacaronPalette.Accent, primaryContainer = MacaronPalette.Surface2,
            background = MacaronPalette.Paper, surfaceVariant = MacaronPalette.Surface2
        ),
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
            .background(MacaronPalette.Paper)
    ) {
        content()
    }
}
