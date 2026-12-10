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
import com.personalassistant.konbini.tactile.PaperTearEngine
import com.personalassistant.konbini.tactile.TearPerforationTracker
import com.personalassistant.konbini.tactile.TearRenderFrame
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Thermal receipt card powered by real-time 3D polygon fracture & inextensible cylindrical peel:
 * - Supports tearing from any edge/angle with dynamic diagonal curvature & backside paper reveal
 * - Exposes 3D white cellulose pulp fiber rim + floating dust particles along the crack tip
 * - Retains real partial V-slit if released mid-tear; aerodynamic Karman-vortex flutter upon split
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ThermalReceiptCard(
    receipt: ThermalReceipt,
    animatePrint: Boolean,
    tearable: Boolean,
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

    val engine = remember(receipt.receiptId) {
        PaperTearEngine(widthPx = 900f, heightPx = 900f)
    }
    val perfTracker = remember(receipt.receiptId) {
        TearPerforationTracker(stepPx = 0.09f, snapThresholdPx = 0.94f)
    }

    val cardW = cardSize.width.toFloat().coerceAtLeast(240f)
    val cardH = cardSize.height.toFloat().coerceAtLeast(240f)

    suspend fun refreshSnapshots() {
        if (cardSize.width <= 0 || cardSize.height <= 0) return
        runCatching {
            val img = captureLayer.toImageBitmap()
            val androidBmp = img.asAndroidBitmap()
            val safeFront = if (androidBmp.config == Bitmap.Config.HARDWARE) {
                androidBmp.copy(Bitmap.Config.ARGB_8888, false)
            } else {
                androidBmp
            }
            val back = Bitmap.createBitmap(safeFront.width, safeFront.height, Bitmap.Config.ARGB_8888)
            val c = AndroidCanvas(back)
            // Warm matte thermal paper backside + 9% subtle front-ink bleed-through
            c.drawColor(0xFFEFE8D7.toInt())
            val bleedPaint = AndroidPaint(AndroidPaint.FILTER_BITMAP_FLAG).apply { alpha = 24 }
            c.drawBitmap(safeFront, 0f, 0f, bleedPaint)
            frontBitmap = safeFront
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

    // Real monotonic dt loop for spring recoil, fiber dust, and aerodynamic flutter fall
    LaunchedEffect(animateLoopActive) {
        if (!animateLoopActive) return@LaunchedEffect
        var prevNanos = withFrameNanos { it }
        while (animateLoopActive) {
            val nowNanos = withFrameNanos { it }
            val dt = ((nowNanos - prevNanos) / 1_000_000_000f).coerceIn(0.004f, 0.05f)
            prevNanos = nowNanos
            engine.stepAnimation(dt)
            renderTick++
            if (engine.isFinished && !archiveTriggered) {
                archiveTriggered = true
                animateLoopActive = false
                onTearArchive?.invoke()
                break
            }
            if (!engine.isTearing && !engine.isDetachedFalling && renderTick > 4) {
                val frame = engine.buildRenderFrame()
                if (!frame.hasActiveTear && frame.dustParticles.isEmpty()) {
                    animateLoopActive = false
                    break
                }
                if (engine.hasPartialSlit && frame.dustParticles.isEmpty()) {
                    // Partial slit is baked statically; stop high-frequency ticks until next touch
                    animateLoopActive = false
                    break
                }
            }
        }
    }

    // Recompute current frame cleanly on every renderTick
    val currentFrame: TearRenderFrame? = remember(renderTick, frontBitmap, tearable) {
        if (!tearable || frontBitmap == null) {
            null
        } else {
            val f = engine.buildRenderFrame()
            if (f.hasActiveTear) f else null
        }
    }

    val isUsingMeshCanvas = currentFrame != null && frontBitmap != null && backBitmap != null

    val frontPaint = remember(frontBitmap) {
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
    val backPaint = remember(backBitmap) {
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
            .zIndex(if (isUsingMeshCanvas) 12f else 0f)
            .onSizeChanged { if (it.width > 0 && it.height > 0) cardSize = it }
            .then(
                if (tearable && onTearArchive != null && !archiveTriggered) {
                    Modifier.pointerInput(receipt.receiptId, cardSize) {
                        val slop = viewConfiguration.touchSlop
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            val startPos = down.position
                            var engaged = false
                            var lastNanos = System.nanoTime()
                            perfTracker.reset()

                            while (true) {
                                val event = awaitPointerEvent()
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) {
                                    if (engaged) {
                                        val didBake = engine.releaseTear()
                                        if (didBake) {
                                            feedback.paperFlex(0.85f)
                                            feedback.haptic(KonbiniHaptic.KEY_CLICK)
                                        } else if (!engine.isDetachedFalling) {
                                            feedback.paperFlex(0.45f)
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
                                        val nearEdge = startPos.x < cardW * 0.24f ||
                                            startPos.x > cardW * 0.76f ||
                                            startPos.y < cardH * 0.26f ||
                                            engine.hasPartialSlit
                                        val horizontalOrDiag = abs(dx) >= abs(dy) * 0.72f
                                        if (nearEdge || horizontalOrDiag) {
                                            engaged = true
                                            if (frontBitmap == null) {
                                                scope.launch { refreshSnapshots() }
                                            }
                                            engine.beginTear(startPos.x, startPos.y)
                                            feedback.paperFlex(0.45f)
                                            lastNanos = System.nanoTime()
                                            animateLoopActive = true
                                        } else {
                                            // Pure vertical scroll in center -> yield to LazyColumn
                                            break
                                        }
                                    }
                                }

                                if (engaged) {
                                    change.consume()
                                    val nowNanos = System.nanoTime()
                                    val dt = ((nowNanos - lastNanos) / 1_000_000_000f).coerceIn(0.004f, 0.05f)
                                    lastNanos = nowNanos

                                    val stepFb = engine.updateTear(cur.x, cur.y, dt)
                                    renderTick++

                                    if (stepFb.splitCompleted) {
                                        feedback.tearSnap()
                                        animateLoopActive = true
                                        break
                                    }
                                    if (stepFb.snapIntensity > 0.04f) {
                                        feedback.tearFiberAudio(stepFb.snapIntensity)
                                    }
                                    val prog = engine.buildRenderFrame().ripProgress
                                    when (perfTracker.onDrag(prog)) {
                                        TearPerforationTracker.Event.FIBER_TICK -> feedback.tearFiber()
                                        TearPerforationTracker.Event.SNAP_READY -> feedback.haptic(KonbiniHaptic.SCAN_BEEP)
                                        TearPerforationTracker.Event.NONE -> Unit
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
        // 1. Live Compose receipt captured to frontBitmap (hidden seamlessly when 3D polygon mesh is drawn)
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
            SerratedPaperEdge(isTop = true)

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
                                text = "◀ 按住任意边缘撕扯翻卷 ▶",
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
                                            engine.beginTear(6f, cardH * 0.10f)
                                            feedback.paperFlex(0.6f)
                                            animateLoopActive = true
                                            val steps = 16
                                            for (s in 1..steps) {
                                                val t = s.toFloat() / steps
                                                val fb = engine.updateTear(
                                                    localX = cardW * (0.04f + 1.05f * t),
                                                    localY = cardH * (0.10f + 0.06f * t),
                                                    dtSec = 0.016f
                                                )
                                                renderTick++
                                                if (fb.snapIntensity > 0.05f) {
                                                    feedback.tearFiberAudio(fb.snapIntensity)
                                                }
                                                if (s % 4 == 0) feedback.tearFiber()
                                                if (fb.splitCompleted) {
                                                    feedback.tearSnap()
                                                    break
                                                }
                                                delay(16L)
                                            }
                                            if (!engine.isDetachedFalling && !engine.isFinished) {
                                                engine.releaseTear()
                                                archiveTriggered = true
                                                onTearArchive()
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

        // 2. Real-time 3D Polygonal Paper Fracture, Cylindrical Curl & Cellulose Pulp Renderer
        if (isUsingMeshCanvas && currentFrame != null) {
            val frame = currentFrame
            Canvas(
                modifier = Modifier
                    .matchParentSize()
                    .graphicsLayer { clip = false }
            ) {
                val tris = frame.paperTris
                val fadeInt = (frame.globalFade * 255f).toInt().coerceIn(0, 255)

                drawIntoCanvas { canvas ->
                    val nc = canvas.nativeCanvas

                    // A. Uniform-opacity projected curved drop shadow via saveLayerAlpha (no overlap doubling!)
                    if (frame.shadowAlpha > 0.01f && tris.isNotEmpty()) {
                        val sAlpha = (frame.shadowAlpha * 255f).toInt().coerceIn(0, 255)
                        val layerBounds = RectF(-size.width, -size.height, size.width * 2f, size.height * 2f)
                        val saveId = nc.saveLayerAlpha(layerBounds, sAlpha)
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
                        nc.restoreToCount(saveId)
                    }

                    // B. Two-sided painter-sorted (Z-ascending) paper triangles:
                    //    Contiguous front runs use frontPaint; back-facing curled flaps use backPaint!
                    frontPaint.alpha = fadeInt
                    backPaint.alpha = fadeInt
                    var start = 0
                    while (start < tris.size) {
                        val runIsFront = tris[start].isFront
                        var end = start + 1
                        while (end < tris.size && tris[end].isFront == runIsFront) {
                            end++
                        }
                        val runCount = end - start
                        val vArr = FloatArray(runCount * 6)
                        val tArr = FloatArray(runCount * 6)
                        val cArr = IntArray(runCount * 3)
                        var vp = 0
                        var cp = 0
                        for (idx in start until end) {
                            val t = tris[idx]
                            vArr[vp] = t.x0; tArr[vp++] = t.u0
                            vArr[vp] = t.y0; tArr[vp++] = t.v0
                            vArr[vp] = t.x1; tArr[vp++] = t.u1
                            vArr[vp] = t.y1; tArr[vp++] = t.v1
                            vArr[vp] = t.x2; tArr[vp++] = t.u2
                            vArr[vp] = t.y2; tArr[vp++] = t.v2
                            cArr[cp++] = t.c0
                            cArr[cp++] = t.c1
                            cArr[cp++] = t.c2
                        }
                        nc.drawVertices(
                            AndroidCanvas.VertexMode.TRIANGLES,
                            vArr.size,
                            vArr, 0,
                            tArr, 0,
                            cArr, 0,
                            null, 0, 0,
                            if (runIsFront) frontPaint else backPaint
                        )
                        start = end
                    }

                    // C. Exposed 3D white cellulose pulp fiber rim along all torn edges
                    val pulp = frame.pulpTris
                    if (pulp.isNotEmpty()) {
                        pulpPaint.alpha = fadeInt
                        val pv = FloatArray(pulp.size * 6)
                        val pc = IntArray(pulp.size * 3)
                        var vp = 0
                        var cp = 0
                        for (pt in pulp) {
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
                }

                // D. Sunlit paper fiber dust particles bursting from the tearing crack tip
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

            // Floating compact progress badge near top slot while ripping
            if (engine.isTearing && currentFrame.ripProgress > 0.05f) {
                val pct = (currentFrame.ripProgress * 100).toInt().coerceIn(1, 99)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 6.dp)
                        .background(KonbiniColors.LcdBg.copy(alpha = 0.90f), RectangleShape)
                        .border(1.5.dp, KonbiniColors.ShelfWarmGlow, RectangleShape)
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = "✂ 撕裂 $pct%",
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
