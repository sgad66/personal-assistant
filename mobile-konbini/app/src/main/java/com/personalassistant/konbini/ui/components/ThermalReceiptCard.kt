package com.personalassistant.konbini.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ThermalReceipt
import com.personalassistant.konbini.tactile.KonbiniHaptic
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.tactile.PaperTearPhysics
import com.personalassistant.konbini.tactile.PaperTearPose
import com.personalassistant.konbini.tactile.TearPerforationTracker
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.sin

/**
 * Authentic vertical thermal receipt card with:
 * - Pixel zigzag serrated top/bottom tear edges
 * - Real-time line-by-line paper feed printing animation with mechanical haptic ticks
 * - Tactile 3D paper-curl & bending swipe-to-tear gesture:
 *   anchored cutter stub, unzipping jagged tear seam, cylindrical curl lighting,
 *   rolled-back underside corner flap, elevated cast shadow, flying fiber dust,
 *   and 3D flutter detachment physics.
 * - Deterministic Code-128 style searchable pixel barcode footer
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

    val totalSteps = receipt.lines.size + 2 // header + lines + barcode footer
    var revealedSteps by remember(receipt.receiptId, animatePrint) {
        mutableIntStateOf(if (animatePrint) 0 else totalSteps)
    }

    LaunchedEffect(receipt.receiptId, animatePrint) {
        if (!animatePrint) {
            revealedSteps = totalSteps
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
    }

    val dragX = remember(receipt.receiptId) { Animatable(0f) }
    val stubAlpha = remember(receipt.receiptId) { Animatable(1f) }
    var cardWidthPx by remember { mutableStateOf(900f) }
    var tearingOut by remember(receipt.receiptId) { mutableStateOf(false) }
    val snapThresholdPx = (cardWidthPx * 0.36f).coerceAtLeast(180f)
    val perfTracker = remember(receipt.receiptId, snapThresholdPx) {
        TearPerforationTracker(stepPx = 30f, snapThresholdPx = snapThresholdPx)
    }

    val pose = PaperTearPhysics.computePose(
        dragX = dragX.value,
        snapThresholdPx = snapThresholdPx,
        detached = tearingOut
    )

    val timeStamp = remember(receipt.createdAt) {
        SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date(receipt.createdAt))
    }
    val serialStr = remember(receipt.serialNo) {
        "NO.${receipt.serialNo.toString().padStart(4, '0')}"
    }
    val barcodeBars = remember(receipt.barcodeCode) {
        ReceiptFormatter.encodeBarcodeModules(receipt.barcodeCode)
    }

    fun triggerDetachedFlutter(direction: Float) {
        if (tearingOut || onTearArchive == null) return
        tearingOut = true
        feedback.tearSnap()
        scope.launch {
            launch {
                stubAlpha.animateTo(0f, animationSpec = tween(durationMillis = 220))
            }
            dragX.animateTo(
                targetValue = direction * (cardWidthPx * 1.38f),
                animationSpec = tween(durationMillis = 280, easing = FastOutSlowInEasing)
            )
            onTearArchive()
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .onSizeChanged { if (it.width > 0) cardWidthPx = it.width.toFloat() }
            .then(
                if (tearable && onTearArchive != null && !tearingOut) {
                    Modifier.pointerInput(receipt.receiptId, snapThresholdPx) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                if (abs(dragX.value) >= snapThresholdPx) {
                                    val dir = if (dragX.value >= 0f) 1f else -1f
                                    triggerDetachedFlutter(dir)
                                } else {
                                    perfTracker.reset()
                                    scope.launch {
                                        dragX.animateTo(
                                            0f,
                                            animationSpec = spring(
                                                dampingRatio = Spring.DampingRatioMediumBouncy,
                                                stiffness = Spring.StiffnessMediumLow
                                            )
                                        )
                                    }
                                }
                            },
                            onDragCancel = {
                                perfTracker.reset()
                                scope.launch { dragX.animateTo(0f) }
                            },
                            onHorizontalDrag = { change, dragAmount ->
                                change.consume()
                                val next = dragX.value + dragAmount
                                scope.launch { dragX.snapTo(next) }
                                when (perfTracker.onDrag(abs(next))) {
                                    TearPerforationTracker.Event.FIBER_TICK -> feedback.tearFiber()
                                    TearPerforationTracker.Event.SNAP_READY -> feedback.haptic(KonbiniHaptic.SCAN_BEEP)
                                    TearPerforationTracker.Event.NONE -> Unit
                                }
                            }
                        )
                    }
                } else {
                    Modifier
                }
            )
    ) {
        // Layer 1: Anchored top cutter stub that stays clamped in the printer slot while tearing
        if (tearable && (pose.progress > 0.01f || tearingOut)) {
            AnchoredCutterStub(
                pose = pose,
                alpha = stubAlpha.value,
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
            )
        }

        // Layer 2: Dynamic 3D lifted drop shadow projected onto the dark counter behind the curling paper
        if (pose.curlIntensity > 0.02f) {
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .graphicsLayer {
                        cameraDistance = 12f * density
                        transformOrigin = TransformOrigin(pose.hingePivotX, 0f)
                        translationX = pose.translationX + pose.direction * (pose.shadowElevationPx * 0.45f)
                        translationY = pose.translationY + pose.shadowElevationPx * 0.85f
                        rotationZ = pose.rotationZ * 0.92f
                        rotationY = pose.rotationY * 0.72f
                        rotationX = pose.rotationX * 0.65f
                        alpha = (pose.curlIntensity * 0.52f).coerceIn(0f, 0.55f) *
                            (1f - (abs(dragX.value) / (cardWidthPx * 1.55f))).coerceIn(0f, 1f)
                    }
                    .padding(horizontal = 4.dp, vertical = 6.dp)
                    .background(Color(0xFF040711), RectangleShape)
            )
        }

        // Layer 3: 3D perspective-curled thermal paper sheet
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .graphicsLayer {
                    cameraDistance = 11.5f * density
                    transformOrigin = TransformOrigin(pose.hingePivotX, 0f)
                    translationX = pose.translationX
                    translationY = pose.translationY
                    rotationZ = pose.rotationZ
                    rotationY = pose.rotationY
                    rotationX = pose.rotationX
                    alpha = if (tearingOut) {
                        (1f - ((abs(dragX.value) - snapThresholdPx) / (cardWidthPx * 1.15f))).coerceIn(0.12f, 1f)
                    } else {
                        1f
                    }
                }
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                // Top serrated edge (transforms into jagged separating rip teeth while tearing)
                SerratedPaperEdge(
                    isTop = true,
                    pose = pose,
                    isDetached = tearingOut
                )

                // Thermal paper body
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(KonbiniColors.PaperCream, RectangleShape)
                        .border(width = 1.dp, color = KonbiniColors.PaperEdge, shape = RectangleShape)
                        .padding(horizontal = 16.dp, vertical = 12.dp)
                ) {
                    // Live tear progress ribbon while dragging
                    if (tearable && pose.progress > 0.05f) {
                        val ready = pose.progress >= 1f
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(
                                    if (ready) KonbiniColors.StampCoral else KonbiniColors.PaperEdge,
                                    RectangleShape
                                )
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = if (ready) "✂ 松手撕断小票并归档！" else "✂ 沿齿孔撕开 (${(pose.progress * 100).toInt().coerceAtMost(99)}%)",
                                color = if (ready) Color.White else KonbiniColors.InkCharcoal,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                            Text(
                                text = if (pose.direction >= 0f) ">>>" else "<<<",
                                color = if (ready) Color.White else KonbiniColors.StampCoral,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                    }

                    // 1. Receipt Header (Store title + timestamp + weather stamp)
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

                        // Scanned user input row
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

                    // 2. Crisp itemized AI reply rows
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

                    // Printing cursor while actively feeding out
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

                    // 3. Footer: Stamp + Searchable Barcode + Clickable Tags + Tear Prompt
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
                                        .clickable {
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
                                .clickable {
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
                                    text = "◀ 立体滑撕小票归档 ▶",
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
                                        .clickable {
                                            if (!tearingOut) {
                                                // Play an authentic quick bend-rip-flutter sequence
                                                scope.launch {
                                                    feedback.tearFiber()
                                                    dragX.animateTo(
                                                        targetValue = snapThresholdPx * 0.55f,
                                                        animationSpec = tween(durationMillis = 90)
                                                    )
                                                    feedback.tearFiber()
                                                    dragX.animateTo(
                                                        targetValue = snapThresholdPx * 1.05f,
                                                        animationSpec = tween(durationMillis = 95)
                                                    )
                                                    triggerDetachedFlutter(1f)
                                                }
                                            }
                                        }
                                        .padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }
                }

                // Bottom pixel zigzag tear edge
                SerratedPaperEdge(isTop = false, pose = PaperTearPose(), isDetached = false)
            }

            // 3D Cylindrical paper bend lighting, fold crease shadow, and rolled-back paper underside flap
            if (pose.curlIntensity > 0.02f) {
                PaperCurlOverlayCanvas(
                    pose = pose,
                    modifier = Modifier.matchParentSize()
                )
            }
        }
    }
}

/**
 * Top paper stub that remains clamped inside the serrated metal slot while the rest of the
 * receipt tears away — showing a progressively unzipping jagged tear crack & pixel fiber dust.
 */
@Composable
private fun AnchoredCutterStub(
    pose: PaperTearPose,
    alpha: Float,
    modifier: Modifier = Modifier
) {
    Canvas(
        modifier = modifier
            .height(22.dp)
            .graphicsLayer { this.alpha = alpha }
    ) {
        val w = size.width
        val stubH = 11.dp.toPx()
        val ripLen = w * pose.progress.coerceIn(0f, 1f)
        val ripFromLeft = pose.direction >= 0f

        // 1. Dark gap revealed under the ripped portion of the perforation
        if (ripLen > 2f) {
            val gapLeft = if (ripFromLeft) 0f else (w - ripLen)
            drawRect(
                color = Color(0xFF070B16).copy(alpha = 0.72f),
                topLeft = Offset(gapLeft, stubH - 2f),
                size = Size(ripLen, size.height - stubH + 2f)
            )
        }

        // 2. Anchored thermal stub with serrated top and jagged torn bottom along ripped span
        val path = Path()
        val teeth = (w / 14f).toInt().coerceAtLeast(10)
        val tw = w / teeth
        path.moveTo(0f, 5f)
        for (i in 0 until teeth) {
            val x0 = i * tw
            path.lineTo(x0 + tw * 0.5f, 0f)
            path.lineTo(x0 + tw, 5f)
        }
        path.lineTo(w, stubH)
        // Jagged underside along torn portion
        for (i in teeth downTo 0) {
            val x = i * tw
            val inRippedZone = if (ripFromLeft) x <= ripLen else x >= (w - ripLen)
            val jag = if (inRippedZone) {
                ((i * 17) % 5 - 2) * 1.6f
            } else {
                0f
            }
            path.lineTo(x, stubH + jag)
        }
        path.close()
        drawPath(path, color = KonbiniColors.PaperEdge)

        // Subtle shadow line where stub sits against the serrated cutter
        drawRect(
            color = Color(0xFF6B5F49).copy(alpha = 0.25f),
            topLeft = Offset(0f, 5f),
            size = Size(w, 2f)
        )

        // 3. Active tear-tip fiber burst particles (crisp cream paper pixels)
        if (pose.progress in 0.04f..0.98f) {
            val tipX = if (ripFromLeft) ripLen else (w - ripLen)
            for (p in 0 until 5) {
                val seed = p * 1.37f + pose.progress * 18f
                val dx = (sin(seed) * 14f) + (if (ripFromLeft) -p * 3f else p * 3f)
                val dy = stubH + 2f + ((p * 7) % 9) * 1.1f
                drawRect(
                    color = KonbiniColors.PaperCream.copy(alpha = 0.9f - p * 0.14f),
                    topLeft = Offset((tipX + dx).coerceIn(2f, w - 6f), dy),
                    size = Size(3.5f, 3.5f)
                )
            }
        }
    }
}

/**
 * Draws physically inspired cylindrical curl lighting, concave fold shadow,
 * curved paper edge thickness, and a dynamically rolling backside corner flap
 * directly over the bending receipt surface.
 */
@Composable
private fun PaperCurlOverlayCanvas(
    pose: PaperTearPose,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val intensity = pose.curlIntensity.coerceIn(0f, 1f)
        val ripFromLeft = pose.direction >= 0f

        // 1. Cylindrical paper bend shading across the curved diagonal fold axis
        val start = if (ripFromLeft) Offset(0f, 0f) else Offset(w, 0f)
        val end = if (ripFromLeft) Offset(w, h * 0.68f) else Offset(0f, h * 0.68f)
        val bendBrush = Brush.linearGradient(
            colorStops = arrayOf(
                0.00f to Color(0xFF2B2218).copy(alpha = 0.20f * intensity),
                0.18f to Color(0xFFFFFEF7).copy(alpha = 0.44f * intensity),
                0.38f to Color.Transparent,
                0.70f to Color(0xFF3E3324).copy(alpha = 0.15f * intensity),
                0.88f to Color(0xFFFFFBF0).copy(alpha = 0.22f * intensity),
                1.00f to Color(0xFF1F1912).copy(alpha = 0.24f * intensity)
            ),
            start = start,
            end = end
        )
        drawRect(brush = bendBrush)

        // 2. Curved paper thickness rim on the lifted outer vertical edge
        val liftedEdgeX = if (ripFromLeft) 0f else (w - 4.dp.toPx())
        drawRect(
            brush = Brush.horizontalGradient(
                colors = if (ripFromLeft) {
                    listOf(Color(0xFF8C7E65).copy(alpha = 0.45f * intensity), Color.Transparent)
                } else {
                    listOf(Color.Transparent, Color(0xFF8C7E65).copy(alpha = 0.45f * intensity))
                },
                startX = liftedEdgeX,
                endX = liftedEdgeX + 4.dp.toPx()
            ),
            topLeft = Offset(liftedEdgeX, 6.dp.toPx()),
            size = Size(4.dp.toPx(), (h - 12.dp.toPx()).coerceAtLeast(0f))
        )

        // 3. Curled-back underside paper corner flap at the ripped top corner
        val curlSize = pose.cornerCurlSize.coerceIn(0f, 1f)
        if (curlSize > 0.08f) {
            val topY = 7.dp.toPx()
            val flapW = (w * 0.28f * curlSize).coerceIn(14f, 120f)
            val flapH = (flapW * 0.82f).coerceAtMost(h * 0.38f)

            if (ripFromLeft) {
                // Dark corner reveal behind the folded-down top-left tip
                val revealPath = Path().apply {
                    moveTo(0f, topY)
                    lineTo(flapW, topY)
                    lineTo(0f, topY + flapH)
                    close()
                }
                drawPath(revealPath, color = Color(0xFF0A0E1B).copy(alpha = 0.78f))

                // Soft crease shadow cast by curled flap onto the printed text below
                val shadowPath = Path().apply {
                    moveTo(flapW, topY)
                    cubicTo(
                        flapW * 0.82f, topY + flapH * 0.72f,
                        flapW * 0.42f, topY + flapH * 1.08f,
                        0f, topY + flapH
                    )
                    lineTo(flapW * 1.12f, topY + flapH * 1.12f)
                    close()
                }
                drawPath(
                    shadowPath,
                    brush = Brush.linearGradient(
                        colors = listOf(
                            Color(0xFF231C14).copy(alpha = 0.34f * curlSize),
                            Color.Transparent
                        ),
                        start = Offset(flapW * 0.55f, topY + flapH * 0.55f),
                        end = Offset(flapW * 1.1f, topY + flapH * 1.1f)
                    )
                )

                // Curled backside paper flap (off-white thermal underside with cylindrical bend shading)
                val flapPath = Path().apply {
                    moveTo(flapW, topY)
                    lineTo(0f, topY + flapH)
                    cubicTo(
                        flapW * 0.44f, topY + flapH * 0.88f,
                        flapW * 0.82f, topY + flapH * 0.52f,
                        flapW, topY
                    )
                    close()
                }
                drawPath(
                    flapPath,
                    brush = Brush.linearGradient(
                        colors = listOf(
                            Color(0xFFD5C8AE),
                            Color(0xFFF6EFE0),
                            Color(0xFFC2B397)
                        ),
                        start = Offset(0f, topY + flapH),
                        end = Offset(flapW, topY)
                    )
                )
                drawPath(
                    flapPath,
                    color = Color(0xFF9F9075).copy(alpha = 0.65f),
                    style = Stroke(width = 1.2f)
                )
            } else {
                // Symmetrical top-right curled corner flap when pulling left
                val revealPath = Path().apply {
                    moveTo(w, topY)
                    lineTo(w - flapW, topY)
                    lineTo(w, topY + flapH)
                    close()
                }
                drawPath(revealPath, color = Color(0xFF0A0E1B).copy(alpha = 0.78f))

                val shadowPath = Path().apply {
                    moveTo(w - flapW, topY)
                    cubicTo(
                        w - flapW * 0.82f, topY + flapH * 0.72f,
                        w - flapW * 0.42f, topY + flapH * 1.08f,
                        w, topY + flapH
                    )
                    lineTo(w - flapW * 1.12f, topY + flapH * 1.12f)
                    close()
                }
                drawPath(
                    shadowPath,
                    brush = Brush.linearGradient(
                        colors = listOf(
                            Color(0xFF231C14).copy(alpha = 0.34f * curlSize),
                            Color.Transparent
                        ),
                        start = Offset(w - flapW * 0.55f, topY + flapH * 0.55f),
                        end = Offset(w - flapW * 1.1f, topY + flapH * 1.1f)
                    )
                )

                val flapPath = Path().apply {
                    moveTo(w - flapW, topY)
                    lineTo(w, topY + flapH)
                    cubicTo(
                        w - flapW * 0.44f, topY + flapH * 0.88f,
                        w - flapW * 0.82f, topY + flapH * 0.52f,
                        w - flapW, topY
                    )
                    close()
                }
                drawPath(
                    flapPath,
                    brush = Brush.linearGradient(
                        colors = listOf(
                            Color(0xFFD5C8AE),
                            Color(0xFFF6EFE0),
                            Color(0xFFC2B397)
                        ),
                        start = Offset(w, topY + flapH),
                        end = Offset(w - flapW, topY)
                    )
                )
                drawPath(
                    flapPath,
                    color = Color(0xFF9F9075).copy(alpha = 0.65f),
                    style = Stroke(width = 1.2f)
                )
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
private fun SerratedPaperEdge(
    isTop: Boolean,
    pose: PaperTearPose,
    isDetached: Boolean
) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(8.dp)
    ) {
        val toothW = 14f
        val count = (size.width / toothW).toInt().coerceAtLeast(8)
        val actualW = size.width / count
        val ripLen = size.width * (if (isDetached) 1f else pose.progress.coerceIn(0f, 1f))
        val ripFromLeft = pose.direction >= 0f

        val path = Path()
        if (isTop) {
            path.moveTo(0f, size.height)
            for (i in 0 until count) {
                val x0 = i * actualW
                val midX = x0 + actualW / 2f
                val ripped = pose.progress > 0.02f && (if (ripFromLeft) midX <= ripLen else midX >= size.width - ripLen)
                val peakY = if (ripped) ((i * 11) % 3) * 1.4f else 0f
                path.lineTo(midX, peakY)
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

        // Subtle torn-paper fiber highlight & perforation guide along active rip edge
        if (isTop && pose.progress > 0.03f && !isDetached) {
            val zipStart = if (ripFromLeft) 0f else (size.width - ripLen)
            drawRect(
                color = KonbiniColors.StampCoral.copy(alpha = 0.78f),
                topLeft = Offset(zipStart, 0f),
                size = Size(ripLen, 2.2f)
            )
        }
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
