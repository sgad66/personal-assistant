package com.personalassistant.konbini.ui.components

import android.graphics.Bitmap
import android.graphics.Paint as AndroidPaint
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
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
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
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
import com.personalassistant.konbini.tactile.PaperMeshResult
import com.personalassistant.konbini.tactile.PaperMeshSolver
import com.personalassistant.konbini.tactile.TearPerforationTracker
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.sin

/**
 * Thermal receipt card with real-time 3D curved paper mesh deformation (drawBitmapMesh):
 * - Grabs at any (grabU, grabV) and bends dynamically in 3D along full 2D pull vector (dragX, dragY).
 * - Un-torn top edge stays welded to the serrated printer slot with zero gap while the torn side
 *   unzips smoothly in a natural conical paper curve with physically computed surface lighting.
 * - Releasing before snap-off elastically springs back; tearing through detaches with paper flutter.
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
    var capturedBitmap by remember(receipt.receiptId) { mutableStateOf<Bitmap?>(null) }

    // 2D drag & grab physics state
    val dragX = remember(receipt.receiptId) { Animatable(0f) }
    val dragY = remember(receipt.receiptId) { Animatable(0f) }
    val detachProgress = remember(receipt.receiptId) { Animatable(0f) }
    var grabU by remember(receipt.receiptId) { mutableFloatStateOf(0.22f) }
    var grabV by remember(receipt.receiptId) { mutableFloatStateOf(0.32f) }
    var tearFromLeft by remember(receipt.receiptId) { mutableStateOf(true) }
    var tearingOut by remember(receipt.receiptId) { mutableStateOf(false) }

    val cardW = cardSize.width.toFloat().coerceAtLeast(240f)
    val cardH = cardSize.height.toFloat().coerceAtLeast(240f)

    val perfTracker = remember(receipt.receiptId) {
        TearPerforationTracker(stepPx = 0.085f, snapThresholdPx = 0.96f)
    }

    suspend fun refreshSnapshot() {
        if (cardSize.width <= 0 || cardSize.height <= 0) return
        runCatching {
            val img = captureLayer.toImageBitmap()
            val androidBmp = img.asAndroidBitmap()
            val safeBmp = if (androidBmp.config == Bitmap.Config.HARDWARE) {
                androidBmp.copy(Bitmap.Config.ARGB_8888, false)
            } else {
                androidBmp
            }
            capturedBitmap = safeBmp
        }
    }

    LaunchedEffect(receipt.receiptId, animatePrint) {
        if (!animatePrint) {
            revealedSteps = totalSteps
            delay(40L)
            refreshSnapshot()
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
        refreshSnapshot()
    }

    LaunchedEffect(cardSize, revealedSteps) {
        if (revealedSteps >= totalSteps && cardSize.width > 0 && cardSize.height > 0) {
            delay(32L)
            refreshSnapshot()
        }
    }

    val isDeforming = tearable && (abs(dragX.value) > 1.5f || abs(dragY.value) > 1.5f || tearingOut)

    val mesh: PaperMeshResult? = if (isDeforming) {
        PaperMeshSolver.solveMesh(
            widthPx = cardW,
            heightPx = cardH,
            grabU = grabU,
            grabV = grabV,
            dragX = dragX.value,
            dragY = dragY.value,
            tearFromLeft = tearFromLeft,
            detached = tearingOut,
            detachProgress = detachProgress.value
        )
    } else {
        null
    }

    fun triggerDetachedFlutter(directionLeftToRight: Boolean) {
        if (tearingOut || onTearArchive == null) return
        tearingOut = true
        tearFromLeft = directionLeftToRight
        feedback.tearSnap()
        val dir = if (directionLeftToRight) 1f else -1f
        scope.launch {
            if (capturedBitmap == null) refreshSnapshot()
            launch {
                dragX.animateTo(
                    targetValue = dir * cardW * 1.25f,
                    animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing)
                )
            }
            launch {
                dragY.animateTo(
                    targetValue = dragY.value + cardH * 0.28f,
                    animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing)
                )
            }
            detachProgress.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing)
            )
            onTearArchive()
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
    val meshPaint = remember {
        AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG or AndroidPaint.FILTER_BITMAP_FLAG)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .zIndex(if (isDeforming) 10f else 0f)
            .onSizeChanged { if (it.width > 0 && it.height > 0) cardSize = it }
            .then(
                if (tearable && onTearArchive != null && !tearingOut) {
                    Modifier.pointerInput(receipt.receiptId, cardSize) {
                        val slop = viewConfiguration.touchSlop
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            val startPos = down.position
                            val startU = (startPos.x / cardW).coerceIn(0.05f, 0.95f)
                            val startV = (startPos.y / cardH).coerceIn(0.05f, 0.95f)

                            var activeTear = false
                            var lockedLeft = startU < 0.5f
                            var totalDx = 0f
                            var totalDy = 0f
                            perfTracker.reset()

                            while (true) {
                                val event = awaitPointerEvent()
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) {
                                    if (activeTear) {
                                        val finalRip = PaperMeshSolver.computeRipFraction(
                                            dragX = totalDx,
                                            dragY = totalDy,
                                            grabV = startV,
                                            widthPx = cardW,
                                            detached = false
                                        )
                                        if (finalRip >= 0.88f) {
                                            triggerDetachedFlutter(lockedLeft)
                                        } else {
                                            perfTracker.reset()
                                            scope.launch {
                                                launch {
                                                    dragX.animateTo(
                                                        0f,
                                                        animationSpec = spring(
                                                            dampingRatio = Spring.DampingRatioMediumBouncy,
                                                            stiffness = Spring.StiffnessMediumLow
                                                        )
                                                    )
                                                }
                                                launch {
                                                    dragY.animateTo(
                                                        0f,
                                                        animationSpec = spring(
                                                            dampingRatio = Spring.DampingRatioMediumBouncy,
                                                            stiffness = Spring.StiffnessMediumLow
                                                        )
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    break
                                }

                                val delta = change.positionChange()
                                if (delta == Offset.Zero) continue
                                totalDx += delta.x
                                totalDy += delta.y

                                if (!activeTear) {
                                    val dist = hypot(totalDx, totalDy)
                                    if (dist > slop) {
                                        val isHorizontalIntent = abs(totalDx) > abs(totalDy) * 0.85f
                                        val isBottomCornerCurl = startV > 0.68f && totalDy < -slop && abs(totalDx) > slop * 0.45f
                                        if (isHorizontalIntent || isBottomCornerCurl) {
                                            activeTear = true
                                            grabU = startU
                                            grabV = startV
                                            lockedLeft = PaperMeshSolver.resolveTearFromLeft(totalDx, startU)
                                            tearFromLeft = lockedLeft
                                            if (capturedBitmap == null) {
                                                scope.launch { refreshSnapshot() }
                                            }
                                        } else {
                                            // Vertical list scroll — yield cleanly to LazyColumn
                                            break
                                        }
                                    }
                                }

                                if (activeTear) {
                                    change.consume()
                                    val curX = totalDx
                                    val curY = totalDy
                                    scope.launch {
                                        dragX.snapTo(curX)
                                        dragY.snapTo(curY)
                                    }
                                    val rip = PaperMeshSolver.computeRipFraction(
                                        dragX = curX,
                                        dragY = curY,
                                        grabV = startV,
                                        widthPx = cardW,
                                        detached = false
                                    )
                                    when (perfTracker.onDrag(rip)) {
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
        // 1. Live Compose receipt recorded into captureLayer (hidden while 3D deformed mesh is active)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .drawWithContent {
                    captureLayer.record {
                        this@drawWithContent.drawContent()
                    }
                    if (!isDeforming || capturedBitmap == null) {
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
                                    .clickable(enabled = !isDeforming) {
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
                            .clickable(enabled = !isDeforming) {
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
                                text = "◀ 任意位置拉扯弯曲撕下 ▶",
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
                                    .clickable(enabled = !tearingOut) {
                                        scope.launch {
                                            if (capturedBitmap == null) refreshSnapshot()
                                            grabU = 0.16f
                                            grabV = 0.22f
                                            tearFromLeft = true
                                            feedback.tearFiber()
                                            launch {
                                                dragY.animateTo(cardH * 0.10f, animationSpec = tween(160))
                                            }
                                            dragX.animateTo(cardW * 0.34f, animationSpec = tween(95))
                                            feedback.tearFiber()
                                            dragX.animateTo(cardW * 0.56f, animationSpec = tween(95))
                                            triggerDetachedFlutter(true)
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

        // 2. Real-time 3D Curved Paper Mesh overlay rendered via hardware drawBitmapMesh
        if (isDeforming && mesh != null && capturedBitmap != null) {
            val bmp = capturedBitmap!!
            val fadeAlpha = if (tearingOut) {
                (1f - detachProgress.value * 0.82f).coerceIn(0.1f, 1f)
            } else {
                1f
            }

            Canvas(
                modifier = Modifier
                    .matchParentSize()
                    .graphicsLayer { clip = false }
            ) {
                val cols = mesh.cols
                val rows = mesh.rows
                val countX = cols + 1

                // A. Projected curved drop shadow matching the deformed 3D paper silhouette
                if (mesh.bendEnergy > 0.02f) {
                    val shadowPath = buildPerimeterPath(mesh.shadowVerts, cols, rows)
                    val baseAlpha = (mesh.bendEnergy * 0.42f * fadeAlpha).coerceIn(0f, 0.46f)
                    drawPath(shadowPath, color = Color(0xFF040711).copy(alpha = baseAlpha))
                }

                // B. Seamless anchored torn stub left ONLY across the already-ripped top span [0..rip]
                if (mesh.ripFraction > 0.015f) {
                    val stubFade = if (tearingOut) (1f - detachProgress.value * 2.2f).coerceIn(0f, 1f) else 1f
                    if (stubFade > 0.01f) {
                        val ripW = size.width * mesh.ripFraction
                        val startX = if (mesh.tearFromLeft) 0f else (size.width - ripW)
                        val endX = startX + ripW
                        val toothW = 14f
                        val stubH = 7.dp.toPx()

                        val stubPath = Path().apply {
                            moveTo(startX, 3.5f)
                            var x = startX
                            while (x < endX - 2f) {
                                val nextX = (x + toothW).coerceAtMost(endX)
                                lineTo((x + nextX) * 0.5f, 0f)
                                lineTo(nextX, 3.5f)
                                x = nextX
                            }
                            lineTo(endX, stubH)
                            var bx = endX
                            var stepIdx = 0
                            while (bx > startX + 2f) {
                                val prevX = (bx - 9f).coerceAtLeast(startX)
                                val jag = ((stepIdx * 13) % 5 - 2) * 1.15f
                                lineTo(prevX, stubH + jag)
                                bx = prevX
                                stepIdx++
                            }
                            close()
                        }
                        drawPath(stubPath, color = KonbiniColors.PaperEdge.copy(alpha = 0.94f * stubFade))

                        // Subtle pixel paper fibers popping off right at the active tear vertex
                        if (!tearingOut && mesh.ripFraction in 0.04f..0.97f) {
                            val tipX = mesh.tearTipX
                            val sign = if (mesh.tearFromLeft) -1f else 1f
                            for (p in 0 until 5) {
                                val seed = p * 1.43f + mesh.ripFraction * 24f
                                val fx = (tipX + sign * (4f + p * 4f) + sin(seed) * 7f).coerceIn(2f, size.width - 5f)
                                val fy = stubH + 1f + ((p * 7) % 10) * 1.2f
                                drawRect(
                                    color = KonbiniColors.PaperCream.copy(alpha = (0.88f - p * 0.14f) * stubFade),
                                    topLeft = Offset(fx, fy),
                                    size = Size(3f, 3f)
                                )
                            }
                        }
                    }
                }

                // C. True curved 3D thermal receipt surface via drawBitmapMesh with per-vertex normal shading
                meshPaint.alpha = (fadeAlpha * 255f).toInt().coerceIn(0, 255)
                drawIntoCanvas { canvas ->
                    canvas.nativeCanvas.drawBitmapMesh(
                        bmp,
                        cols,
                        rows,
                        mesh.verts,
                        0,
                        mesh.colors,
                        0,
                        meshPaint
                    )
                }

                // D. Crisp curved paper edge highlight along the bent outer contour
                val borderPath = buildPerimeterPath(mesh.verts, cols, rows)
                drawPath(
                    path = borderPath,
                    color = Color(0xFF9F9178).copy(alpha = 0.42f * mesh.bendEnergy * fadeAlpha),
                    style = Stroke(width = 1.3f)
                )

                // E. Subtle torn seam highlight along the freshly separated top curve
                if (mesh.ripFraction > 0.03f && !tearingOut) {
                    val tornCols = (cols * mesh.ripFraction).toInt().coerceIn(1, cols)
                    val seamPath = Path()
                    if (mesh.tearFromLeft) {
                        seamPath.moveTo(mesh.verts[0], mesh.verts[1])
                        for (i in 1..tornCols) {
                            seamPath.lineTo(mesh.verts[i * 2], mesh.verts[i * 2 + 1])
                        }
                    } else {
                        val startCol = (cols - tornCols).coerceAtLeast(0)
                        seamPath.moveTo(mesh.verts[startCol * 2], mesh.verts[startCol * 2 + 1])
                        for (i in (startCol + 1)..cols) {
                            seamPath.lineTo(mesh.verts[i * 2], mesh.verts[i * 2 + 1])
                        }
                    }
                    drawPath(
                        path = seamPath,
                        color = KonbiniColors.PaperCream.copy(alpha = 0.85f),
                        style = Stroke(width = 2.2f)
                    )
                }
            }

            // Compact non-shifting floating pill at the top slot showing tear progress
            if (!tearingOut && mesh.ripFraction > 0.06f) {
                val ready = mesh.ripFraction >= 0.88f
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 6.dp)
                        .background(
                            if (ready) KonbiniColors.StampCoral else KonbiniColors.LcdBg.copy(alpha = 0.92f),
                            RectangleShape
                        )
                        .border(
                            1.5.dp,
                            if (ready) Color.White else KonbiniColors.ShelfWarmGlow,
                            RectangleShape
                        )
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = if (ready) "✂ 松手撕断归档" else "✂ 撕开 ${(mesh.ripFraction * 100).toInt().coerceAtMost(99)}%",
                        color = if (ready) Color.White else KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 10.5.sp
                    )
                }
            }
        }
    }
}

private fun buildPerimeterPath(verts: FloatArray, cols: Int, rows: Int): Path {
    val countX = cols + 1
    return Path().apply {
        moveTo(verts[0], verts[1])
        // Top edge left -> right
        for (i in 1..cols) {
            lineTo(verts[i * 2], verts[i * 2 + 1])
        }
        // Right edge top -> bottom
        for (j in 1..rows) {
            val idx = (j * countX + cols) * 2
            lineTo(verts[idx], verts[idx + 1])
        }
        // Bottom edge right -> left
        for (i in (cols - 1) downTo 0) {
            val idx = (rows * countX + i) * 2
            lineTo(verts[idx], verts[idx + 1])
        }
        // Left edge bottom -> top
        for (j in (rows - 1) downTo 1) {
            val idx = (j * countX) * 2
            lineTo(verts[idx], verts[idx + 1])
        }
        close()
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
