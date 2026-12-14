package com.personalassistant.mobile.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object AppColors {
    val BgCanvas = Color(0xFF090E20)
    val BgDeep = Color(0xFF050816)
    val CardSurface = Color(0xFF141B34)
    val SubtleSurface = Color(0xFF1E2746)
    val CardBorder = Color(0x1FC4D6FF)
    val CardBorderStrong = Color(0x38CEE0FF)
    val TextPrimary = Color(0xFFF4F7FF)
    val TextSecondary = Color(0xFF93A1CC)
    val TextMuted = Color(0xFF64719E)
    val Primary = Color(0xFF7FB2FF)
    val PrimaryAccent = Color(0xFFBBA8FB)
    val OnPrimary = Color(0xFF0C142B)
    val PrimarySoft = Color(0x267FB2FF)
    val LavenderSoft = Color(0x26B396FF)
    val Success = Color(0xFF5CE1B8)
    val SuccessSoft = Color(0x225CE1B8)
    val Warning = Color(0xFFF5B971)
    val WarningSoft = Color(0x24F5B971)
    val NowRose = Color(0xFFFF7B9C)
    val NowRoseSoft = Color(0x26FF7B9C)
}

private val NebulaDarkPalette = darkColorScheme(
    primary = AppColors.Primary,
    onPrimary = AppColors.OnPrimary,
    secondary = AppColors.PrimaryAccent,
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
        colorScheme = NebulaDarkPalette,
        content = content
    )
}
