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
        targetValue = -3f,
        animationSpec = infiniteRepeatable(
            animation = tween(1600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "bounce"
    )
    val blinkScale by transition.animateFloat(
        initialValue = 1f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = keyframes {
                durationMillis = 4000
                1f at 0
                1f at 3680
                0.12f at 3840
                1f at 4000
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

        val strokeColor = Color(0xFFFFACC0)
        val inkColor = Color(0xFF4A3F4F)
        val pinkAccent = Color(0xFFFF8FAB)

        // Shadow
        drawOval(
            color = pinkAccent.copy(alpha = 0.18f),
            topLeft = Offset(24f * s, 84f * s),
            size = Size(52f * s, 10f * s)
        )

        // Ears
        drawCircle(color = Color(0xFFFFE6EE), radius = 10f * s, center = Offset(29f * s, 28f * s + dy))
        drawCircle(color = strokeColor, radius = 10f * s, center = Offset(29f * s, 28f * s + dy), style = Stroke(2.4f * s))
        drawCircle(color = Color(0xFFFFC2D1), radius = 5f * s, center = Offset(29f * s, 28f * s + dy))

        drawCircle(color = Color(0xFFFFE6EE), radius = 10f * s, center = Offset(71f * s, 28f * s + dy))
        drawCircle(color = strokeColor, radius = 10f * s, center = Offset(71f * s, 28f * s + dy), style = Stroke(2.4f * s))
        drawCircle(color = Color(0xFFFFC2D1), radius = 5f * s, center = Offset(71f * s, 28f * s + dy))

        // Mochi body
        val bodyPath = Path().apply {
            moveTo(17f * s, 58f * s + dy)
            cubicTo(17f * s, 34f * s + dy, 31f * s, 23f * s + dy, 50f * s, 23f * s + dy)
            cubicTo(69f * s, 23f * s + dy, 83f * s, 34f * s + dy, 83f * s, 58f * s + dy)
            cubicTo(83f * s, 76f * s + dy, 70f * s, 84f * s + dy, 50f * s, 84f * s + dy)
            cubicTo(30f * s, 84f * s + dy, 17f * s, 76f * s + dy, 17f * s, 58f * s + dy)
            close()
        }
        drawPath(
            path = bodyPath,
            brush = Brush.linearGradient(
                colors = listOf(Color.White, Color(0xFFFFF0F5), Color(0xFFFFDCE7)),
                start = Offset(20f * s, 18f * s + dy),
                end = Offset(80f * s, 88f * s + dy)
            )
        )
        drawPath(path = bodyPath, color = strokeColor, style = Stroke(2.6f * s))

        // Highlight
        drawRoundRect(
            color = Color.White.copy(alpha = 0.8f),
            topLeft = Offset(32f * s, 30f * s + dy),
            size = Size(16f * s, 6f * s),
            cornerRadius = CornerRadius(4f * s, 4f * s)
        )

        // Cheeks
        drawOval(
            color = pinkAccent.copy(alpha = 0.35f),
            topLeft = Offset(22f * s, 55f * s + dy),
            size = Size(15f * s, 9f * s)
        )
        drawOval(
            color = pinkAccent.copy(alpha = 0.35f),
            topLeft = Offset(63f * s, 55f * s + dy),
            size = Size(15f * s, 9f * s)
        )

        // Eyes
        val eyeRadius = 4.1f * s
        when (mood) {
            MascotMood.SLEEPY -> {
                val left = Path().apply {
                    moveTo(31f * s, 52f * s + dy)
                    quadraticTo(36f * s, 56f * s + dy, 41f * s, 52f * s + dy)
                }
                val right = Path().apply {
                    moveTo(59f * s, 52f * s + dy)
                    quadraticTo(64f * s, 56f * s + dy, 69f * s, 52f * s + dy)
                }
                drawPath(left, inkColor, style = Stroke(2.8f * s, cap = StrokeCap.Round))
                drawPath(right, inkColor, style = Stroke(2.8f * s, cap = StrokeCap.Round))
            }
            MascotMood.LOVE -> {
                drawCircle(Color(0xFFFF6B93), radius = 4.2f * s, center = Offset(36f * s, 51f * s + dy))
                drawCircle(Color(0xFFFF6B93), radius = 4.2f * s, center = Offset(64f * s, 51f * s + dy))
                drawCircle(Color.White, radius = 1.4f * s, center = Offset(37.4f * s, 49.4f * s + dy))
                drawCircle(Color.White, radius = 1.4f * s, center = Offset(65.4f * s, 49.4f * s + dy))
            }
            MascotMood.THINKING -> {
                drawOval(
                    color = inkColor,
                    topLeft = Offset(36f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2, eyeRadius * 2 * blinkScale)
                )
                val rightWink = Path().apply {
                    moveTo(59f * s, 51f * s + dy)
                    quadraticTo(64f * s, 48f * s + dy, 69f * s, 51f * s + dy)
                }
                drawPath(rightWink, inkColor, style = Stroke(2.6f * s, cap = StrokeCap.Round))
                drawCircle(Color(0xFFB9A7F5), radius = 2.6f * s, center = Offset(80f * s, 24f * s + dy))
                drawCircle(Color(0xFFB9A7F5), radius = 3.8f * s, center = Offset(86f * s, 17f * s + dy))
            }
            MascotMood.SURPRISED -> {
                drawCircle(inkColor, radius = 4.6f * s, center = Offset(36f * s, 51f * s + dy))
                drawCircle(inkColor, radius = 4.6f * s, center = Offset(64f * s, 51f * s + dy))
                drawCircle(Color.White, radius = 1.5f * s, center = Offset(37.4f * s, 49.5f * s + dy))
                drawCircle(Color.White, radius = 1.5f * s, center = Offset(65.4f * s, 49.5f * s + dy))
            }
            MascotMood.HAPPY -> {
                drawOval(
                    color = inkColor,
                    topLeft = Offset(36f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2, eyeRadius * 2 * blinkScale)
                )
                drawOval(
                    color = inkColor,
                    topLeft = Offset(64f * s - eyeRadius, 51f * s + dy - eyeRadius * blinkScale),
                    size = Size(eyeRadius * 2, eyeRadius * 2 * blinkScale)
                )
                if (blinkScale > 0.5f) {
                    drawCircle(Color.White, radius = 1.4f * s, center = Offset(37.4f * s, 49.4f * s + dy))
                    drawCircle(Color.White, radius = 1.4f * s, center = Offset(65.4f * s, 49.4f * s + dy))
                }
            }
        }

        // Mouth
        when (mood) {
            MascotMood.SURPRISED -> {
                drawOval(
                    color = pinkAccent,
                    topLeft = Offset(46.6f * s, 58.6f * s + dy),
                    size = Size(6.8f * s, 8.8f * s)
                )
                drawOval(
                    color = inkColor,
                    topLeft = Offset(46.6f * s, 58.6f * s + dy),
                    size = Size(6.8f * s, 8.8f * s),
                    style = Stroke(2f * s)
                )
            }
            MascotMood.THINKING -> {
                val mouth = Path().apply {
                    moveTo(46f * s, 62f * s + dy)
                    quadraticTo(50f * s, 60f * s + dy, 54f * s, 62f * s + dy)
                }
                drawPath(mouth, inkColor, style = Stroke(2.4f * s, cap = StrokeCap.Round))
            }
            MascotMood.SLEEPY -> {
                drawCircle(pinkAccent, radius = 2.2f * s, center = Offset(50f * s, 62f * s + dy))
            }
            else -> {
                val smile = Path().apply {
                    moveTo(44f * s, 60f * s + dy)
                    quadraticTo(47f * s, 64f * s + dy, 50f * s, 60f * s + dy)
                    quadraticTo(53f * s, 64f * s + dy, 56f * s, 60f * s + dy)
                }
                drawPath(
                    smile,
                    inkColor,
                    style = Stroke(2.4f * s, cap = StrokeCap.Round, join = StrokeJoin.Round)
                )
            }
        }
    }
}
