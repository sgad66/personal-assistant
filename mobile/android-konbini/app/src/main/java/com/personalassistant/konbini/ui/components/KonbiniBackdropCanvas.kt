package com.personalassistant.konbini.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import com.personalassistant.konbini.data.NightWeatherMood
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlin.math.floor
import kotlin.math.sin

/**
 * Full-bleed 16-bit pixel art backdrop of a cozy 24-hour convenience store on a rainy night:
 * - Midnight rain window with slanted pixel raindrops & glowing 24H neon stripes
 * - Warm amber illuminated shelves lined with pixel bottles, bento, and rising oden steam
 * - Subtle CRT scanline texture
 */
@Composable
fun KonbiniBackdropCanvas(
    weatherMood: NightWeatherMood,
    modifier: Modifier = Modifier
) {
    val infinite = rememberInfiniteTransition(label = "konbini_night")
    val rainPhase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "rain_phase"
    )
    val glowPulse by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 6.28318f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 4200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "glow_pulse"
    )

    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val px = (w / 96f).coerceIn(3f, 6f)
        fun snap(v: Float): Float = floor(v / px) * px

        // 1. Deep rainy night sky & store upper wall
        drawRect(KonbiniColors.NightSkyDeep)

        // 2. Storefront glass window band (top 34%)
        val windowTop = snap(h * 0.02f)
        val windowBottom = snap(h * 0.36f)
        val windowH = (windowBottom - windowTop).coerceAtLeast(px * 8)
        drawRect(KonbiniColors.NightWindow, Offset(0f, windowTop), Size(w, windowH))

        // Distant pixel skyline silhouettes behind rainy window
        val buildingHeights = floatArrayOf(0.45f, 0.72f, 0.38f, 0.85f, 0.56f, 0.68f, 0.42f, 0.78f, 0.50f, 0.62f)
        val bw = snap(w / buildingHeights.size)
        buildingHeights.forEachIndexed { idx, ratio ->
            val bh = snap(windowH * ratio * 0.75f)
            val bx = idx * bw
            val by = windowBottom - bh
            drawRect(Color(0xFF0C1226), Offset(bx, by), Size(bw - px, bh))
            // Tiny warm apartment lights in distance
            var wy = by + px * 2
            var row = 0
            while (wy < windowBottom - px * 2) {
                if ((idx * 7 + row * 13) % 3 == 0) {
                    drawRect(
                        Color(0xFFFFD580).copy(alpha = 0.45f),
                        Offset(bx + px * 2, wy),
                        Size(px * 1.4f, px * 1.4f)
                    )
                }
                if ((idx * 5 + row * 11) % 4 == 1) {
                    drawRect(
                        Color(0xFF60A5FA).copy(alpha = 0.32f),
                        Offset(bx + bw - px * 4, wy),
                        Size(px * 1.4f, px * 1.4f)
                    )
                }
                wy += px * 3
                row += 1
            }
        }

        // 24H Konbini neon awning stripes (classic orange / green / cream)
        val pulseAlpha = 0.82f + 0.14f * sin(glowPulse)
        val stripeY = windowTop + px * 2
        drawRect(Color(0xFFFF6B35).copy(alpha = pulseAlpha), Offset(0f, stripeY), Size(w, px * 1.4f))
        drawRect(Color(0xFF2EC4B6).copy(alpha = pulseAlpha * 0.9f), Offset(0f, stripeY + px * 2), Size(w, px * 1.1f))
        drawRect(Color(0xFFFFE4A8).copy(alpha = 0.22f), Offset(0f, stripeY + px * 3.5f), Size(w, px * 2.5f))

        // Animated pixel raindrops (or twinkling stars on clear night)
        if (weatherMood == NightWeatherMood.CLEAR_NIGHT) {
            for (i in 0 until 24) {
                val sx = snap(((i * 37 + 13) % 97) / 97f * w)
                val sy = snap(windowTop + px * 5 + ((i * 29 + 7) % 61) / 61f * (windowH * 0.55f))
                val twinkle = 0.35f + 0.55f * ((sin(glowPulse + i * 0.9f) + 1f) * 0.5f)
                drawRect(Color(0xFFFFF3C4).copy(alpha = twinkle), Offset(sx, sy), Size(px, px))
            }
        } else {
            val dropCount = if (weatherMood == NightWeatherMood.DRIZZLE) 38 else 26
            val rainColor = if (weatherMood == NightWeatherMood.MISTY_DAWN) {
                Color(0xFFA5C4E8).copy(alpha = 0.28f)
            } else {
                Color(0xFF7DD3FC).copy(alpha = 0.42f)
            }
            for (i in 0 until dropCount) {
                val seedX = ((i * 43 + 17) % 100) / 100f
                val seedY = ((i * 61 + 11) % 100) / 100f
                val fall = (seedY + rainPhase * (1f + (i % 3) * 0.35f)) % 1f
                val rx = snap(((seedX - fall * 0.14f + 1f) % 1f) * w)
                val ry = snap(windowTop + px * 4 + fall * (windowH - px * 6))
                drawRect(rainColor, Offset(rx, ry), Size(px * 0.8f, px * 2.8f))
                drawRect(rainColor.copy(alpha = rainColor.alpha * 0.55f), Offset(rx + px * 0.6f, ry - px * 1.6f), Size(px * 0.7f, px * 1.4f))
            }
        }

        // Window mullion frame bars
        drawRect(Color(0xFF1D2745), Offset(snap(w * 0.33f), windowTop), Size(px * 1.5f, windowH))
        drawRect(Color(0xFF1D2745), Offset(snap(w * 0.67f), windowTop), Size(px * 1.5f, windowH))
        drawRect(Color(0xFF283559), Offset(0f, windowBottom), Size(w, px * 2))

        // 3. Cozy warm-lit convenience store shelves (Midground 36% .. 78%)
        val shelfZoneTop = windowBottom + px * 2
        val shelfZoneBottom = snap(h * 0.82f)
        drawRect(Color(0xFF161A2B), Offset(0f, shelfZoneTop), Size(w, (shelfZoneBottom - shelfZoneTop).coerceAtLeast(0f)))

        // Warm amber ceiling light cones radiating downward
        val lampCenters = floatArrayOf(0.20f, 0.50f, 0.80f)
        for (frac in lampCenters) {
            val lx = snap(w * frac)
            drawRect(
                KonbiniColors.WarmLamp.copy(alpha = 0.85f),
                Offset(lx - px * 6, shelfZoneTop + px),
                Size(px * 12, px * 1.5f)
            )
            // Stepped warm light wash layers (pure pixel bands)
            for (band in 1..6) {
                val spread = px * (6 + band * 4)
                val bandH = snap((shelfZoneBottom - shelfZoneTop) / 7f)
                val alpha = (0.12f - band * 0.016f).coerceAtLeast(0.018f) * (0.92f + 0.08f * sin(glowPulse))
                drawRect(
                    KonbiniColors.ShelfWarmGlow.copy(alpha = alpha),
                    Offset(lx - spread, shelfZoneTop + px * 2 + (band - 1) * bandH),
                    Size(spread * 2, bandH)
                )
            }
        }

        // 3 illuminated pixel merchandise shelf rows (drinks, bento, warm snacks)
        val itemPalette = arrayOf(
            Color(0xFFFF9F43),
            Color(0xFF54A0FF),
            Color(0xFFFF6B6B),
            Color(0xFF1DD1A1),
            Color(0xFFFFE082),
            Color(0xFFC8D6E5)
        )
        val shelfRows = 3
        val rowGap = snap((shelfZoneBottom - shelfZoneTop - px * 8) / shelfRows)
        for (r in 0 until shelfRows) {
            val shelfY = shelfZoneTop + px * 7 + r * rowGap
            // Warm backlit shelf bar
            drawRect(Color(0xFF282E45), Offset(px * 3, shelfY), Size(w - px * 6, px * 1.6f))
            drawRect(KonbiniColors.ShelfWarmGlow.copy(alpha = 0.25f), Offset(px * 3, shelfY - px), Size(w - px * 6, px))

            var ix = px * 5
            var col = 0
            while (ix < w - px * 9) {
                val itemW = px * (2 + (r + col) % 2)
                val itemH = px * (3 + ((r * 3 + col * 5) % 3))
                val c = itemPalette[(r * 5 + col * 3) % itemPalette.size]
                // Pixel bottle/box body (muted warm darkroom luminance so foreground receipt pops)
                drawRect(c.copy(alpha = 0.34f), Offset(ix, shelfY - itemH), Size(itemW, itemH))
                drawRect(Color(0xFFFFF5DC).copy(alpha = 0.26f), Offset(ix, shelfY - itemH), Size(itemW, px * 0.8f))
                ix += itemW + px * (1.8f + ((col + r) % 2))
                col += 1
            }
        }

        // Gentle oden steam pixels rising near bottom-left counter corner
        val steamBaseX = snap(w * 0.14f)
        val steamBaseY = snap(h * 0.77f)
        for (s in 0 until 4) {
            val rise = (rainPhase + s * 0.25f) % 1f
            val sx = snap(steamBaseX + sin(rise * 6.28f + s) * px * 1.6f)
            val sy = snap(steamBaseY - rise * px * 11)
            val sa = (1f - rise) * 0.24f
            drawRect(Color(0xFFFFF1D0).copy(alpha = sa), Offset(sx, sy), Size(px * 1.6f, px * 1.6f))
        }

        // 4. Counter wooden/slate tabletop ledge at bottom
        drawRect(KonbiniColors.CounterWood, Offset(0f, shelfZoneBottom), Size(w, h - shelfZoneBottom))
        drawRect(Color(0xFF3E4969), Offset(0f, shelfZoneBottom), Size(w, px * 1.4f))

        // 5. Ultra-subtle retro pixel scanlines
        var y = 0f
        val step = (px * 1.2f).coerceAtLeast(4f)
        while (y < h) {
            drawRect(Color.Black.copy(alpha = 0.06f), Offset(0f, y), Size(w, 1.5f))
            y += step
        }
    }
}
