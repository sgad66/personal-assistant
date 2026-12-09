package com.personalassistant.mobile.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

enum class MascotMood { HAPPY, THINKING, SLEEPY, SURPRISED, LOVE }

@Composable
fun Mascot(
    mood: MascotMood = MascotMood.HAPPY,
    size: Dp = 48.dp,
    modifier: Modifier = Modifier
) {
    val transition = rememberInfiniteTransition(label = "dango")
    val bounceY by transition.animateFloat(
        initialValue = 0f,
        targetValue = -2.4f,
        animationSpec = infiniteRepeatable(
            animation = tween(1800, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "bounce"
    )
    val blinkScale by transition.animateFloat(
        initialValue = 1f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = keyframes {
                durationMillis = 4200
                1f at 0
                1f at 3880
                0.12f at 4040
                1f at 4200
            },
            repeatMode = RepeatMode.Restart
        ),
        label = "blink"
    )

    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val s = minOf(w, h) / 100f
        val dy = bounceY * s

        val strokeColor = Color(0xFFD8D1C7)
        val earFill = Color(0xFFFAF7F2)
        val earInner = Color(0xFFF2CFC7)
        val inkColor = Color(0xFF22201E)
        val terracotta = Color(0xFFE06D53)
        val cheekTint = Color(0xFFEA8C7B)
        val shadowColor = Color(0xFF191816)

        // Subtle warm paper shadow
        drawOval(
            color = shadowColor.copy(alpha = 0.08f),
            topLeft = Offset(26f * s, 85f * s),
            size = Size(48f * s, 8.4f * s)
        )

        // Ears
        drawCircle(color = earFill, radius = 9.2f * s, center = Offset(30f * s, 29f * s + dy))
        drawCircle(color = strokeColor, radius = 9.2f * s, center = Offset(30f * s, 29f * s + dy), style = Stroke(2.2f * s))
        drawCircle(color = earInner, radius = 4.2f * s, center = Offset(30f * s, 29f * s + dy))

        drawCircle(color = earFill, radius = 9.2f * s, center = Offset(70f * s, 29f * s + dy))
        drawCircle(color = strokeColor, radius = 9.2f * s, center = Offset(70f * s, 29f * s + dy), style = Stroke(2.2f * s))
        drawCircle(color = earInner, radius = 4.2f * s, center = Offset(70f * s, 29f * s + dy))

        // Warm-ivory mochi body synced with desktop classic Mascot.tsx
        val bodyPath = Path().apply {
            moveTo(18f * s, 58f * s + dy)
            cubicTo(18f * s, 35f * s + dy, 31f * s, 24f * s + dy, 50f * s, 24f * s + dy)
            cubicTo(69f * s, 24f * s + dy, 82f * s, 35f * s + dy, 82f * s, 58f * s + dy)
            cubicTo(82f * s, 75f * s + dy, 70f * s, 83f * s + dy, 50f * s, 83f * s + dy)
            cubicTo(30f * s, 83f * s + dy, 18f * s, 75f * s + dy, 18f * s, 58f * s + dy)
            close()
        }
        drawPath(
            path = bodyPath,
            brush = Brush.linearGradient(
                colors = listOf(Color.White, Color(0xFFFAF7F2), Color(0xFFF0EAE1)),
                start = Offset(20f * s, 16f * s + dy),
                end = Offset(82f * s, 88f * s + dy)
            )
        )
        drawPath(path = bodyPath, color = strokeColor, style = Stroke(2.2f * s))

        // Specular highlight on forehead
        drawRoundRect(
            color = Color.White.copy(alpha = 0.9f),
            topLeft = Offset(31f * s, 31.5f * s + dy),
            size = Size(17f * s, 6f * s),
            cornerRadius = CornerRadius(3.5f * s, 3.5f * s)
        )

        // Rosy cheeks
        val cheekAlpha = if (mood == MascotMood.LOVE) 0.56f else 0.36f
        drawOval(
            color = cheekTint.copy(alpha = cheekAlpha),
            topLeft = Offset(23f * s, 55.5f * s + dy),
            size = Size(15f * s, 9f * s)
        )
        drawOval(
            color = cheekTint.copy(alpha = cheekAlpha),
            topLeft = Offset(62f * s, 55.5f * s + dy),
            size = Size(15f * s, 9f * s)
        )

        // Eyes & Accessories
        val eyeRadius = 3.8f * s
        when (mood) {
            MascotMood.SLEEPY -> {
                val left = Path().apply {
                    moveTo(32f * s, 52f * s + dy)
                    quadraticTo(36.5f * s, 55.5f * s + dy, 41f * s, 52f * s + dy)
                }
                val right = Path().apply {
                    moveTo(59f * s, 52f * s + dy)
                    quadraticTo(63.5f * s, 55.5f * s + dy, 68f * s, 52f * s + dy)
                }
                drawPath(left, inkColor, style = Stroke(2.5f * s, cap = StrokeCap.Round))
                drawPath(right, inkColor, style = Stroke(2.5f * s, cap = StrokeCap.Round))
                // Small Zzz glyph matching PC
                val zPath = Path().apply {
                    moveTo(75f * s, 17.5f * s + dy)
                    lineTo(81f * s, 17.5f * s + dy)
                    lineTo(75f * s, 23.5f * s + dy)
                    lineTo(81f * s, 23.5f * s + dy)
                }
                drawPath(zPath, Color(0xFF847F77), style = Stroke(2.1f * s, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            MascotMood.LOVE -> {
                drawHeart(36.5f * s, 51f * s + dy, 5.2f * s, terracotta)
                drawHeart(63.5f * s, 51f * s + dy, 5.2f * s, terracotta)
                // Overhead floating heart
                drawHeart(50f * s, 19.5f * s + dy, 4.6f * s, terracotta)
            }
            MascotMood.THINKING -> {
                drawOval(
                    color = inkColor,
                    topLeft = Offset(36.5f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2f, eyeRadius * 2f * blinkScale)
                )
                if (blinkScale > 0.5f) {
                    drawCircle(Color.White, radius = 1.25f * s, center = Offset(37.8f * s, 49.6f * s + dy))
                }
                val rightArch = Path().apply {
                    moveTo(59f * s, 51f * s + dy)
                    quadraticTo(63.5f * s, 48.2f * s + dy, 68f * s, 51f * s + dy)
                }
                drawPath(rightArch, inkColor, style = Stroke(2.4f * s, cap = StrokeCap.Round))
                drawCircle(terracotta.copy(alpha = 0.72f), radius = 2.2f * s, center = Offset(79f * s, 24f * s + dy))
                drawCircle(terracotta.copy(alpha = 0.72f), radius = 3.3f * s, center = Offset(85f * s, 17.5f * s + dy))
            }
            MascotMood.SURPRISED -> {
                drawCircle(inkColor, radius = 4.3f * s, center = Offset(36.5f * s, 51f * s + dy))
                drawCircle(inkColor, radius = 4.3f * s, center = Offset(63.5f * s, 51f * s + dy))
                drawCircle(Color.White, radius = 1.4f * s, center = Offset(37.8f * s, 49.5f * s + dy))
                drawCircle(Color.White, radius = 1.4f * s, center = Offset(64.8f * s, 49.5f * s + dy))
            }
            MascotMood.HAPPY -> {
                drawOval(
                    color = inkColor,
                    topLeft = Offset(36.5f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2f, eyeRadius * 2f * blinkScale)
                )
                drawOval(
                    color = inkColor,
                    topLeft = Offset(63.5f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2f, eyeRadius * 2f * blinkScale)
                )
                if (blinkScale > 0.5f) {
                    drawCircle(Color.White, radius = 1.25f * s, center = Offset(37.8f * s, 49.6f * s + dy))
                    drawCircle(Color.White, radius = 1.25f * s, center = Offset(64.8f * s, 49.6f * s + dy))
                }
            }
        }

        // Mouth
        when (mood) {
            MascotMood.SURPRISED -> {
                drawOval(
                    color = terracotta,
                    topLeft = Offset(47f * s, 58.8f * s + dy),
                    size = Size(6f * s, 7.6f * s)
                )
                drawOval(
                    color = inkColor,
                    topLeft = Offset(47f * s, 58.8f * s + dy),
                    size = Size(6f * s, 7.6f * s),
                    style = Stroke(1.8f * s)
                )
            }
            MascotMood.THINKING -> {
                val mouth = Path().apply {
                    moveTo(46.5f * s, 61.5f * s + dy)
                    quadraticTo(50f * s, 59.8f * s + dy, 53.5f * s, 61.5f * s + dy)
                }
                drawPath(mouth, inkColor, style = Stroke(2.2f * s, cap = StrokeCap.Round))
            }
            MascotMood.SLEEPY -> {
                drawCircle(terracotta, radius = 2.0f * s, center = Offset(50f * s, 61.5f * s + dy))
            }
            else -> {
                val smile = Path().apply {
                    moveTo(44.5f * s, 59.5f * s + dy)
                    quadraticTo(47.2f * s, 63f * s + dy, 50f * s, 59.8f * s + dy)
                    quadraticTo(52.8f * s, 63f * s + dy, 55.5f * s, 59.5f * s + dy)
                }
                drawPath(
                    smile,
                    inkColor,
                    style = Stroke(2.2f * s, cap = StrokeCap.Round, join = StrokeJoin.Round)
                )
            }
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawHeart(
    cx: Float,
    cy: Float,
    scale: Float,
    color: Color
) {
    val heart = Path().apply {
        moveTo(cx, cy + 0.72f * scale)
        cubicTo(
            cx - 0.9f * scale, cy + 0.05f * scale,
            cx - 1.25f * scale, cy - 0.75f * scale,
            cx - 0.55f * scale, cy - 1.0f * scale
        )
        cubicTo(
            cx - 0.15f * scale, cy - 1.15f * scale,
            cx, cy - 0.7f * scale,
            cx, cy - 0.45f * scale
        )
        cubicTo(
            cx, cy - 0.7f * scale,
            cx + 0.15f * scale, cy - 1.15f * scale,
            cx + 0.55f * scale, cy - 1.0f * scale
        )
        cubicTo(
            cx + 1.25f * scale, cy - 0.75f * scale,
            cx + 0.9f * scale, cy + 0.05f * scale,
            cx, cy + 0.72f * scale
        )
        close()
    }
    drawPath(heart, color)
}
