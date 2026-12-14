package com.personalassistant.konbini.ui.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object KonbiniColors {
    val NightSkyDeep = Color(0xFF0A0F21)
    val NightWindow = Color(0xFF131C38)
    val ShelfWarmGlow = Color(0xFFFFBE5C)
    val WarmLamp = Color(0xFFFFE4A8)
    val CounterWood = Color(0xFF1A1E2E)

    val RegisterDark = Color(0xFF171C2C)
    val RegisterFace = Color(0xFF242C42)
    val RegisterRaised = Color(0xFF303B57)
    val RegisterHighlight = Color(0xFF5D6F99)
    val RegisterShadow = Color(0xFF090C16)
    val RegisterBorder = Color(0xFF06080F)

    val LcdBg = Color(0xFF111B24)
    val LcdText = Color(0xFF9DF0B6)
    val LcdAmber = Color(0xFFFFD166)

    val PaperCream = Color(0xFFFAF5E8)
    val PaperEdge = Color(0xFFE5DAC0)
    val PaperRule = Color(0xFFCBBFA3)
    val InkCharcoal = Color(0xFF1A1D26)
    val InkSub = Color(0xFF5A6073)

    val StampCoral = Color(0xFFD94B38)
    val ScanOrange = Color(0xFFFF6B3D)
    val ScanLaser = Color(0xFFFF3B30)
    val LedGreen = Color(0xFF4ADE80)
    val LedAmber = Color(0xFFFACC15)
    val NeonCyan = Color(0xFF38BDF8)

    val TextPrimary = Color(0xFFF2F5FF)
    val TextSub = Color(0xFFA7B5D6)
}

fun Modifier.pixelBevel(
    background: Color = KonbiniColors.RegisterFace,
    border: Color = KonbiniColors.RegisterBorder,
    highlight: Color = KonbiniColors.RegisterHighlight,
    shadow: Color = KonbiniColors.RegisterShadow,
    borderWidth: Dp = 2.dp
): Modifier = this
    .background(background, RectangleShape)
    .border(borderWidth, border, RectangleShape)
    .drawBehind {
        val b = borderWidth.toPx()
        val bevel = 2.dp.toPx()
        // Top & left pixel highlight
        drawRect(highlight, Offset(b, b), Size((size.width - b * 2).coerceAtLeast(0f), bevel))
        drawRect(highlight, Offset(b, b), Size(bevel, (size.height - b * 2).coerceAtLeast(0f)))
        // Bottom & right pixel inner shadow
        drawRect(
            shadow,
            Offset(b, (size.height - b - bevel).coerceAtLeast(0f)),
            Size((size.width - b * 2).coerceAtLeast(0f), bevel)
        )
        drawRect(
            shadow,
            Offset((size.width - b - bevel).coerceAtLeast(0f), b),
            Size(bevel, (size.height - b * 2).coerceAtLeast(0f))
        )
    }

private val KonbiniColorScheme = darkColorScheme(
    primary = KonbiniColors.ScanOrange,
    onPrimary = Color.White,
    secondary = KonbiniColors.ShelfWarmGlow,
    onSecondary = KonbiniColors.InkCharcoal,
    background = KonbiniColors.NightSkyDeep,
    onBackground = KonbiniColors.TextPrimary,
    surface = KonbiniColors.RegisterFace,
    onSurface = KonbiniColors.TextPrimary,
    error = KonbiniColors.StampCoral
)

private val KonbiniTypography = Typography(
    titleLarge = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Bold,
        fontSize = 18.sp,
        letterSpacing = 0.5.sp
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Bold,
        fontSize = 15.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontSize = 13.sp,
        lineHeight = 19.sp
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Bold,
        fontSize = 11.sp
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontSize = 10.sp
    )
)

@Composable
fun KonbiniTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = KonbiniColorScheme,
        typography = KonbiniTypography,
        content = content
    )
}
