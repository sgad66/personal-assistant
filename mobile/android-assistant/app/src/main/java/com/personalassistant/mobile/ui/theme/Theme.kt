package com.personalassistant.mobile.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object AppColors {
    val BgCanvas = Color(0xFFF6F7F9)
    val CardSurface = Color(0xFFFFFFFF)
    val SubtleSurface = Color(0xFFF1F5F9)
    val CardBorder = Color(0xFFE5E9F0)
    val TextPrimary = Color(0xFF0F172A)
    val TextSecondary = Color(0xFF64748B)
    val TextMuted = Color(0xFF94A3B8)
    val Primary = Color(0xFF2563EB)
    val PrimarySoft = Color(0xFFEFF4FF)
    val Success = Color(0xFF059669)
    val SuccessSoft = Color(0xFFECFDF5)
    val Warning = Color(0xFFD97706)
    val WarningSoft = Color(0xFFFFFBEB)
}

private val LightPalette = lightColorScheme(
    primary = AppColors.Primary,
    onPrimary = Color.White,
    background = AppColors.BgCanvas,
    onBackground = AppColors.TextPrimary,
    surface = AppColors.CardSurface,
    onSurface = AppColors.TextPrimary,
    surfaceVariant = AppColors.SubtleSurface,
    onSurfaceVariant = AppColors.TextSecondary,
    outline = AppColors.CardBorder
)

@Composable
fun PaAndroidTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightPalette,
        content = content
    )
}
