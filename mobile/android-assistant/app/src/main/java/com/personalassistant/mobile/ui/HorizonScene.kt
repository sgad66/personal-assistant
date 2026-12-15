package com.personalassistant.mobile.ui

import android.animation.ValueAnimator
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import com.personalassistant.mobile.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.*
import kotlin.random.Random

private const val COLS = 18
private const val ROWS = 36
private const val TAU = 6.2831855f
private fun smooth(t: Float): Float = t.coerceIn(0f, 1f).let { it * it * (3f - 2f * it) }

/** Render captured text into a compact translucent cosmic slip so it distorts into the black hole identically to images. */
internal fun renderTextSlipBitmap(raw: String, density: Float): Bitmap {
    val scale = density.coerceIn(1.5f, 3.5f)
    val w = (92f * scale).roundToInt().coerceAtLeast(160)
    val h = (66f * scale).roundToInt().coerceAtLeast(116)
    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(bitmap)
    val pad = 8f * scale
    val corner = 11f * scale
    val rect = RectF(1.5f * scale, 1.5f * scale, w - 1.5f * scale, h - 1.5f * scale)
    val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.argb(228, 10, 16, 36) }
    canvas.drawRoundRect(rect, corner, corner, bg)
    val accent = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.argb(235, 255, 208, 138) }
    canvas.drawRoundRect(RectF(pad, pad + 2f * scale, pad + 2.5f * scale, h - pad - 2f * scale), 2f * scale, 2f * scale, accent)
    val cleaned = raw.trim().replace(Regex("\\s+"), " ").take(120)
    val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.argb(245, 236, 243, 255)
        textSize = 10.5f * scale
    }
    val textLeft = pad + 7f * scale
    val textWidth = (w - textLeft - pad).roundToInt().coerceAtLeast(32)
    val layout = StaticLayout.Builder.obtain(cleaned, 0, cleaned.length, textPaint, textWidth)
        .setAlignment(Layout.Alignment.ALIGN_NORMAL)
        .setMaxLines(4)
        .setEllipsize(TextUtils.TruncateAt.END)
        .setLineSpacing(1.5f * scale, 1f)
        .build()
    canvas.save()
    canvas.translate(textLeft, ((h - layout.height) / 2f).coerceAtLeast(pad))
    layout.draw(canvas)
    canvas.restore()
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.1f * scale
        color = android.graphics.Color.argb(175, 178, 214, 255)
    }
    canvas.drawRoundRect(rect, corner, corner, stroke)
    return bitmap
}

internal class HorizonLayout(
    val width: Float,
    val height: Float,
    bitmap: Bitmap,
    val holeOnRight: Boolean = true
) {
    val center = Offset(width * if (holeOnRight) .735f else .265f, height * .52f)
    val diameter = min(width * .56f, height * 1.12f)
    val radius = diameter * .1676f
    val dock = Offset(width * if (holeOnRight) .21f else .79f, height * .52f)
    val cardWidth: Float
    val cardHeight: Float

    init {
        val aspect = (bitmap.width.toFloat() / max(1, bitmap.height)).coerceIn(0.42f, 2.2f)
        val maxW = width * .30f
        val maxH = height * .64f
        if (maxW / aspect <= maxH) {
            cardWidth = maxW
            cardHeight = maxW / aspect
        } else {
            cardHeight = maxH
            cardWidth = maxH * aspect
        }
    }

    fun nearCard(point: Offset): Boolean = abs(point.x - dock.x) < max(cardWidth * .72f, width * .19f) &&
        abs(point.y - dock.y) < max(cardHeight * .72f, height * .44f)

    fun dropped(delta: Offset): Boolean = (dock + delta - center).getDistance() < radius * 2.15f

    // Integrate a differential twist into each scan line. The leading edge crosses
    // the horizon first, while the far edge retains its width and angular momentum.
    fun mesh(vertices: FloatArray, colors: IntArray, delta: Offset, progress: Float) {
        val origin = dock + delta
        val spinSign = if (holeOnRight) 1f else -1f
        var i = 0
        for (row in 0..ROWS) {
            val v = row.toFloat() / ROWS
            val fall = smooth((progress - .08f - v * .24f) / .53f)
            val twist = spinSign * fall * (1.25f + 3.05f * fall)
            val scale = (1f - fall).pow(1.14f)
            val midX = origin.x - center.x
            val midY = origin.y - center.y + (v - .5f) * cardHeight
            val distance = hypot(midX, midY)
            val orbit = distance * scale.pow(1.42f) + radius * .61f * sin(fall * 3.141593f)
            val phase = atan2(midY, midX) + twist
            val cosP = cos(phase)
            val sinP = sin(phase)
            val x = center.x + orbit * cosP
            val y = center.y + orbit * sinP * (1f - .48f * sin(fall * 3.141593f))
            val roll = twist + spinSign * .62f * sin(fall * 3.141593f)
            val dx = cos(roll)
            val dy = sin(roll)
            val color = android.graphics.Color.argb(
                (255 * (1f - smooth((fall - .55f) / .38f))).toInt(), 255,
                (255 - 74 * fall).toInt(), (255 - 160 * fall).toInt()
            )
            for (col in 0..COLS) {
                val u = col.toFloat() / COLS - .5f
                val depth = 1f + .85f * u * sin(fall * 3.141593f)
                val side = u * cardWidth * scale / depth
                colors[i / 2] = color
                vertices[i++] = x + side * dx
                vertices[i++] = y + side * dy
            }
        }
    }
}

internal class DiskResources(val disk: Bitmap, val plasma: Bitmap) {
    // True RGBA textures composite cleanly over transparent overlay windows without any card background.
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val src = Rect()
    private val dst = RectF()

    fun draw(canvas: android.graphics.Canvas, center: Offset, width: Float, seconds: Float, flare: Float) {
        dst.set(center.x - width / 2, center.y - width * .3125f, center.x + width / 2, center.y + width * .3125f)
        paint.alpha = 250
        canvas.drawBitmap(disk, null, dst, paint)
        val phase = (seconds * (3.2f + 2.2f * flare)) % 16f
        val w = plasma.width / 4
        val h = plasma.height / 4
        for (i in 0..1) {
            val frame = (phase.toInt() + i) % 16
            val x = frame % 4 * w
            val y = frame / 4 * h
            src.set(x, y, x + w, y + h)
            val mix = if (i == 0) 1f - phase % 1f else phase % 1f
            paint.alpha = ((92 + 158 * flare) * mix).toInt().coerceIn(0, 255)
            canvas.drawBitmap(plasma, src, dst, paint)
        }
    }
}

@Composable
internal fun rememberDiskResources(): DiskResources? {
    val resources = LocalContext.current.resources
    val textures by produceState<DiskResources?>(null, resources) {
        value = withContext(Dispatchers.IO) {
            val sample = BitmapFactory.Options().apply { inSampleSize = 2 }
            DiskResources(
                BitmapFactory.decodeResource(resources, R.drawable.horizon, sample),
                BitmapFactory.decodeResource(resources, R.drawable.plasma, sample)
            )
        }
    }
    return textures
}

/** Pure cardless floating small black hole orb (idle dock, system drag-drop target, and swallow pulse). */
@Composable
internal fun BlackHoleOrb(
    agitation: Float = 0f,
    swallowProgress: Float = 0f,
    modifier: Modifier = Modifier
) {
    val textures = rememberDiskResources()
    val samples = remember { val random = Random(817); FloatArray(900) { random.nextFloat() } }
    val motion = ValueAnimator.areAnimatorsEnabled()
    var seconds by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(motion) {
        if (!motion) return@LaunchedEffect
        val start = withFrameNanos { it }
        while (true) withFrameNanos { seconds = (it - start) / 1_000_000_000f }
    }
    Canvas(modifier) {
        val t = seconds
        val p = swallowProgress.coerceIn(0f, 1f)
        val c = Offset(size.width * .5f, size.height * .5f)
        val diameter = min(size.width * .94f, size.height * 1.42f)
        val r = diameter * .1676f
        val wave = smooth((p - .58f) / .42f)
        val flare = (agitation.coerceIn(0f, 1f) * .62f + smooth((p - .12f) / .38f) * (1f - smooth((p - .72f) / .28f))).coerceIn(0f, 1.25f)
        val zoom = 1f + .11f * flare + .018f * sin(t * 1.35f)
        drawCircle(Color.Black, r * zoom * .96f, c)
        rotate(-10f + 2.4f * sin(t * .42f) + 7f * flare, c) {
            textures?.draw(drawContext.canvas.nativeCanvas, c, diameter * zoom, t + p * 1.1f, flare)
            for (i in 0 until 64) {
                val a = samples[i] * TAU + t * (.35f + .52f * samples[i + 64] + flare * .9f) + p * 3.5f
                val rad = r * (1.02f + samples[i + 128] * 1.65f)
                val x = rad * cos(a)
                val y = rad * sin(a) * .20f + r * (samples[i + 192] - .5f) * .08f
                if (y < 0 && abs(x) < r * 1.03f) continue
                val pos = c + Offset(x, y)
                val length = (.022f + flare * .20f) * rad
                val color = if (i % 5 == 0) Color(0xFFAAD8FF) else Color(0xFFFFE5B8)
                drawLine(
                    color.copy(alpha = (.28f + .56f * samples[i + 256]).coerceIn(0f, 1f)),
                    pos, pos + Offset(-sin(a), cos(a) * .2f) * length, density * .58f
                )
            }
        }
        if (agitation > .1f || (p > .05f && p < .92f)) {
            val strength = max(agitation * .75f, if (p > .05f) sin(p * 3.14159f) else 0f)
            for (i in 0 until 36) {
                val phase = (t * (1.1f + samples[i + 320]) + samples[i + 384]) % 1f
                val ang = samples[i + 448] * TAU + phase * 2.8f
                val dist = r * (.85f + (1f - phase) * 2.15f)
                val head = c + Offset(cos(ang), sin(ang) * .68f) * dist
                val tail = head + Offset(cos(ang - .25f), sin(ang - .25f) * .68f) * (r * .26f)
                val color = (if (i % 3 == 0) Color(0xFF9CD9FF) else Color(0xFFFFDFB0))
                    .copy(alpha = sin(phase * 3.14159f) * strength * .85f)
                drawLine(color, head, tail, density * .65f)
            }
        }
        if (wave > 0f && wave < 1f) {
            drawCircle(
                Color(0xFFFFEDCB).copy(alpha = (1f - wave) * .85f),
                r * (.85f + wave * 2.0f), c, style = Stroke(density * (1.3f - wave) + .5f)
            )
            drawCircle(
                Brush.radialGradient(
                    listOf(
                        Color.White.copy(alpha = (1f - wave) * .72f),
                        Color(0xFFFFA556).copy(alpha = (1f - wave) * .25f),
                        Color.Transparent
                    ), c, r * 2.4f
                ), r * 2.4f, c
            )
        }
    }
}

@Composable
internal fun HorizonScene(
    layout: HorizonLayout,
    photo: Bitmap,
    drag: Offset,
    progress: State<Float>,
    modifier: Modifier,
    isText: Boolean = false
) {
    val textures = rememberDiskResources()
    val vertices = remember { FloatArray((ROWS + 1) * (COLS + 1) * 2) }
    val colors = remember { IntArray((ROWS + 1) * (COLS + 1)) }
    val photoPaint = remember { Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG) }
    val shadowPaint = remember {
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.argb(95, 4, 8, 22) }
    }
    val samples = remember { val random = Random(817); FloatArray(2600) { random.nextFloat() } }
    val motion = ValueAnimator.areAnimatorsEnabled()
    var seconds by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(motion) {
        if (!motion) return@LaunchedEffect
        val start = withFrameNanos { it }
        while (progress.value < 1f) withFrameNanos { seconds = (it - start) / 1_000_000_000f }
    }
    Canvas(modifier) {
        val t = seconds
        val p = progress.value
        val c = layout.center
        val r = layout.radius
        val approach = if (drag == Offset.Zero) 0f else smooth(1.45f - (layout.dock + drag - c).getDistance() / max(1f, r * 2.2f))
        val flare = smooth((p - .35f) / .42f) * (1f - smooth((p - .77f) / .23f)) + .28f * approach * (1f - p)
        val wave = smooth((p - .72f) / .28f)
        val zoom = 1f + .14f * flare + .014f * sin(t * .92f)
        drawCircle(Color.Black, r * zoom * .96f, c)
        rotate(-10f + 2f * sin(t * .34f) + 6f * flare, c) {
            textures?.draw(drawContext.canvas.nativeCanvas, c, layout.diameter * zoom, t + p * .92f, flare)
            for (i in 0 until 118) {
                val a = samples[i] * TAU + t * (.28f + .40f * samples[i + 138]) + p * 3.1f
                val rad = r * (.98f + samples[i + 276] * 1.72f)
                val x = rad * cos(a)
                val y = rad * sin(a) * .20f + r * (samples[i + 414] - .5f) * .075f
                if (y < 0 && abs(x) < r * 1.04f) continue
                val pos = c + Offset(x, y)
                val length = (.018f + flare * .20f) * rad
                drawLine(
                    Color(0xFFFFE4B4).copy(alpha = .26f + .56f * samples[i + 552]),
                    pos, pos + Offset(-sin(a), cos(a) * .2f) * length, density * .6f
                )
            }
        }
        // Subtle gravitational dust stream drifting from the floating fragment toward the small black hole.
        if (p == 0f) {
            val from = layout.dock + drag
            val span = c - from
            val dirLen = max(1f, span.getDistance())
            val perp = Offset(-span.y / dirLen, span.x / dirLen)
            for (i in 0 until 14) {
                val u = ((t * (.55f + .35f * samples[i + 1800]) + samples[i + 1820]) % 1f)
                val arc = sin(u * 3.141593f) * (samples[i + 1840] - .5f) * r * 1.15f
                val pt = from + span * (.22f + u * .60f) + perp * arc
                val prev = from + span * (.22f + max(0f, u - .07f) * .60f) + perp * arc * .92f
                val alpha = sin(u * 3.141593f) * (.32f + .45f * approach)
                val col = if (isText && i % 2 == 0) Color(0xFF9AD8FF) else Color(0xFFFFDBA6)
                drawLine(col.copy(alpha = alpha), prev, pt, density * (.85f + .5f * samples[i + 1860]))
            }
        }
        if (p < .85f) {
            layout.mesh(vertices, colors, drag, p)
            val rect = RectF(
                layout.dock.x + drag.x - layout.cardWidth / 2,
                layout.dock.y + drag.y - layout.cardHeight / 2,
                layout.dock.x + drag.x + layout.cardWidth / 2,
                layout.dock.y + drag.y + layout.cardHeight / 2
            )
            val native = drawContext.canvas.nativeCanvas
            photoPaint.alpha = ((1f - smooth((p - .62f) / .205f)) * 255).toInt()
            if (p < .08f) {
                val corner = density * (if (isText) 10f else 8f)
                val shadowRect = RectF(rect.left, rect.top + density * 2.5f, rect.right, rect.bottom + density * 3.5f)
                native.drawRoundRect(shadowRect, corner, corner, shadowPaint)
                val path = android.graphics.Path().apply {
                    addRoundRect(rect, corner, corner, android.graphics.Path.Direction.CW)
                }
                native.save()
                native.clipPath(path)
                native.drawBitmap(photo, null, rect, photoPaint)
                native.restore()
                if (!isText) {
                    drawRoundRect(
                        Color(0xCCCBE2FF), Offset(rect.left, rect.top),
                        androidx.compose.ui.geometry.Size(rect.width(), rect.height()),
                        androidx.compose.ui.geometry.CornerRadius(corner), style = Stroke(density * 1.1f)
                    )
                }
            } else {
                native.drawBitmapMesh(photo, COLS, ROWS, vertices, 0, colors, 0, photoPaint)
            }
        }
        if (p > .13f && p < .96f) {
            for (i in 0 until 230) {
                val age = (p - .13f - .54f * samples[i]) / .29f
                if (age !in 0f..1f) continue
                val a = 1.565f + samples[i + 230] * .84f + age * age * 6.8f + samples[i + 460] * p * 3.2f
                val distance = r * (.08f + (1f - age) * (1.12f + samples[i + 690] * 1.24f))
                val head = c + Offset(cos(a), sin(a) * (.56f + .36f * samples[i + 920])) * distance
                val tail = head + Offset(sin(a), -cos(a) * .62f) * r * (.02f + age * .19f)
                val color = (if (i % 3 == 0) Color(0xFF97D7FF) else Color(0xFFFFDFB0)).copy(alpha = sin(age * 3.14159f))
                drawLine(color, head, tail, density * (.4f + samples[i + 1150] * 1.03f))
            }
        }
        if (wave > 0f && wave < 1f) {
            drawCircle(
                Color(0xFFFFEDCB).copy(alpha = (1f - wave) * .82f),
                r * (.77f + wave * 2.15f), c, style = Stroke(density * (1.1f - wave) + .5f)
            )
            drawCircle(
                Brush.radialGradient(
                    listOf(
                        Color.White.copy(alpha = (1f - wave) * .76f),
                        Color(0xFFFF9F51).copy(alpha = (1f - wave) * .24f),
                        Color.Transparent
                    ), c, r * 2.5f
                ), r * 2.5f, c
            )
        }
    }
}
