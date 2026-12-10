package com.personalassistant.konbini.ui.components

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Matrix
import android.graphics.Paint as AndroidPaint
import android.graphics.RectF
import android.graphics.Shader
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ThermalReceipt
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.tactile.TopSeamPaperTearEngine
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.random.Random

/**
 * Thermal receipt card powered by real-time top-perforation 3D fracture & cylindrical peel:
 * - Never splits across the receipt body; tears exclusively along the top serrated cutter line (y = 0)
 * - Deforms dynamically by finger grab position & pull angle (curl, conical droop, satin highlight, under-curl shadow)
 * - Renders procedural paper grain, ink bleed-through backside, cutter-teeth paper stub, pulp rim, and tip micro-fibers
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ThermalReceiptCard(
    receipt: ThermalReceipt,
    animatePrint: Boolean,
    tearable: Boolean,
    canScrollList: Boolean = false,
    onTearArchive: (() -> Unit)? = null,
    onTagClick: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    val scope = rememberCoroutineScope()
    val captureLayer = rememberGraphicsLayer()

    val totalSteps = receipt.lines.size + 2
    var revealedSteps by remember(receipt.receiptId, animatePrint) {
        mutableIntStateOf(if (animatePrint) 0 else totalSteps)
    }

    var cardSize by remember { mutableStateOf(IntSize(900, 900)) }
    var frontBitmap by remember(receipt.receiptId) { mutableStateOf<Bitmap?>(null) }
    var backBitmap by remember(receipt.receiptId) { mutableStateOf<Bitmap?>(null) }
    var renderTick by remember(receipt.receiptId) { mutableIntStateOf(0) }
    var animateLoopActive by remember(receipt.receiptId) { mutableStateOf(false) }
    var archiveTriggered by remember(receipt.receiptId) { mutableStateOf(false) }

    val grainTile = remember { createThermalPaperGrainTile() }
    val engine = remember(receipt.receiptId) {
        TopSeamPaperTearEngine(widthPx = 900f, heightPx = 900f)
    }

    val cardW = cardSize.width.toFloat().coerceAtLeast(240f)
    val cardH = cardSize.height.toFloat().coerceAtLeast(240f)

    suspend fun refreshSnapshots() {
        if (cardSize.width <= 0 || cardSize.height <= 0) return
        runCatching {
            val img = captureLayer.toImageBitmap()
            val androidBmp = img.asAndroidBitmap()
            val rawFront = if (androidBmp.config == Bitmap.Config.HARDWARE) {
                androidBmp.copy(Bitmap.Config.ARGB_8888, false)
            } else {
                androidBmp
            }
            val grainShader = BitmapShader(grainTile, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)

            val front = Bitmap.createBitmap(rawFront.width, rawFront.height, Bitmap.Config.ARGB_8888)
            val fc = AndroidCanvas(front)
            fc.drawBitmap(rawFront, 0f, 0f, null)
            val frontGrainPaint = AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG).apply {
                shader = grainShader
                alpha = 16
            }
            fc.drawRect(0f, 0f, front.width.toFloat(), front.height.toFloat(), frontGrainPaint)
            // Subtle cardstock thickness bevel on front perimeter
            val fw = front.width.toFloat()
            val fh = front.height.toFloat()
            val edgeHi = AndroidPaint().apply { color = 0x55FFFDF5.toInt() }
            val edgeLo = AndroidPaint().apply { color = 0xAA9E9176.toInt() }
            fc.drawRect(0f, 0f, 2f, fh, edgeHi)
            fc.drawRect(fw - 2.5f, 0f, fw, fh, edgeLo)
            fc.drawRect(0f, fh - 2.5f, fw, fh, edgeLo)

            val back = Bitmap.createBitmap(rawFront.width, rawFront.height, Bitmap.Config.ARGB_8888)
            val bc = AndroidCanvas(back)
            // Denser matte thermal paper cardstock backside + fibrous grain + soft 7% bleed-through
            bc.drawColor(0xFFE4D9C2.toInt())
            val backGrainPaint = AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG).apply {
                shader = grainShader
                alpha = 28
            }
            bc.drawRect(0f, 0f, back.width.toFloat(), back.height.toFloat(), backGrainPaint)
            val bleedPaint = AndroidPaint(AndroidPaint.FILTER_BITMAP_FLAG).apply { alpha = 18 }
            bc.drawBitmap(rawFront, 0f, 0f, bleedPaint)
            val backBorderPaint = AndroidPaint().apply {
                color = 0xFFCFC2A7.toInt()
                style = AndroidPaint.Style.STROKE
                strokeWidth = 3f
            }
            bc.drawRect(1.5f, 1.5f, fw - 1.5f, fh - 1.5f, backBorderPaint)

            frontBitmap = front
            backBitmap = back
        }
    }

    LaunchedEffect(cardSize) {
        if (cardSize.width > 10 && cardSize.height > 10) {
            engine.resize(cardSize.width.toFloat(), cardSize.height.toFloat())
            renderTick++
        }
    }

    LaunchedEffect(receipt.receiptId, animatePrint) {
        archiveTriggered = false
        engine.resetToFreshPaper()
        if (!animatePrint) {
            revealedSteps = totalSteps
            delay(40L)
            refreshSnapshots()
            return@LaunchedEffect
        }
        revealedSteps = 1
        feedback.printerStep()
        for (step in 2..totalSteps) {
            delay(105L)
            revealedSteps = step
            feedback.printerStep()
        }
        delay(60L)
        feedback.haptic(KonbiniHaptic.PRINT_COMPLETE)
        delay(40L)
        refreshSnapshots()
    }

    LaunchedEffect(cardSize, revealedSteps) {
        if (revealedSteps >= totalSteps && cardSize.width > 0 && cardSize.height > 0) {
            delay(32L)
            refreshSnapshots()
        }
    }

    // Real monotonic dt loop for smooth cursor convergence, pendulum settle, fiber dust & flutter
    LaunchedEffect(animateLoopActive) {
        if (!animateLoopActive) return@LaunchedEffect
        var prevNanos = withFrameNanos { it }
        while (animateLoopActive) {
            val nowNanos = withFrameNanos { it }
            val dt = ((nowNanos - prevNanos) / 1_000_000_000f).coerceIn(0.004f, 0.05f)
            prevNanos = nowNanos
            if (engine.isTearing) {
                engine.stepWhileTearing(dt)
            } else {
                engine.stepAnimation(dt)
            }
            renderTick++
            if (engine.isFinished && !archiveTriggered) {
                archiveTriggered = true
                animateLoopActive = false
                onTearArchive?.invoke()
                break
            }
            if (!engine.isTearing && !engine.isDetachedFalling && renderTick > 3) {
                val frame = engine.buildRenderFrame()
                if (!frame.needsAnimation) {
                    animateLoopActive = false
                    break
                }
            }
        }
    }

    // Recompute current frame cleanly on every renderTick
    val currentFrame: TopSeamPaperTearEngine.TopTearRenderFrame? = remember(renderTick, frontBitmap, tearable) {
        if (!tearable || frontBitmap == null) {
            null
        } else {
            val f = engine.buildRenderFrame()
            if (f.hasActiveRender) f else null
        }
    }

    val isUsingMeshCanvas = currentFrame != null && frontBitmap != null && backBitmap != null

    val frontPaint = remember(frontBitmap, cardSize) {
        AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG or AndroidPaint.FILTER_BITMAP_FLAG).apply {
            frontBitmap?.let { bmp ->
                shader = BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                    val m = Matrix()
                    if (bmp.width > 0 && bmp.height > 0) {
                        m.setScale(cardW / bmp.width.toFloat(), cardH / bmp.height.toFloat())
                        setLocalMatrix(m)
                    }
                }
            }
        }
    }
    val backPaint = remember(backBitmap, cardSize) {
        AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG or AndroidPaint.FILTER_BITMAP_FLAG).apply {
            backBitmap?.let { bmp ->
                shader = BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                    val m = Matrix()
                    if (bmp.width > 0 && bmp.height > 0) {
                        m.setScale(cardW / bmp.width.toFloat(), cardH / bmp.height.toFloat())
                        setLocalMatrix(m)
                    }
                }
            }
        }
    }
    val pulpPaint = remember { AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG) }
    val shadowPaint = remember {
        AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG).apply {
            color = 0xFF040711.toInt()
        }
    }

    val timeStamp = remember(receipt.createdAt) {
        SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date(receipt.createdAt))
    }
    val serialStr = remember(receipt.serialNo) {
        "NO.${receipt.serialNo.toString().padStart(4, '0')}"
    }
    val barcodeBars = remember(receipt.barcodeCode) {
        ReceiptFormatter.encodeBarcodeModules(receipt.barcodeCode)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .graphicsLayer { clip = false }
            .zIndex(if (isUsingMeshCanvas) 12f else 0f)
            .onSizeChanged { if (it.width > 0 && it.height > 0) cardSize = it }
            .then(
                if (tearable && onTearArchive != null && !archiveTriggered) {
                    Modifier.pointerInput(receipt.receiptId, cardSize, canScrollList) {
                        val slop = viewConfiguration.touchSlop
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            val startPos = down.position
                            var lastRawPos = startPos
                            var engaged = false
                            var lastNanos = System.nanoTime()

                            while (true) {
                                val event = awaitPointerEvent()
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) {
                                    if (engaged) {
                                        val didRetain = engine.releaseTear()
                                        if (engine.isDetachedFalling) {
                                            feedback.tearSnap()
                                        } else if (didRetain) {
                                            feedback.paperFlex(0.8f)
                                            feedback.haptic(KonbiniHaptic.KEY_CLICK)
                                        } else {
                                            feedback.paperFlex(0.4f)
                                        }
                                        animateLoopActive = true
                                        renderTick++
                                    }
                                    break
                                }

                                val delta = change.positionChange()
                                if (delta == Offset.Zero) continue
                                val cur = change.position

                                if (!engaged) {
                                    val dx = cur.x - startPos.x
                                    val dy = cur.y - startPos.y
                                    val dist = hypot(dx, dy)
                                    if (dist > slop) {
                                        val shouldEngage = if (!canScrollList) {
                                            true
                                        } else {
                                            val nearTopOrEdges = startPos.y < cardH * 0.35f ||
                                                startPos.x < cardW * 0.28f ||
                                                startPos.x > cardW * 0.72f ||
                                                startPos.y > cardH * 0.78f ||
                                                engine.isPartiallyTorn
                                            val crossDrag = abs(dx) >= abs(dy) * 0.55f
                                            nearTopOrEdges || crossDrag
                                        }
                                        if (shouldEngage) {
                                            engaged = true
                                            lastRawPos = startPos
                                            if (frontBitmap == null) {
                                                scope.launch { refreshSnapshots() }
                                            }
                                            engine.beginTear(startPos.x, startPos.y)
                                            feedback.paperFlex(0.45f)
                                            lastNanos = System.nanoTime()
                                            animateLoopActive = true
                                        } else {
                                            // Pure vertical middle drag inside scrollable list -> yield to LazyColumn
                                            break
                                        }
                                    }
                                }

                                if (engaged) {
                                    change.consume()
                                    if (hypot(cur.x - lastRawPos.x, cur.y - lastRawPos.y) < 1.5f) {
                                        continue
                                    }
                                    lastRawPos = cur
                                    val nowNanos = System.nanoTime()
                                    val dt = ((nowNanos - lastNanos) / 1_000_000_000f).coerceIn(0.004f, 0.05f)
                                    lastNanos = nowNanos

                                    val stepFb = engine.updateTear(cur.x, cur.y, dt)
                                    renderTick++

                                    if (stepFb.detachedNow) {
                                        feedback.tearSnap()
                                        animateLoopActive = true
                                        break
                                    }
                                    if (stepFb.toothTicks > 0) {
                                        feedback.tearFiber()
                                    }
                                    if (stepFb.snapIntensity > 0.04f) {
                                        feedback.tearFiberAudio(stepFb.snapIntensity)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Modifier
                }
            )
    ) {
        // 1. Live Compose receipt captured to frontBitmap (hidden seamlessly when 3D curved mesh is drawn)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .drawWithContent {
                    captureLayer.record {
                        this@drawWithContent.drawContent()
                    }
                    if (!isUsingMeshCanvas) {
                        drawLayer(captureLayer)
                    }
                }
        ) {
            if (tearable) {
                TopPerforationSeam()
            } else {
                SerratedPaperEdge(isTop = true)
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(KonbiniColors.PaperCream, RectangleShape)
                    .border(width = 1.dp, color = KonbiniColors.PaperEdge, shape = RectangleShape)
                    .padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                if (revealedSteps >= 1) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "★ 深夜便利店 · 24H ★",
                            color = KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 13.sp
                        )
                        Text(
                            text = serialStr,
                            color = KonbiniColors.StampCoral,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                    }

                    Spacer(Modifier.height(3.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = timeStamp,
                            color = KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.5.sp
                        )
                        Text(
                            text = receipt.weatherStamp,
                            color = KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.5.sp
                        )
                    }

                    Spacer(Modifier.height(6.dp))
                    ReceiptDashedRule()
                    Spacer(Modifier.height(6.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Top
                    ) {
                        Text(
                            text = "[${receipt.category.label}] ${receipt.inputText}",
                            color = KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = when {
                                receipt.syncedToPc -> "PC同步"
                                receipt.pendingSync -> "待同步"
                                else -> "本机"
                            },
                            color = if (receipt.syncedToPc) Color(0xFF1F7A4C) else KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 10.sp
                        )
                    }

                    Spacer(Modifier.height(7.dp))
                    ReceiptDashedRule()
                    Spacer(Modifier.height(7.dp))
                }

                val visibleLineCount = (revealedSteps - 1).coerceIn(0, receipt.lines.size)
                for (i in 0 until visibleLineCount) {
                    val item = receipt.lines[i]
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 3.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        Text(
                            text = item.index.toString().padStart(2, '0'),
                            color = KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp,
                            modifier = Modifier.width(24.dp)
                        )
                        Text(
                            text = item.text,
                            color = KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.5.sp,
                            lineHeight = 18.sp,
                            modifier = Modifier.weight(1f)
                        )
                        if (item.badge.isNotBlank()) {
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = item.badge,
                                color = if (item.badge == "日程") KonbiniColors.StampCoral else KonbiniColors.InkSub,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.sp,
                                modifier = Modifier
                                    .border(1.dp, KonbiniColors.PaperRule, RectangleShape)
                                    .padding(horizontal = 4.dp, vertical = 1.dp)
                            )
                        }
                    }
                }

                if (revealedSteps < totalSteps) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "▪ 正在热敏出纸...",
                        color = KonbiniColors.StampCoral,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp
                    )
                }

                if (revealedSteps >= totalSteps) {
                    Spacer(Modifier.height(8.dp))
                    ReceiptDashedRule()
                    Spacer(Modifier.height(8.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "来源: ${receipt.sourceLabel}",
                            color = KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        if (receipt.relatedEventId != null) {
                            Text(
                                text = "【已写入日程】",
                                color = KonbiniColors.StampCoral,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 10.5.sp
                            )
                        }
                    }

                    Spacer(Modifier.height(8.dp))

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        receipt.tags.forEach { tag ->
                            Text(
                                text = "#$tag",
                                color = KonbiniColors.InkCharcoal,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.5.sp,
                                modifier = Modifier
                                    .background(KonbiniColors.PaperEdge, RectangleShape)
                                    .border(1.dp, KonbiniColors.PaperRule, RectangleShape)
                                    .clickable(enabled = !isUsingMeshCanvas) {
                                        feedback.keyClick()
                                        onTagClick(tag)
                                    }
                                    .padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }

                    Spacer(Modifier.height(10.dp))

                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !isUsingMeshCanvas) {
                                feedback.keyClick()
                                onTagClick(receipt.tags.firstOrNull() ?: receipt.barcodeCode)
                            },
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        PixelBarcodeCanvas(
                            modules = barcodeBars,
                            modifier = Modifier
                                .fillMaxWidth(0.84f)
                                .height(34.dp)
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = receipt.barcodeCode,
                            color = KonbiniColors.InkSub,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp,
                            letterSpacing = 1.6.sp
                        )
                    }

                    if (tearable && onTearArchive != null) {
                        Spacer(Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "◀ 按住小票沿顶部齿孔撕下 ▶",
                                color = KonbiniColors.InkSub,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 10.sp
                            )
                            Text(
                                text = "✂ 撕下",
                                color = KonbiniColors.StampCoral,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 11.sp,
                                modifier = Modifier
                                    .border(1.dp, KonbiniColors.StampCoral, RectangleShape)
                                    .clickable(enabled = !archiveTriggered) {
                                        scope.launch {
                                            if (frontBitmap == null) refreshSnapshots()
                                            engine.resetToFreshPaper()
                                            engine.beginTear(8f, cardH * 0.08f)
                                            feedback.paperFlex(0.6f)
                                            animateLoopActive = true
                                            val steps = 18
                                            for (s in 1..steps) {
                                                val t = s.toFloat() / steps
                                                val fb = engine.updateTear(
                                                    localX = cardW * (0.04f + 1.24f * t),
                                                    localY = cardH * (0.08f + 0.16f * t),
                                                    dtSec = 0.016f
                                                )
                                                renderTick++
                                                if (fb.snapIntensity > 0.05f) {
                                                    feedback.tearFiberAudio(fb.snapIntensity)
                                                }
                                                if (fb.toothTicks > 0 || s % 4 == 0) feedback.tearFiber()
                                                if (fb.detachedNow) {
                                                    feedback.tearSnap()
                                                    break
                                                }
                                                delay(16L)
                                            }
                                            if (!engine.isDetachedFalling && !engine.isFinished && !archiveTriggered) {
                                                engine.releaseTear()
                                                if (engine.isDetachedFalling) {
                                                    feedback.tearSnap()
                                                } else {
                                                    archiveTriggered = true
                                                    onTearArchive()
                                                }
                                            }
                                        }
                                    }
                                    .padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }

            SerratedPaperEdge(isTop = false)
        }

        // 2. Real-time 5-Pass Top-Perforation 3D Curved Paper Renderer
        if (isUsingMeshCanvas) {
            val frame = checkNotNull(currentFrame)
            Canvas(
                modifier = Modifier
                    .matchParentSize()
                    .graphicsLayer { clip = false }
            ) {
                val tris = frame.paperTris
                val fadeInt = (frame.globalFade * 255f).toInt().coerceIn(0, 255)

                drawIntoCanvas { canvas ->
                    val nc = canvas.nativeCanvas

                    // Pass A: 2-tier uniform-opacity projected drop shadow via saveLayerAlpha (penumbra + core)
                    if (frame.shadowAlpha > 0.01f && tris.isNotEmpty()) {
                        val layerBounds = RectF(-size.width, -size.height, size.width * 2f, size.height * 2f)

                        // Tier 1: Wide soft ambient penumbra
                        val penAlpha = (frame.shadowAlpha * 0.44f * 255f).toInt().coerceIn(0, 255)
                        if (penAlpha > 2) {
                            val penSave = nc.saveLayerAlpha(layerBounds, penAlpha)
                            val sp = FloatArray(tris.size * 6)
                            var pi = 0
                            for (t in tris) {
                                sp[pi++] = t.sx0 + 3f; sp[pi++] = t.sy0 + 7f
                                sp[pi++] = t.sx1 + 3f; sp[pi++] = t.sy1 + 7f
                                sp[pi++] = t.sx2 + 3f; sp[pi++] = t.sy2 + 7f
                            }
                            nc.drawVertices(
                                AndroidCanvas.VertexMode.TRIANGLES,
                                sp.size,
                                sp, 0,
                                null, 0,
                                null, 0,
                                null, 0, 0,
                                shadowPaint
                            )
                            nc.restoreToCount(penSave)
                        }

                        // Tier 2: Crisp tighter contact core shadow
                        val coreAlpha = (frame.shadowAlpha * 0.76f * 255f).toInt().coerceIn(0, 255)
                        if (coreAlpha > 2) {
                            val coreSave = nc.saveLayerAlpha(layerBounds, coreAlpha)
                            val sv = FloatArray(tris.size * 6)
                            var vi = 0
                            for (t in tris) {
                                sv[vi++] = t.sx0; sv[vi++] = t.sy0
                                sv[vi++] = t.sx1; sv[vi++] = t.sy1
                                sv[vi++] = t.sx2; sv[vi++] = t.sy2
                            }
                            nc.drawVertices(
                                AndroidCanvas.VertexMode.TRIANGLES,
                                sv.size,
                                sv, 0,
                                null, 0,
                                null, 0,
                                null, 0, 0,
                                shadowPaint
                            )
                            nc.restoreToCount(coreSave)
                        }
                    }

                    // Pass B: Persistent jagged torn paper stub gripped inside the top printer cutter teeth
                    val stubs = frame.stubTris
                    if (stubs.isNotEmpty()) {
                        pulpPaint.alpha = 255
                        val stv = FloatArray(stubs.size * 6)
                        val stc = IntArray(stubs.size * 3)
                        var vp = 0
                        var cp = 0
                        for (st in stubs) {
                            stv[vp++] = st.x0; stv[vp++] = st.y0
                            stv[vp++] = st.x1; stv[vp++] = st.y1
                            stv[vp++] = st.x2; stv[vp++] = st.y2
                            stc[cp++] = st.c0; stc[cp++] = st.c1; stc[cp++] = st.c2
                        }
                        nc.drawVertices(
                            AndroidCanvas.VertexMode.TRIANGLES,
                            stv.size,
                            stv, 0,
                            null, 0,
                            stc, 0,
                            null, 0, 0,
                            pulpPaint
                        )
                    }

                    // Pass C1: Clean sorted front-facing thermal paper triangles (single batch, zero crest Z-fighting)
                    frontPaint.alpha = fadeInt
                    if (frame.frontTris.isNotEmpty()) {
                        val fList = frame.frontTris
                        val vArr = FloatArray(fList.size * 6)
                        val tArr = FloatArray(fList.size * 6)
                        val cArr = IntArray(fList.size * 3)
                        var vp = 0
                        var cp = 0
                        for (t in fList) {
                            vArr[vp] = t.x0; tArr[vp++] = t.u0
                            vArr[vp] = t.y0; tArr[vp++] = t.v0
                            vArr[vp] = t.x1; tArr[vp++] = t.u1
                            vArr[vp] = t.y1; tArr[vp++] = t.v1
                            vArr[vp] = t.x2; tArr[vp++] = t.u2
                            vArr[vp] = t.y2; tArr[vp++] = t.v2
                            cArr[cp++] = t.c0; cArr[cp++] = t.c1; cArr[cp++] = t.c2
                        }
                        nc.drawVertices(
                            AndroidCanvas.VertexMode.TRIANGLES,
                            vArr.size,
                            vArr, 0,
                            tArr, 0,
                            cArr, 0,
                            null, 0, 0,
                            frontPaint
                        )
                    }

                    // Pass C2: Solid 3D extruded paper thickness walls + exposed white cellulose pulp rim
                    val edgeAndPulpCount = frame.edgeWallTris.size + frame.pulpTris.size
                    if (edgeAndPulpCount > 0) {
                        pulpPaint.alpha = fadeInt
                        val pv = FloatArray(edgeAndPulpCount * 6)
                        val pc = IntArray(edgeAndPulpCount * 3)
                        var vp = 0
                        var cp = 0
                        for (ew in frame.edgeWallTris) {
                            pv[vp++] = ew.x0; pv[vp++] = ew.y0
                            pv[vp++] = ew.x1; pv[vp++] = ew.y1
                            pv[vp++] = ew.x2; pv[vp++] = ew.y2
                            pc[cp++] = ew.c0; pc[cp++] = ew.c1; pc[cp++] = ew.c2
                        }
                        for (pt in frame.pulpTris) {
                            pv[vp++] = pt.x0; pv[vp++] = pt.y0
                            pv[vp++] = pt.x1; pv[vp++] = pt.y1
                            pv[vp++] = pt.x2; pv[vp++] = pt.y2
                            pc[cp++] = pt.c0; pc[cp++] = pt.c1; pc[cp++] = pt.c2
                        }
                        nc.drawVertices(
                            AndroidCanvas.VertexMode.TRIANGLES,
                            pv.size,
                            pv, 0,
                            null, 0,
                            pc, 0,
                            null, 0, 0,
                            pulpPaint
                        )
                    }

                    // Pass C3: Clean sorted back-facing matte curled paper triangles (drawn cleanly over front sheet)
                    backPaint.alpha = fadeInt
                    if (frame.backTris.isNotEmpty()) {
                        val bList = frame.backTris
                        val vArr = FloatArray(bList.size * 6)
                        val tArr = FloatArray(bList.size * 6)
                        val cArr = IntArray(bList.size * 3)
                        var vp = 0
                        var cp = 0
                        for (t in bList) {
                            vArr[vp] = t.x0; tArr[vp++] = t.u0
                            vArr[vp] = t.y0; tArr[vp++] = t.v0
                            vArr[vp] = t.x1; tArr[vp++] = t.u1
                            vArr[vp] = t.y1; tArr[vp++] = t.v1
                            vArr[vp] = t.x2; tArr[vp++] = t.u2
                            vArr[vp] = t.y2; tArr[vp++] = t.v2
                            cArr[cp++] = t.c0; cArr[cp++] = t.c1; cArr[cp++] = t.c2
                        }
                        nc.drawVertices(
                            AndroidCanvas.VertexMode.TRIANGLES,
                            vArr.size,
                            vArr, 0,
                            tArr, 0,
                            cArr, 0,
                            null, 0, 0,
                            backPaint
                        )
                    }
                }

                // Taut micro-fibers spanning cutter tooth and separating edge at active tear tip
                for (strand in frame.fiberStrands) {
                    val alpha = (strand.alpha * frame.globalFade).coerceIn(0f, 1f)
                    if (alpha > 0.04f) {
                        drawLine(
                            color = Color(0xFFFFFCF2).copy(alpha = alpha),
                            start = Offset(strand.x0, strand.y0),
                            end = Offset(strand.x1, strand.y1),
                            strokeWidth = 1.8f
                        )
                    }
                }

                // Pass E: Sunlit paper fiber dust particles bursting from the top cutter teeth
                for (dust in frame.dustParticles) {
                    val alpha = (dust.life * frame.globalFade * 0.88f).coerceIn(0f, 1f)
                    if (alpha <= 0.02f) continue
                    val pScale = (cardW * 2.65f) / (cardW * 2.65f - dust.z).coerceAtLeast(cardW * 0.9f)
                    val dx = cardW * 0.5f + (dust.x - cardW * 0.5f) * pScale
                    val dy = cardH * 0.42f + (dust.y - cardH * 0.42f) * pScale
                    drawRect(
                        color = Color(0xFFFFFDF7).copy(alpha = alpha),
                        topLeft = Offset(dx, dy),
                        size = Size(4.2f, 4.2f)
                    )
                }
            }

            // Floating compact progress badge near bottom so top cutter seam stays 100% unobstructed
            if (engine.isTearing && currentFrame.ripProgress > 0.03f) {
                val pct = (currentFrame.ripProgress * 100).toInt().coerceIn(1, 99)
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 8.dp)
                        .background(KonbiniColors.LcdBg.copy(alpha = 0.90f), RectangleShape)
                        .border(1.5.dp, KonbiniColors.ShelfWarmGlow, RectangleShape)
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = "✂ 沿齿孔撕开 $pct%",
                        color = KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 10.5.sp
                    )
                }
            }
        }
    }
}

private fun createThermalPaperGrainTile(): Bitmap {
    val size = 128
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val c = AndroidCanvas(bmp)
    val p = AndroidPaint()
    val rng = Random(918273L)
    // Subtle horizontal thermal roller micro-lines
    for (y in 0 until size step 4) {
        p.color = if (y % 8 == 0) 0x30C9BDA2.toInt() else 0x20FFFFFF
        c.drawRect(0f, y.toFloat(), size.toFloat(), y + 1f, p)
    }
    // Delicate cellulose fiber flecks
    for (i in 0 until 260) {
        val x = rng.nextInt(size).toFloat()
        val y = rng.nextInt(size).toFloat()
        val len = 1.5f + rng.nextFloat() * 3.5f
        p.color = if (rng.nextBoolean()) 0x55FFFFFF else 0x45B2A58A
        c.drawRect(x, y, x + len, y + 1f, p)
    }
    return bmp
}

@Composable
private fun TopPerforationSeam() {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(8.dp)
    ) {
        drawRect(
            color = KonbiniColors.PaperCream,
            topLeft = Offset.Zero,
            size = size
        )
        // Subtle top seam contact shadow right under cutter bar
        drawRect(
            color = Color(0x18000000),
            topLeft = Offset.Zero,
            size = Size(size.width, 2f)
        )
        // Subtle dotted cutter perforation ticks along top edge
        val step = 12f
        var x = 4f
        while (x < size.width - 4f) {
            drawRect(
                color = KonbiniColors.PaperRule.copy(alpha = 0.72f),
                topLeft = Offset(x, 2f),
                size = Size(6f, 2f)
            )
            x += step
        }
    }
}

@Composable
private fun ReceiptDashedRule() {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(2.dp)
    ) {
        val dash = 8f
        val gap = 6f
        var x = 0f
        while (x < size.width) {
            drawRect(
                color = KonbiniColors.PaperRule,
                topLeft = Offset(x, 0f),
                size = Size(dash.coerceAtMost(size.width - x), size.height)
            )
            x += dash + gap
        }
    }
}

@Composable
private fun SerratedPaperEdge(isTop: Boolean) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(8.dp)
    ) {
        val toothW = 14f
        val count = (size.width / toothW).toInt().coerceAtLeast(8)
        val actualW = size.width / count
        val path = Path()
        if (isTop) {
            path.moveTo(0f, size.height)
            for (i in 0 until count) {
                val x0 = i * actualW
                path.lineTo(x0 + actualW / 2f, 0f)
                path.lineTo(x0 + actualW, size.height)
            }
            path.close()
        } else {
            path.moveTo(0f, 0f)
            for (i in 0 until count) {
                val x0 = i * actualW
                path.lineTo(x0 + actualW / 2f, size.height)
                path.lineTo(x0 + actualW, 0f)
            }
            path.close()
        }
        drawPath(path, color = KonbiniColors.PaperCream)
    }
}

@Composable
fun PixelBarcodeCanvas(
    modules: List<Int>,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier) {
        val totalUnits = modules.sum().coerceAtLeast(1)
        val unitW = size.width / totalUnits
        var x = 0f
        modules.forEachIndexed { idx, units ->
            val barW = units * unitW
            if (idx % 2 == 0) {
                drawRect(
                    color = KonbiniColors.InkCharcoal,
                    topLeft = Offset(x, 0f),
                    size = Size(barW.coerceAtLeast(1.5f), size.height)
                )
            }
            x += barW
        }
    }
}
