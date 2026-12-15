package com.personalassistant.mobile.ui.theme

import android.graphics.Typeface
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Density
import com.personalassistant.mobile.model.AppFontPreset
import com.personalassistant.mobile.model.AppFontScale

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

@Immutable
data class AppAppearanceSpec(
    val fontPreset: AppFontPreset = AppFontPreset.DEFAULT,
    val fontScale: AppFontScale = AppFontScale.STANDARD,
    val bodyFontFamily: FontFamily = FontFamily.Default,
    val clockFontFamily: FontFamily = FontFamily.Serif,
    val timeFontFamily: FontFamily = FontFamily.Monospace
)

val LocalAppAppearance = staticCompositionLocalOf { AppAppearanceSpec() }

fun AppFontPreset.toBodyFontFamily(): FontFamily = when (this) {
    AppFontPreset.DEFAULT -> FontFamily.Default
    AppFontPreset.SANS -> FontFamily.SansSerif
    AppFontPreset.SERIF -> FontFamily.Serif
    AppFontPreset.MONO -> FontFamily.Monospace
    AppFontPreset.CURSIVE -> FontFamily.Cursive
}

fun AppFontPreset.toClockFontFamily(): FontFamily = when (this) {
    AppFontPreset.DEFAULT -> FontFamily.Serif
    AppFontPreset.SANS -> FontFamily.SansSerif
    AppFontPreset.SERIF -> FontFamily.Serif
    AppFontPreset.MONO -> FontFamily.Monospace
    AppFontPreset.CURSIVE -> FontFamily.Cursive
}

fun AppFontPreset.toTimeFontFamily(): FontFamily = when (this) {
    AppFontPreset.DEFAULT -> FontFamily.Monospace
    AppFontPreset.SANS -> FontFamily.SansSerif
    AppFontPreset.SERIF -> FontFamily.Serif
    AppFontPreset.MONO -> FontFamily.Monospace
    AppFontPreset.CURSIVE -> FontFamily.Cursive
}

fun AppFontPreset.toCanvasTypeface(): Typeface = when (this) {
    AppFontPreset.DEFAULT, AppFontPreset.SERIF -> Typeface.create(Typeface.SERIF, Typeface.NORMAL)
    AppFontPreset.SANS -> Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
    AppFontPreset.MONO -> Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
    AppFontPreset.CURSIVE -> Typeface.create("cursive", Typeface.ITALIC)
}

private fun buildAppTypography(fontFamily: FontFamily): Typography {
    val base = Typography()
    return base.copy(
        displayLarge = base.displayLarge.copy(fontFamily = fontFamily),
        displayMedium = base.displayMedium.copy(fontFamily = fontFamily),
        displaySmall = base.displaySmall.copy(fontFamily = fontFamily),
        headlineLarge = base.headlineLarge.copy(fontFamily = fontFamily),
        headlineMedium = base.headlineMedium.copy(fontFamily = fontFamily),
        headlineSmall = base.headlineSmall.copy(fontFamily = fontFamily),
        titleLarge = base.titleLarge.copy(fontFamily = fontFamily),
        titleMedium = base.titleMedium.copy(fontFamily = fontFamily),
        titleSmall = base.titleSmall.copy(fontFamily = fontFamily),
        bodyLarge = base.bodyLarge.copy(fontFamily = fontFamily),
        bodyMedium = base.bodyMedium.copy(fontFamily = fontFamily),
        bodySmall = base.bodySmall.copy(fontFamily = fontFamily),
        labelLarge = base.labelLarge.copy(fontFamily = fontFamily),
        labelMedium = base.labelMedium.copy(fontFamily = fontFamily),
        labelSmall = base.labelSmall.copy(fontFamily = fontFamily)
    )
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
fun PaAndroidTheme(
    fontPreset: AppFontPreset = AppFontPreset.DEFAULT,
    fontScale: AppFontScale = AppFontScale.STANDARD,
    content: @Composable () -> Unit
) {
    val baseDensity = LocalDensity.current
    val scaledDensity = remember(baseDensity, fontScale) {
        Density(
            density = baseDensity.density,
            fontScale = baseDensity.fontScale * fontScale.scale
        )
    }
    val appearance = remember(fontPreset, fontScale) {
        AppAppearanceSpec(
            fontPreset = fontPreset,
            fontScale = fontScale,
            bodyFontFamily = fontPreset.toBodyFontFamily(),
            clockFontFamily = fontPreset.toClockFontFamily(),
            timeFontFamily = fontPreset.toTimeFontFamily()
        )
    }
    val typography = remember(appearance.bodyFontFamily) {
        buildAppTypography(appearance.bodyFontFamily)
    }

    CompositionLocalProvider(
        LocalDensity provides scaledDensity,
        LocalAppAppearance provides appearance
    ) {
        MaterialTheme(
            colorScheme = NebulaDarkPalette,
            typography = typography,
            content = content
        )
    }
}
