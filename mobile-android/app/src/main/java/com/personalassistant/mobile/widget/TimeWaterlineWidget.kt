package com.personalassistant.mobile.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.R
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.voice.BlindVoiceActivity
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

class TimeWaterlineWidget : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateSingle(context, appWidgetManager, appWidgetId, appWidgetManager.getAppWidgetOptions(appWidgetId))
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        updateSingle(context, appWidgetManager, appWidgetId, newOptions)
    }

    companion object {
        private val FRAME_IDS = intArrayOf(
            R.id.waterline_frame_0,
            R.id.waterline_frame_1,
            R.id.waterline_frame_2,
            R.id.waterline_frame_3,
            R.id.waterline_frame_4
        )

        private data class WaveTheme(
            val skyTop: Int,
            val skyBottom: Int,
            val backWaveTop: Int,
            val midWaveTop: Int,
            val frontWaveTop: Int,
            val frontWaveBottom: Int,
            val accent: Int,
            val statusColor: Int
        )

        private data class BubbleSpec(
            val xRatio: Float,
            val baseYOffset: Float,
            val radiusRatio: Float,
            val speed: Float
        )

        private val BUBBLES = listOf(
            BubbleSpec(0.14f, 0.25f, 0.016f, 1.0f),
            BubbleSpec(0.28f, 0.55f, 0.022f, 1.2f),
            BubbleSpec(0.46f, 0.34f, 0.014f, 0.9f),
            BubbleSpec(0.62f, 0.68f, 0.020f, 1.1f),
            BubbleSpec(0.78f, 0.42f, 0.015f, 1.3f),
            BubbleSpec(0.88f, 0.72f, 0.018f, 0.8f)
        )

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TimeWaterlineWidget::class.java))
            for (id in ids) {
                updateSingle(context, manager, id, manager.getAppWidgetOptions(id))
            }
        }

        fun requestPin(context: Context): Boolean {
            val manager = AppWidgetManager.getInstance(context)
            if (!manager.isRequestPinAppWidgetSupported) return false
            val provider = ComponentName(context, TimeWaterlineWidget::class.java)
            return manager.requestPinAppWidget(provider, null, null)
        }

        private fun updateSingle(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int,
            options: Bundle?
        ) {
            val events = CacheStore(context).loadSnapshot().events
            val ambient = AmbientRhythm.compute(events, System.currentTimeMillis())

            val minW = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)?.takeIf { it > 0 } ?: 250
            val minH = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 130)?.takeIf { it > 0 } ?: 130
            val aspect = (minW.toFloat() / minH.toFloat()).coerceIn(0.65f, 3.6f)
            val bmpW = 260
            val bmpH = (bmpW / aspect).roundToInt().coerceIn(120, 320)

            val theme = themeOf(ambient.level)
            val views = RemoteViews(context.packageName, R.layout.widget_time_waterline)

            for (frameIdx in FRAME_IDS.indices) {
                val phase = (frameIdx.toFloat() / FRAME_IDS.size.toFloat()) * (2f * PI.toFloat())
                val bmp = renderFluidFrame(
                    width = bmpW,
                    height = bmpH,
                    snapshot = ambient,
                    phase = phase,
                    progressFrac = frameIdx.toFloat() / FRAME_IDS.size.toFloat(),
                    theme = theme
                )
                views.setImageViewBitmap(FRAME_IDS[frameIdx], bmp)
            }

            // Crisp native overlay text & responsive sizing
            val isCompactSquare = minW < 185
            views.setTextViewText(R.id.waterline_status_pill, "● ${ambient.statusWord} · ${ambient.percentText}")
            views.setTextColor(R.id.waterline_status_pill, theme.statusColor)
            views.setViewVisibility(R.id.waterline_meta_pill, if (isCompactSquare) View.GONE else View.VISIBLE)
            views.setTextViewText(R.id.waterline_meta_pill, "${ambient.todayCount} 项 · ${ambient.hoursText}h")

            views.setTextViewText(
                R.id.waterline_headline,
                if (isCompactSquare) ambient.shortHeadline else ambient.headline
            )
            views.setTextViewTextSize(
                R.id.waterline_headline,
                TypedValue.COMPLEX_UNIT_SP,
                if (isCompactSquare) 14f else 15.5f
            )
            views.setTextViewText(R.id.waterline_subline, ambient.hintLine)
            views.setViewVisibility(R.id.waterline_subline, if (minH < 120) View.GONE else View.VISIBLE)
            val micBgRes = when (ambient.level) {
                BusynessLevel.CALM -> R.drawable.widget_mic_fab_calm
                BusynessLevel.BALANCED -> R.drawable.widget_mic_fab_balanced
                BusynessLevel.DENSE -> R.drawable.widget_mic_fab
            }
            views.setInt(R.id.waterline_mic_btn, "setBackgroundResource", micBgRes)

            val openAppIntent = PendingIntent.getActivity(
                context,
                appWidgetId * 10 + 1,
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.waterline_root, openAppIntent)

            val blindVoiceIntent = PendingIntent.getActivity(
                context,
                appWidgetId * 10 + 2,
                Intent(context, BlindVoiceActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.waterline_mic_btn, blindVoiceIntent)

            manager.updateAppWidget(appWidgetId, views)
        }

        private fun themeOf(level: BusynessLevel): WaveTheme = when (level) {
            BusynessLevel.CALM -> WaveTheme(
                skyTop = Color.parseColor("#FCFBF7"),
                skyBottom = Color.parseColor("#F1F6F3"),
                backWaveTop = Color.parseColor("#D9EFE6"),
                midWaveTop = Color.parseColor("#BCE4D6"),
                frontWaveTop = Color.parseColor("#98D5C1"),
                frontWaveBottom = Color.parseColor("#6EBEAA"),
                accent = Color.parseColor("#3D8B74"),
                statusColor = Color.parseColor("#215747")
            )
            BusynessLevel.BALANCED -> WaveTheme(
                skyTop = Color.parseColor("#FCFBF7"),
                skyBottom = Color.parseColor("#FAF3E8"),
                backWaveTop = Color.parseColor("#FBE7C6"),
                midWaveTop = Color.parseColor("#F6D49C"),
                frontWaveTop = Color.parseColor("#EEBE74"),
                frontWaveBottom = Color.parseColor("#DCA04C"),
                accent = Color.parseColor("#B8791F"),
                statusColor = Color.parseColor("#734A10")
            )
            BusynessLevel.DENSE -> WaveTheme(
                skyTop = Color.parseColor("#FCFBF7"),
                skyBottom = Color.parseColor("#FBEEEA"),
                backWaveTop = Color.parseColor("#FAD7CE"),
                midWaveTop = Color.parseColor("#F5B7A7"),
                frontWaveTop = Color.parseColor("#EE957F"),
                frontWaveBottom = Color.parseColor("#E06D53"),
                accent = Color.parseColor("#C74B32"),
                statusColor = Color.parseColor("#7C2B1A")
            )
        }

        private fun renderFluidFrame(
            width: Int,
            height: Int,
            snapshot: AmbientSnapshot,
            phase: Float,
            progressFrac: Float,
            theme: WaveTheme
        ): Bitmap {
            val bmp = Bitmap.createBitmap(width, height, Bitmap.Config.RGB_565)
            val canvas = Canvas(bmp)
            val w = width.toFloat()
            val h = height.toFloat()

            // Luminous porcelain-to-mist backdrop
            val skyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(0f, 0f, 0f, h, theme.skyTop, theme.skyBottom, Shader.TileMode.CLAMP)
            }
            canvas.drawRect(0f, 0f, w, h, skyPaint)

            // Balanced waterline band: 26%..66% down from top so top status pill & wave silhouette always shine
            val waterTop = h * (0.66f - snapshot.dayProgress * 0.40f)
            val ampBase = (h * 0.045f).coerceIn(6f, 14f)

            // Layer 1 (far tide): gentle slow swell
            drawGradientWave(
                canvas = canvas,
                width = width,
                height = height,
                baseY = waterTop - ampBase * 0.7f,
                amplitude = ampBase * 0.85f,
                cycles = 1.6f,
                phase = phase,
                topColor = theme.backWaveTop,
                bottomColor = theme.midWaveTop
            )

            // Layer 2 (mid tide): counter-phase translucent gradient wave
            drawGradientWave(
                canvas = canvas,
                width = width,
                height = height,
                baseY = waterTop + ampBase * 0.25f,
                amplitude = ampBase * 1.05f,
                cycles = 2.1f,
                phase = -phase + 1.1f,
                topColor = theme.midWaveTop,
                bottomColor = theme.frontWaveBottom
            )

            // Layer 3 (foreground tide): rich gradient + specular meniscus highlight
            drawGradientWave(
                canvas = canvas,
                width = width,
                height = height,
                baseY = waterTop + ampBase * 0.85f,
                amplitude = ampBase * 0.92f,
                cycles = 1.8f,
                phase = phase + 2.3f,
                topColor = theme.frontWaveTop,
                bottomColor = theme.frontWaveBottom,
                drawCrestHighlight = true
            )

            // Soft radial caustic glow inside the water body
            val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = RadialGradient(
                    w * 0.34f,
                    (waterTop + h) * 0.55f,
                    w * 0.52f,
                    Color.argb(68, 255, 255, 255),
                    Color.argb(0, 255, 255, 255),
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawCircle(w * 0.34f, (waterTop + h) * 0.55f, w * 0.52f, glowPaint)

            // Gently rising translucent bubbles inside fluid depth
            val bubbleFill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(86, 255, 255, 255)
                style = Paint.Style.FILL
            }
            val bubbleRing = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(120, 255, 255, 255)
                style = Paint.Style.STROKE
                strokeWidth = 1.1f
            }
            val depthSpan = (h - waterTop - 10f).coerceAtLeast(24f)
            for (b in BUBBLES) {
                val loopFrac = (b.baseYOffset + progressFrac * b.speed) % 1f
                val by = h - 6f - loopFrac * (depthSpan * 0.86f)
                val bx = w * b.xRatio + sin(phase + b.xRatio * 10f) * 3.5f
                val r = (minOf(w, h) * b.radiusRatio).coerceIn(2.2f, 5.5f)
                if (by > waterTop + r + 4f) {
                    canvas.drawCircle(bx, by, r, bubbleFill)
                    canvas.drawCircle(bx, by, r, bubbleRing)
                }
            }

            // Minimalist left calibration ticks + glowing waterline indicator dot
            val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(46, 25, 24, 22)
                strokeWidth = 1.4f
                strokeCap = Paint.Cap.ROUND
            }
            for (step in 1..5) {
                val y = h * (step / 6f)
                val len = if (step % 2 == 0) 9f else 5f
                canvas.drawLine(8f, y, 8f + len, y, tickPaint)
            }
            val markerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.accent }
            canvas.drawCircle(10f, waterTop.coerceIn(18f, h - 18f), 3.4f, markerPaint)

            return bmp
        }

        private fun drawGradientWave(
            canvas: Canvas,
            width: Int,
            height: Int,
            baseY: Float,
            amplitude: Float,
            cycles: Float,
            phase: Float,
            topColor: Int,
            bottomColor: Int,
            drawCrestHighlight: Boolean = false
        ) {
            val w = width.toFloat()
            val h = height.toFloat()
            val fillPath = Path().apply {
                moveTo(0f, h)
                lineTo(0f, baseY + amplitude * sin(phase))
                var x = 0
                while (x <= width) {
                    val normX = x.toFloat() / w
                    val y = baseY + amplitude * sin(normX * cycles * 2f * PI.toFloat() + phase)
                    lineTo(x.toFloat(), y)
                    x += 10
                }
                lineTo(w, h)
                close()
            }
            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                shader = LinearGradient(0f, baseY - amplitude, 0f, h, topColor, bottomColor, Shader.TileMode.CLAMP)
            }
            canvas.drawPath(fillPath, fillPaint)

            if (drawCrestHighlight) {
                val crestPath = Path()
                var x = 0
                while (x <= width) {
                    val normX = x.toFloat() / w
                    val y = baseY + amplitude * sin(normX * cycles * 2f * PI.toFloat() + phase)
                    if (x == 0) crestPath.moveTo(0f, y) else crestPath.lineTo(x.toFloat(), y)
                    x += 10
                }
                val crestPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.STROKE
                    strokeWidth = 1.8f
                    color = Color.argb(185, 255, 255, 255)
                }
                canvas.drawPath(crestPath, crestPaint)
            }
        }
    }
}
