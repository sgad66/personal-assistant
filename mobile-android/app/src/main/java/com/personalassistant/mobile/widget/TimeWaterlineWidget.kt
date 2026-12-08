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
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.widget.RemoteViews
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.R
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.voice.BlindVoiceActivity
import kotlin.math.sin

class TimeWaterlineWidget : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateSingle(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TimeWaterlineWidget::class.java))
            for (id in ids) {
                updateSingle(context, manager, id)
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
            appWidgetId: Int
        ) {
            val events = CacheStore(context).loadSnapshot().events
            val ambient = AmbientRhythm.compute(events, System.currentTimeMillis())
            val bitmap = renderWaterlineBitmap(ambient)

            val views = RemoteViews(context.packageName, R.layout.widget_time_waterline)
            views.setImageViewBitmap(R.id.waterline_canvas, bitmap)

            val openAppIntent = PendingIntent.getActivity(
                context,
                appWidgetId * 10 + 1,
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.waterline_canvas, openAppIntent)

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

        private fun renderWaterlineBitmap(snapshot: AmbientSnapshot): Bitmap {
            val w = 720
            val h = 300
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)

            val outerRect = RectF(0f, 0f, w.toFloat(), h.toFloat())
            val corner = 44f
            val clipPath = Path().apply {
                addRoundRect(outerRect, corner, corner, Path.Direction.CW)
            }
            canvas.save()
            canvas.clipPath(clipPath)

            // Warm porcelain / e-ink paper background
            val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#FAF8F2")
            }
            canvas.drawRect(outerRect, bgPaint)

            // Fluid waterline rising monotonically across the day
            val waterTop = h * (1f - snapshot.dayProgress * 0.78f - 0.12f)
            val (waveBackColor, waveFrontColor, accentColor) = when (snapshot.level) {
                BusynessLevel.CALM -> Triple(
                    Color.parseColor("#D4EFE5"),
                    Color.parseColor("#BCE4D6"),
                    Color.parseColor("#3D8B74")
                )
                BusynessLevel.BALANCED -> Triple(
                    Color.parseColor("#FBE8C8"),
                    Color.parseColor("#F7D8A8"),
                    Color.parseColor("#C98A2E")
                )
                BusynessLevel.DENSE -> Triple(
                    Color.parseColor("#FAD7CE"),
                    Color.parseColor("#F5BEB0"),
                    Color.parseColor("#E06D53")
                )
            }

            drawWaveLayer(canvas, w, h, waterTop - 10f, 10f, 0.012f, 0.9f, waveBackColor)
            drawWaveLayer(canvas, w, h, waterTop + 6f, 8f, 0.016f, 2.4f, waveFrontColor)

            // Subtle ruler ticks on the left border (e-ink scale metaphor)
            val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#33191816")
                strokeWidth = 2.2f
            }
            for (step in 1..5) {
                val y = h * (step / 6f)
                val len = if (step % 2 == 0) 20f else 12f
                canvas.drawLine(24f, y, 24f + len, y, tickPaint)
            }

            // Headline & tranquil rhythm subline
            val headlinePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#1E1C19")
                textSize = 36f
                typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            }
            canvas.drawText(snapshot.headline, 60f, 118f, headlinePaint)

            val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#6A645D")
                textSize = 23f
            }
            canvas.drawText(snapshot.subline, 60f, 166f, subPaint)

            // Bottom-right blind-voice mic pill cue
            val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accentColor }
            val cx = w - 64f
            val cy = h - 62f
            canvas.drawCircle(cx, cy, 32f, badgePaint)

            val micPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                strokeWidth = 3.5f
                style = Paint.Style.STROKE
                strokeCap = Paint.Cap.ROUND
            }
            canvas.drawRoundRect(RectF(cx - 6f, cy - 13f, cx + 6f, cy + 3f), 6f, 6f, micPaint)
            canvas.drawArc(RectF(cx - 12f, cy - 5f, cx + 12f, cy + 11f), 0f, 180f, false, micPaint)
            canvas.drawLine(cx, cy + 11f, cx, cy + 16f, micPaint)

            canvas.restore()

            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 2.5f
                color = Color.parseColor("#24191816")
            }
            canvas.drawRoundRect(RectF(1.5f, 1.5f, w - 1.5f, h - 1.5f), corner, corner, borderPaint)

            return bmp
        }

        private fun drawWaveLayer(
            canvas: Canvas,
            width: Int,
            height: Int,
            baseY: Float,
            amplitude: Float,
            freq: Float,
            phase: Float,
            fillColor: Int
        ) {
            val path = Path().apply {
                moveTo(0f, height.toFloat())
                lineTo(0f, baseY)
                var x = 0
                while (x <= width) {
                    val y = baseY + amplitude * sin(x * freq + phase)
                    lineTo(x.toFloat(), y)
                    x += 18
                }
                lineTo(width.toFloat(), height.toFloat())
                close()
            }
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = fillColor
                style = Paint.Style.FILL
            }
            canvas.drawPath(path, paint)
        }
    }
}
