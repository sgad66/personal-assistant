package com.personalassistant.mobile.capture

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.AccelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

object PixelScreenshotRadarOverlay {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var rootOverlay: View? = null

    @SuppressLint("ClickableViewAccessibility")
    fun show(
        context: Context,
        imageUri: Uri?,
        classified: ClassifiedCapture
    ) {
        val appCtx = context.applicationContext
        val wm = appCtx.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        dismiss(wm)

        val metrics = appCtx.resources.displayMetrics
        val screenW = metrics.widthPixels
        val screenH = metrics.heightPixels
        val dp = { v: Int ->
            TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), metrics).toInt()
        }
        val haptics = AndroidHapticEngine(appCtx) { true }

        val container = FrameLayout(appCtx)

        // 1. Right-edge Pixel Suction Portal
        val portalWidth = dp(56)
        val portalHeight = dp(210)
        val portalBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadii = floatArrayOf(dp(16).toFloat(), dp(16).toFloat(), 0f, 0f, 0f, 0f, dp(16).toFloat(), dp(16).toFloat())
            setColor(Color.parseColor("#CC141B29"))
            setStroke(dp(2), Color.parseColor("#22F3E8"))
        }
        val portalView = LinearLayout(appCtx).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = portalBg
            setPadding(dp(6), dp(12), dp(6), dp(12))
            elevation = dp(10).toFloat()
        }
        val portalIcon = TextView(appCtx).apply {
            text = "🌀"
            textSize = 20f
            gravity = Gravity.CENTER
        }
        val portalLabel = TextView(appCtx).apply {
            text = "拖\n入\n此\n侧"
            setTextColor(Color.parseColor("#7DF9FF"))
            textSize = 11.5f
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, 0)
        }
        portalView.addView(portalIcon)
        portalView.addView(portalLabel)
        val portalParams = FrameLayout.LayoutParams(portalWidth, portalHeight).apply {
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        container.addView(portalView, portalParams)

        // 2. Draggable Pixel Screenshot Prompt Card
        val cardWidth = (screenW * 0.68f).toInt().coerceIn(dp(230), dp(310))
        val isSchedule = classified.category == CaptureCategory.SCHEDULE && classified.schedule != null
        val accentHex = if (isSchedule) "#FF7E5F" else "#22F3E8"

        val cardBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(6).toFloat()
            setColor(Color.parseColor("#FA182030"))
            setStroke(dp(3), Color.parseColor(accentHex))
        }
        val card = LinearLayout(appCtx).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg
            setPadding(dp(12), dp(11), dp(12), dp(11))
            elevation = dp(14).toFloat()
        }

        val headerRow = LinearLayout(appCtx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val badgeView = TextView(appCtx).apply {
            text = if (isSchedule) "👾 截屏雷达 · 识别到日程" else "👾 截屏雷达 · 攻略/图文"
            setTextColor(Color.parseColor(accentHex))
            textSize = 11.5f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val closeBtn = TextView(appCtx).apply {
            text = "✕"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 14f
            setPadding(dp(8), dp(2), dp(2), dp(2))
        }
        headerRow.addView(badgeView)
        headerRow.addView(closeBtn)
        card.addView(headerRow)

        val bodyRow = LinearLayout(appCtx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(6))
        }

        val thumbBitmap = imageUri?.let { decodeThumbnail(appCtx, it, dp(52)) }
        if (thumbBitmap != null) {
            val thumbView = ImageView(appCtx).apply {
                setImageBitmap(thumbBitmap)
                scaleType = ImageView.ScaleType.CENTER_CROP
                layoutParams = LinearLayout.LayoutParams(dp(50), dp(64)).apply {
                    marginEnd = dp(10)
                }
                background = GradientDrawable().apply {
                    setStroke(dp(2), Color.parseColor("#475569"))
                }
            }
            bodyRow.addView(thumbView)
        }

        val textCol = LinearLayout(appCtx).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val questionText = TextView(appCtx).apply {
            text = "要收入 AI 日程助手吗？"
            setTextColor(Color.WHITE)
            textSize = 13.5f
            setTypeface(typeface, Typeface.BOLD)
        }
        val summaryText = TextView(appCtx).apply {
            text = when {
                isSchedule -> {
                    val s = classified.schedule!!
                    val fmt = SimpleDateFormat("M/d HH:mm", Locale.getDefault()).format(Date(s.startAt))
                    "${s.title}\n$fmt → 排进日晷"
                }
                classified.knowledge != null -> {
                    val k = classified.knowledge
                    "${k.title}\n词云：${k.keywords.take(3).joinToString(" / ")}"
                }
                else -> "拖入右侧，自动沉淀进近期焦点"
            }
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 11.5f
            maxLines = 3
            setPadding(0, dp(3), 0, 0)
        }
        textCol.addView(questionText)
        textCol.addView(summaryText)
        bodyRow.addView(textCol)
        card.addView(bodyRow)

        val dragHint = TextView(appCtx).apply {
            text = "👉 按住卡片拖入右侧传送门 · 不拖不入库"
            setTextColor(Color.parseColor("#FDE047"))
            textSize = 11f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
        }
        card.addView(dragHint)

        val startX = dp(14).toFloat()
        val startY = (screenH * 0.34f)
        val cardParams = FrameLayout.LayoutParams(cardWidth, FrameLayout.LayoutParams.WRAP_CONTENT)
        card.translationX = startX
        card.translationY = startY
        container.addView(card, cardParams)

        // 3. Pixel Vortex Canvas View (hidden until drop)
        val vortexView = PixelVortexCanvasView(appCtx).apply {
            visibility = View.GONE
        }
        container.addView(
            vortexView,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )

        val windowParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )

        val autoDismissRunnable = Runnable {
            card.animate().alpha(0f).translationX(-dp(40).toFloat()).setDuration(220L).withEndAction {
                dismiss(wm)
            }.start()
        }

        closeBtn.setOnClickListener {
            haptics.play(HapticPattern.TICK)
            mainHandler.removeCallbacks(autoDismissRunnable)
            dismiss(wm)
        }

        var downRawX = 0f
        var downRawY = 0f
        var origX = startX
        var origY = startY
        var inDropZone = false
        var consumed = false

        card.setOnTouchListener { _, event ->
            if (consumed) return@setOnTouchListener true
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    mainHandler.removeCallbacks(autoDismissRunnable)
                    downRawX = event.rawX
                    downRawY = event.rawY
                    origX = card.translationX
                    origY = card.translationY
                    haptics.play(HapticPattern.SOFT_TAP)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val nx = (origX + (event.rawX - downRawX)).coerceIn(0f, (screenW - cardWidth / 2).toFloat())
                    val ny = (origY + (event.rawY - downRawY)).coerceIn(dp(40).toFloat(), (screenH - dp(160)).toFloat())
                    card.translationX = nx
                    card.translationY = ny

                    val cardCenterX = nx + cardWidth * 0.65f
                    val nowInZone = cardCenterX >= screenW * 0.62f || event.rawX >= screenW * 0.72f
                    if (nowInZone != inDropZone) {
                        inDropZone = nowInZone
                        if (inDropZone) {
                            haptics.play(HapticPattern.TICK)
                            portalView.animate().scaleX(1.18f).scaleY(1.12f).setDuration(140L).start()
                            portalBg.setColor(Color.parseColor("#E60E7490"))
                            portalBg.setStroke(dp(3), Color.parseColor("#FDE047"))
                            portalLabel.text = "松\n手\n吸\n入"
                        } else {
                            portalView.animate().scaleX(1f).scaleY(1f).setDuration(140L).start()
                            portalBg.setColor(Color.parseColor("#CC141B29"))
                            portalBg.setStroke(dp(2), Color.parseColor("#22F3E8"))
                            portalLabel.text = "拖\n入\n此\n侧"
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (inDropZone) {
                        consumed = true
                        haptics.play(HapticPattern.TASK_COMPLETE)

                        val cardCenter = RectF(
                            card.translationX,
                            card.translationY,
                            card.translationX + card.width,
                            card.translationY + card.height
                        )
                        val targetX = screenW - dp(24).toFloat()
                        val targetY = screenH * 0.5f

                        card.animate()
                            .scaleX(0.18f)
                            .scaleY(0.18f)
                            .alpha(0f)
                            .translationX(targetX - card.width * 0.5f)
                            .translationY(targetY - card.height * 0.5f)
                            .setDuration(260L)
                            .setInterpolator(AccelerateInterpolator())
                            .start()

                        // Persist according to classification
                        if (isSchedule) {
                            IngestHelper.persistCandidateAndSyncAsync(appCtx, classified.schedule!!)
                        } else if (classified.knowledge != null) {
                            IngestHelper.persistFocusKnowledgeAndSyncAsync(appCtx, classified.knowledge)
                        }

                        vortexView.visibility = View.VISIBLE
                        vortexView.playVortex(cardCenter.centerX(), cardCenter.centerY(), targetX, targetY) {
                            showConfirmationChip(container, appCtx, dp, classified) {
                                dismiss(wm)
                            }
                        }
                    } else {
                        card.animate()
                            .translationX(startX)
                            .translationY(startY)
                            .setDuration(220L)
                            .setInterpolator(OvershootInterpolator(1.1f))
                            .start()
                        mainHandler.postDelayed(autoDismissRunnable, 7_000L)
                    }
                    true
                }
                else -> false
            }
        }

        card.alpha = 0f
        card.translationX = startX - dp(40)
        runCatching {
            wm.addView(container, windowParams)
            rootOverlay = container
            card.animate().alpha(1f).translationX(startX).setDuration(240L).start()
            haptics.play(HapticPattern.SOFT_TAP)
            mainHandler.postDelayed(autoDismissRunnable, 9_000L)
        }
    }

    private fun showConfirmationChip(
        container: FrameLayout,
        context: Context,
        dp: (Int) -> Int,
        classified: ClassifiedCapture,
        onDone: () -> Unit
    ) {
        val msg = if (classified.category == CaptureCategory.SCHEDULE && classified.schedule != null) {
            "👾 已排进日晷 · ${classified.schedule.title}"
        } else {
            val kw = classified.knowledge?.keywords?.take(2)?.joinToString(" / ").orEmpty()
            "👾 已沉淀进「近期焦点」词云 · $kw"
        }
        val chip = TextView(context).apply {
            text = msg
            setTextColor(Color.parseColor("#0B242A"))
            textSize = 12.5f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setPadding(dp(14), dp(9), dp(14), dp(9))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(6).toFloat()
                setColor(Color.parseColor("#22F3E8"))
                setStroke(dp(2), Color.parseColor("#121824"))
            }
        }
        val params = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
            marginEnd = dp(16)
        }
        container.addView(chip, params)
        chip.alpha = 0f
        chip.animate().alpha(1f).setDuration(180L).withEndAction {
            mainHandler.postDelayed({ onDone() }, 1400L)
        }.start()
    }

    private fun dismiss(wm: WindowManager) {
        val view = rootOverlay ?: return
        rootOverlay = null
        runCatching { wm.removeViewImmediate(view) }
    }

    private fun decodeThumbnail(context: Context, uri: Uri, targetPx: Int): Bitmap? {
        return runCatching {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            }
            var sample = 1
            while (opts.outWidth / sample > targetPx * 2 && opts.outHeight / sample > targetPx * 2) {
                sample *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, decodeOpts)
            }
        }.getOrNull()
    }
}

private class PixelVortexCanvasView(context: Context) : View(context) {
    private data class PixelParticle(
        val angle0: Float,
        val radius0: Float,
        val size: Float,
        val color: Int
    )

    private val palette = intArrayOf(
        Color.parseColor("#22F3E8"),
        Color.parseColor("#FF7E5F"),
        Color.parseColor("#FDE047"),
        Color.parseColor("#A78BFA"),
        Color.WHITE
    )
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val particles = mutableListOf<PixelParticle>()
    private var originX = 0f
    private var originY = 0f
    private var targetX = 0f
    private var targetY = 0f
    private var progress = 0f

    fun playVortex(fromX: Float, fromY: Float, toX: Float, toY: Float, onFinish: () -> Unit) {
        originX = fromX
        originY = fromY
        targetX = toX
        targetY = toY
        particles.clear()
        val rng = Random(System.currentTimeMillis())
        repeat(42) { idx ->
            particles.add(
                PixelParticle(
                    angle0 = (idx * 0.35f) + rng.nextFloat() * 1.4f,
                    radius0 = 24f + rng.nextFloat() * 120f,
                    size = 10f + rng.nextFloat() * 14f,
                    color = palette[idx % palette.size]
                )
            )
        }
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 620L
            addUpdateListener { anim ->
                progress = anim.animatedValue as Float
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    visibility = GONE
                    onFinish()
                }
            })
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (particles.isEmpty()) return
        val cx = originX + (targetX - originX) * progress
        val cy = originY + (targetY - originY) * progress
        val decay = (1f - progress).coerceIn(0f, 1f)
        for (p in particles) {
            val angle = p.angle0 + progress * 7.2f
            val r = p.radius0 * decay
            val px = cx + cos(angle) * r
            val py = cy + sin(angle) * r
            val s = p.size * (0.35f + 0.65f * decay)
            paint.color = p.color
            paint.alpha = (255 * decay).toInt().coerceIn(0, 255)
            canvas.drawRect(px - s / 2f, py - s / 2f, px + s / 2f, py + s / 2f, paint)
        }
    }
}
