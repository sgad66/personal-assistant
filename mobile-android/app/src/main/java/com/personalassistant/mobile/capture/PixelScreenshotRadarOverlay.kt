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
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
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
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.personalassistant.mobile.ui.haptics.AndroidHapticEngine
import com.personalassistant.mobile.ui.haptics.HapticPattern
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

object PixelScreenshotRadarOverlay {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var rootOverlay: View? = null
    private val activeAnimators = mutableListOf<Animator>()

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

        val isSchedule = classified.category == CaptureCategory.SCHEDULE && classified.schedule != null
        val accentHex = if (isSchedule) "#FF7E5F" else "#22F3E8"
        val accentInt = Color.parseColor(accentHex)

        // 0. Full-screen holographic radar backdrop (shockwave rings + drag energy tractor beam)
        val backdropFx = RadarBackdropFxView(appCtx, accentInt).also {
            activeAnimators.addAll(it.startLoops())
        }
        container.addView(
            backdropFx,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )

        // 1. Right-edge Cyber Singularity Portal
        val portalWidth = dp(76)
        val portalHeight = dp(240)
        val portalBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadii = floatArrayOf(dp(22).toFloat(), dp(22).toFloat(), 0f, 0f, 0f, 0f, dp(22).toFloat(), dp(22).toFloat())
            setColor(Color.parseColor("#CC0D1322"))
            setStroke(dp(2), Color.parseColor("#22F3E8"))
        }
        val portalView = FrameLayout(appCtx).apply {
            background = portalBg
            elevation = dp(12).toFloat()
        }
        val portalCanvas = CyberPortalView(appCtx).also {
            activeAnimators.add(it.startSpin())
        }
        portalView.addView(
            portalCanvas,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )
        val portalLabel = TextView(appCtx).apply {
            text = "拖\n入\n传\n送"
            setTextColor(Color.parseColor("#9AF9FF"))
            textSize = 11f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        portalView.addView(
            portalLabel,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT).apply {
                gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                bottomMargin = dp(14)
            }
        )
        val portalParams = FrameLayout.LayoutParams(portalWidth, portalHeight).apply {
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        container.addView(portalView, portalParams)

        // 2. Draggable Holographic Pixel Radar Card
        val cardWidth = (screenW * 0.70f).toInt().coerceIn(dp(236), dp(316))
        val cardBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(12).toFloat()
            colors = intArrayOf(Color.parseColor("#F7101829"), Color.parseColor("#FA1B2438"))
            orientation = GradientDrawable.Orientation.TL_BR
            setStroke(dp(2), accentInt)
        }
        val card = LinearLayout(appCtx).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg
            setPadding(dp(13), dp(12), dp(13), dp(12))
            elevation = dp(16).toFloat()
        }

        val headerRow = LinearLayout(appCtx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val badgeView = TextView(appCtx).apply {
            text = if (isSchedule) "👾 RADAR · 识别到日程" else "👾 RADAR · 攻略/干货"
            setTextColor(accentInt)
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
            setPadding(0, dp(9), 0, dp(7))
        }

        val thumbBitmap = imageUri?.let { decodeThumbnail(appCtx, it, dp(56)) }
        val scanThumb = ScanlineThumbnailView(appCtx, thumbBitmap, accentInt).also {
            activeAnimators.add(it.startScan())
        }
        scanThumb.layoutParams = LinearLayout.LayoutParams(dp(54), dp(68)).apply {
            marginEnd = dp(11)
        }
        bodyRow.addView(scanThumb)

        val textCol = LinearLayout(appCtx).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val questionText = TextView(appCtx).apply {
            text = "收入 AI 日程助手？"
            setTextColor(Color.WHITE)
            textSize = 14f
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
                    "${k.title}\n焦点：${k.keywords.take(3).joinToString(" / ")}"
                }
                else -> "拖入右侧时空传送门，自动归档"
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
            text = "⚡ 按住拖入右侧量子漩涡 · 不拖不入库"
            setTextColor(Color.parseColor("#FDE047"))
            textSize = 11f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
        }
        card.addView(dragHint)

        val startX = dp(16).toFloat()
        val startY = screenH * 0.34f
        val cardParams = FrameLayout.LayoutParams(cardWidth, FrameLayout.LayoutParams.WRAP_CONTENT)
        card.translationX = startX
        card.translationY = startY
        container.addView(card, cardParams)

        // 3. Supercharged Particle Vortex + Implosion Canvas View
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
            card.animate().alpha(0f).translationX(-dp(44).toFloat()).setDuration(220L).withEndAction {
                dismiss(wm)
            }.start()
        }

        closeBtn.setOnClickListener {
            haptics.play(HapticPattern.TICK)
            mainHandler.removeCallbacks(autoDismissRunnable)
            dismiss(wm)
        }

        val portalTargetX = screenW - dp(36).toFloat()
        val portalTargetY = screenH * 0.5f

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
                    card.animate().scaleX(1.03f).scaleY(1.03f).setDuration(120L).start()
                    backdropFx.updateTether(
                        dragging = true,
                        inZone = false,
                        fromX = origX + cardWidth * 0.5f,
                        fromY = origY + card.height * 0.5f,
                        toX = portalTargetX,
                        toY = portalTargetY
                    )
                    haptics.play(HapticPattern.SOFT_TAP)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val nx = (origX + (event.rawX - downRawX)).coerceIn(0f, (screenW - cardWidth / 2).toFloat())
                    val ny = (origY + (event.rawY - downRawY)).coerceIn(dp(40).toFloat(), (screenH - dp(160)).toFloat())
                    card.translationX = nx
                    card.translationY = ny
                    card.rotation = ((nx - startX) / screenW.coerceAtLeast(1)) * 9f

                    backdropFx.updateTether(
                        dragging = true,
                        inZone = inDropZone,
                        fromX = nx + cardWidth * 0.5f,
                        fromY = ny + card.height * 0.5f,
                        toX = portalTargetX,
                        toY = portalTargetY
                    )

                    val cardCenterX = nx + cardWidth * 0.64f
                    val nowInZone = cardCenterX >= screenW * 0.60f || event.rawX >= screenW * 0.70f
                    if (nowInZone != inDropZone) {
                        inDropZone = nowInZone
                        portalCanvas.setSupercharged(inDropZone)
                        backdropFx.updateTether(
                            dragging = true,
                            inZone = inDropZone,
                            fromX = nx + cardWidth * 0.5f,
                            fromY = ny + card.height * 0.5f,
                            toX = portalTargetX,
                            toY = portalTargetY
                        )
                        if (inDropZone) {
                            haptics.play(HapticPattern.TICK)
                            portalView.animate().scaleX(1.18f).scaleY(1.12f).setDuration(140L).start()
                            portalBg.setColor(Color.parseColor("#EB122645"))
                            portalBg.setStroke(dp(3), Color.parseColor("#FDE047"))
                            portalLabel.setTextColor(Color.parseColor("#FDE047"))
                            portalLabel.text = "松\n手\n吸\n入"
                        } else {
                            portalView.animate().scaleX(1f).scaleY(1f).setDuration(140L).start()
                            portalBg.setColor(Color.parseColor("#CC0D1322"))
                            portalBg.setStroke(dp(2), Color.parseColor("#22F3E8"))
                            portalLabel.setTextColor(Color.parseColor("#9AF9FF"))
                            portalLabel.text = "拖\n入\n传\n送"
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (inDropZone) {
                        consumed = true
                        haptics.play(HapticPattern.TASK_COMPLETE)
                        backdropFx.updateTether(false, false, 0f, 0f, 0f, 0f)

                        val cardCenter = RectF(
                            card.translationX,
                            card.translationY,
                            card.translationX + card.width,
                            card.translationY + card.height
                        )

                        card.animate()
                            .scaleX(0.12f)
                            .scaleY(0.12f)
                            .rotation(24f)
                            .alpha(0f)
                            .translationX(portalTargetX - card.width * 0.5f)
                            .translationY(portalTargetY - card.height * 0.5f)
                            .setDuration(250L)
                            .setInterpolator(AccelerateInterpolator())
                            .start()

                        if (isSchedule) {
                            IngestHelper.persistCandidateAndSyncAsync(appCtx, classified.schedule!!)
                        } else if (classified.knowledge != null) {
                            IngestHelper.persistFocusKnowledgeAndSyncAsync(appCtx, classified.knowledge)
                        }

                        vortexView.visibility = View.VISIBLE
                        val anim = vortexView.playVortex(
                            cardCenter.centerX(),
                            cardCenter.centerY(),
                            portalTargetX,
                            portalTargetY
                        ) {
                            showConfirmationChip(container, appCtx, dp, classified) {
                                dismiss(wm)
                            }
                        }
                        activeAnimators.add(anim)
                    } else {
                        backdropFx.updateTether(false, false, 0f, 0f, 0f, 0f)
                        card.animate()
                            .translationX(startX)
                            .translationY(startY)
                            .rotation(0f)
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(240L)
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
        card.translationX = startX - dp(44)
        runCatching {
            wm.addView(container, windowParams)
            rootOverlay = container
            card.animate().alpha(1f).translationX(startX).setDuration(240L).withEndAction {
                val ping = backdropFx.triggerPing(
                    cx = startX + cardWidth * 0.5f,
                    cy = startY + (card.height.takeIf { it > 0 } ?: dp(140)) * 0.5f
                )
                activeAnimators.add(ping)
            }.start()
            haptics.play(HapticPattern.SOFT_TAP)
            mainHandler.postDelayed(autoDismissRunnable, 9_500L)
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
            "⚡ 已排进日晷 · ${classified.schedule.title}"
        } else {
            val kw = classified.knowledge?.keywords?.take(2)?.joinToString(" / ").orEmpty()
            "⚡ 已捕获进「近期焦点」· $kw"
        }
        val chip = TextView(context).apply {
            text = msg
            setTextColor(Color.parseColor("#0B1622"))
            textSize = 12.5f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setPadding(dp(15), dp(10), dp(15), dp(10))
            elevation = dp(14).toFloat()
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(10).toFloat()
                colors = intArrayOf(Color.parseColor("#22F3E8"), Color.parseColor("#7DF9FF"))
                orientation = GradientDrawable.Orientation.LEFT_RIGHT
                setStroke(dp(2), Color.parseColor("#FDE047"))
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
        chip.scaleX = 0.85f
        chip.scaleY = 0.85f
        chip.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(200L)
            .setInterpolator(OvershootInterpolator(1.2f))
            .withEndAction {
                mainHandler.postDelayed({ onDone() }, 1400L)
            }
            .start()
    }

    private fun dismiss(wm: WindowManager) {
        for (anim in activeAnimators) {
            runCatching { anim.cancel() }
        }
        activeAnimators.clear()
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

private class RadarBackdropFxView(
    context: Context,
    private val accentColor: Int
) : View(context) {
    private var pingProgress = -1f
    private var pingX = 0f
    private var pingY = 0f

    private var dragging = false
    private var inZone = false
    private var fromX = 0f
    private var fromY = 0f
    private var toX = 0f
    private var toY = 0f
    private var beamPhase = 0f

    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val beamPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val tetherPath = Path()
    private val pathMeasure = PathMeasure()
    private val pos = FloatArray(2)

    fun startLoops(): List<Animator> {
        val beamAnim = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1200L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                beamPhase = it.animatedValue as Float
                if (dragging) invalidate()
            }
            start()
        }
        return listOf(beamAnim)
    }

    fun triggerPing(cx: Float, cy: Float): Animator {
        pingX = cx
        pingY = cy
        return ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 950L
            addUpdateListener {
                pingProgress = it.animatedValue as Float
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    pingProgress = -1f
                    invalidate()
                }
            })
            start()
        }
    }

    fun updateTether(
        dragging: Boolean,
        inZone: Boolean,
        fromX: Float,
        fromY: Float,
        toX: Float,
        toY: Float
    ) {
        this.dragging = dragging
        this.inZone = inZone
        this.fromX = fromX
        this.fromY = fromY
        this.toX = toX
        this.toY = toY
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)

        if (pingProgress in 0f..1f) {
            val maxR = width.coerceAtLeast(1) * 0.58f
            for (waveIdx in 0..2) {
                val p = (pingProgress - waveIdx * 0.16f).coerceIn(0f, 1f)
                if (p <= 0f || p >= 1f) continue
                val r = 40f + p * maxR
                val alpha = ((1f - p) * 180).toInt().coerceIn(0, 255)
                ringPaint.color = accentColor
                ringPaint.alpha = alpha
                ringPaint.strokeWidth = 4f * (1f - p) + 1.5f
                canvas.drawCircle(pingX, pingY, r, ringPaint)
            }
        }

        if (dragging) {
            val ctrlX = (fromX + toX) * 0.5f
            val ctrlY = (fromY + toY) * 0.5f - 75f
            tetherPath.reset()
            tetherPath.moveTo(fromX, fromY)
            tetherPath.quadTo(ctrlX, ctrlY, toX, toY)

            val beamColor = if (inZone) Color.parseColor("#FDE047") else Color.parseColor("#22F3E8")
            beamPaint.color = beamColor
            beamPaint.alpha = if (inZone) 110 else 65
            beamPaint.strokeWidth = if (inZone) 20f else 12f
            canvas.drawPath(tetherPath, beamPaint)

            beamPaint.color = if (inZone) Color.WHITE else Color.parseColor("#7DF9FF")
            beamPaint.alpha = 220
            beamPaint.strokeWidth = if (inZone) 5f else 3.2f
            canvas.drawPath(tetherPath, beamPaint)

            pathMeasure.setPath(tetherPath, false)
            val len = pathMeasure.length
            if (len > 1f) {
                for (i in 0 until 7) {
                    val t = ((beamPhase + i / 7f) % 1f)
                    pathMeasure.getPosTan(len * t, pos, null)
                    dotPaint.color = if (i % 2 == 0) Color.WHITE else beamColor
                    dotPaint.alpha = 235
                    val rad = if (inZone) 7.5f else 5.2f
                    canvas.drawCircle(pos[0], pos[1], rad, dotPaint)
                }
            }
        }
    }
}

private class CyberPortalView(context: Context) : View(context) {
    private var rot = 0f
    private var supercharged = false

    private val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val sparkPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }

    fun setSupercharged(active: Boolean) {
        supercharged = active
        invalidate()
    }

    fun startSpin(): Animator {
        return ValueAnimator.ofFloat(0f, 360f).apply {
            duration = 2600L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                rot = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width * 0.54f
        val cy = height * 0.43f
        val rOuter = width * 0.34f
        val primaryColor = if (supercharged) Color.parseColor("#FDE047") else Color.parseColor("#22F3E8")
        val secondaryColor = if (supercharged) Color.parseColor("#FF4D8D") else Color.parseColor("#A78BFA")

        glowPaint.shader = RadialGradient(
            cx,
            cy,
            rOuter * 1.4f,
            intArrayOf(primaryColor, secondaryColor, Color.TRANSPARENT),
            floatArrayOf(0f, 0.45f, 1f),
            Shader.TileMode.CLAMP
        )
        glowPaint.alpha = if (supercharged) 200 else 130
        canvas.drawCircle(cx, cy, rOuter * 1.4f, glowPaint)

        // Outer spinning segmented rings
        val oval1 = RectF(cx - rOuter, cy - rOuter, cx + rOuter, cy + rOuter)
        arcPaint.color = primaryColor
        arcPaint.strokeWidth = if (supercharged) 5f else 3.5f
        for (a in 0 until 3) {
            canvas.drawArc(oval1, rot + a * 120f, 74f, false, arcPaint)
        }

        // Counter-rotating inner rings
        val rInner = rOuter * 0.64f
        val oval2 = RectF(cx - rInner, cy - rInner, cx + rInner, cy + rInner)
        arcPaint.color = secondaryColor
        arcPaint.strokeWidth = 3f
        for (a in 0 until 2) {
            canvas.drawArc(oval2, -rot * 1.4f + a * 180f, 110f, false, arcPaint)
        }

        // Orbiting plasma sparks
        for (s in 0 until 4) {
            val angle = (rot * 2f + s * 90f) * PI.toFloat() / 180f
            val sx = cx + cos(angle) * (rOuter * 0.9f)
            val sy = cy + sin(angle) * (rOuter * 0.9f)
            sparkPaint.color = Color.WHITE
            canvas.drawCircle(sx, sy, 3.2f, sparkPaint)
        }

        // Singularity core
        sparkPaint.color = Color.WHITE
        canvas.drawCircle(cx, cy, rOuter * 0.24f, sparkPaint)
    }
}

private class ScanlineThumbnailView(
    context: Context,
    private val bitmap: Bitmap?,
    private val accentColor: Int
) : View(context) {
    private var scanFrac = 0f
    private val imgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#1E293B") }
    private val scanPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bracketPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = accentColor
        style = Paint.Style.STROKE
        strokeWidth = 3.2f
        strokeCap = Paint.Cap.SQUARE
    }
    private val trailPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clipPath = Path()
    private val dstRect = RectF()

    fun startScan(): Animator {
        return ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1500L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            interpolator = LinearInterpolator()
            addUpdateListener {
                scanFrac = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        dstRect.set(0f, 0f, w, h)
        clipPath.reset()
        clipPath.addRoundRect(dstRect, 14f, 14f, Path.Direction.CW)

        canvas.save()
        canvas.clipPath(clipPath)
        if (bitmap != null) {
            canvas.drawBitmap(bitmap, null, dstRect, imgPaint)
        } else {
            canvas.drawRect(dstRect, bgPaint)
        }

        val y = scanFrac * h
        trailPaint.shader = LinearGradient(
            0f,
            (y - 26f).coerceAtLeast(0f),
            0f,
            y,
            Color.TRANSPARENT,
            Color.argb(120, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor)),
            Shader.TileMode.CLAMP
        )
        canvas.drawRect(0f, (y - 26f).coerceAtLeast(0f), w, y, trailPaint)

        scanPaint.color = accentColor
        scanPaint.strokeWidth = 3.5f
        canvas.drawLine(0f, y, w, y, scanPaint)
        canvas.restore()

        // Cyber targeting corner brackets [ ]
        val b = 12f
        val p = 2f
        canvas.drawLine(p, p + b, p, p, bracketPaint)
        canvas.drawLine(p, p, p + b, p, bracketPaint)
        canvas.drawLine(w - p - b, p, w - p, p, bracketPaint)
        canvas.drawLine(w - p, p, w - p, p + b, bracketPaint)
        canvas.drawLine(p, h - p - b, p, h - p, bracketPaint)
        canvas.drawLine(p, h - p, p + b, h - p, bracketPaint)
        canvas.drawLine(w - p - b, h - p, w - p, h - p, bracketPaint)
        canvas.drawLine(w - p, h - p, w - p, h - p - b, bracketPaint)
    }
}

private class PixelVortexCanvasView(context: Context) : View(context) {
    private data class PixelParticle(
        val angle0: Float,
        val radius0: Float,
        val size: Float,
        val color: Int,
        val isStreak: Boolean
    )

    private val palette = intArrayOf(
        Color.parseColor("#22F3E8"),
        Color.parseColor("#FF7E5F"),
        Color.parseColor("#FDE047"),
        Color.parseColor("#A78BFA"),
        Color.parseColor("#FF4D8D"),
        Color.WHITE
    )
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val streakPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val shockPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val particles = mutableListOf<PixelParticle>()
    private var originX = 0f
    private var originY = 0f
    private var targetX = 0f
    private var targetY = 0f
    private var progress = 0f

    fun playVortex(fromX: Float, fromY: Float, toX: Float, toY: Float, onFinish: () -> Unit): Animator {
        originX = fromX
        originY = fromY
        targetX = toX
        targetY = toY
        particles.clear()
        val rng = Random(System.currentTimeMillis())
        repeat(90) { idx ->
            particles.add(
                PixelParticle(
                    angle0 = (idx * 0.24f) + rng.nextFloat() * 1.4f,
                    radius0 = 20f + rng.nextFloat() * 165f,
                    size = 7f + rng.nextFloat() * 13f,
                    color = palette[idx % palette.size],
                    isStreak = idx % 3 == 0
                )
            )
        }
        return ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 680L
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
        val swirlProgress = (progress / 0.82f).coerceIn(0f, 1f)
        val cx = originX + (targetX - originX) * swirlProgress
        val cy = originY + (targetY - originY) * swirlProgress
        val decay = (1f - swirlProgress).coerceIn(0f, 1f)

        for (p in particles) {
            val angle = p.angle0 + swirlProgress * 9.6f
            val r = p.radius0 * decay
            val px = cx + cos(angle) * r
            val py = cy + sin(angle) * r
            val s = p.size * (0.3f + 0.7f * decay)

            if (p.isStreak) {
                val tailAngle = angle - 0.32f
                val tx = cx + cos(tailAngle) * (r + 22f * decay)
                val ty = cy + sin(tailAngle) * (r + 22f * decay)
                streakPaint.color = p.color
                streakPaint.alpha = (235 * decay).toInt().coerceIn(0, 255)
                streakPaint.strokeWidth = s * 0.36f
                canvas.drawLine(tx, ty, px, py, streakPaint)
            } else {
                paint.color = p.color
                paint.alpha = (255 * decay).toInt().coerceIn(0, 255)
                canvas.drawRect(px - s / 2f, py - s / 2f, px + s / 2f, py + s / 2f, paint)
            }
        }

        // Implosion flash + shockwave burst once sucked into singularity
        if (progress > 0.65f) {
            val burst = ((progress - 0.65f) / 0.35f).coerceIn(0f, 1f)
            val shockR = 14f + burst * 155f
            shockPaint.color = Color.parseColor("#22F3E8")
            shockPaint.alpha = ((1f - burst) * 240).toInt().coerceIn(0, 255)
            shockPaint.strokeWidth = 7f * (1f - burst) + 1.5f
            canvas.drawCircle(targetX, targetY, shockR, shockPaint)

            shockPaint.color = Color.parseColor("#FDE047")
            shockPaint.alpha = ((1f - burst) * 200).toInt().coerceIn(0, 255)
            shockPaint.strokeWidth = 4f * (1f - burst)
            canvas.drawCircle(targetX, targetY, shockR * 0.68f, shockPaint)

            // Radial celebratory sparks
            for (i in 0 until 12) {
                val a = (i * 30f) * PI.toFloat() / 180f
                val sr = 18f + burst * 120f
                paint.color = palette[i % palette.size]
                paint.alpha = ((1f - burst) * 255).toInt().coerceIn(0, 255)
                canvas.drawCircle(targetX + cos(a) * sr, targetY + sin(a) * sr, 5.5f * (1f - burst * 0.5f), paint)
            }
        }
    }
}
