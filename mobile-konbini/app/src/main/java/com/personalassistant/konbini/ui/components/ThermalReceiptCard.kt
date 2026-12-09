package com.personalassistant.konbini.ui.components

import androidx.compose.animation.core.Animatable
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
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
import com.personalassistant.konbini.tactile.TearPerforationTracker
import com.personalassistant.konbini.ui.theme.KonbiniColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs

/**
 * Authentic vertical thermal receipt card with:
 * - Pixel zigzag serrated top/bottom tear edges
 * - Real-time line-by-line paper feed printing animation with mechanical haptic ticks
 * - Addictive horizontal swipe-to-tear gesture with progressive perforation & crisp snap sound/haptic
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
    var cardWidthPx by remember { mutableStateOf(900f) }
    var tearingOut by remember(receipt.receiptId) { mutableStateOf(false) }
    val snapThresholdPx = (cardWidthPx * 0.36f).coerceAtLeast(180f)
    val perfTracker = remember(receipt.receiptId, snapThresholdPx) {
        TearPerforationTracker(stepPx = 32f, snapThresholdPx = snapThresholdPx)
    }
    val tearProgress = (abs(dragX.value) / snapThresholdPx).coerceIn(0f, 1.2f)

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
            .onSizeChanged { if (it.width > 0) cardWidthPx = it.width.toFloat() }
            .then(
                if (tearable && onTearArchive != null && !tearingOut) {
                    Modifier.pointerInput(receipt.receiptId, snapThresholdPx) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                if (abs(dragX.value) >= snapThresholdPx) {
                                    tearingOut = true
                                    val dir = if (dragX.value >= 0f) 1f else -1f
                                    feedback.tearSnap()
                                    scope.launch {
                                        dragX.animateTo(
                                            targetValue = dir * (cardWidthPx * 1.25f),
                                            animationSpec = tween(durationMillis = 210)
                                        )
                                        onTearArchive()
                                    }
                                } else {
                                    perfTracker.reset()
                                    scope.launch {
                                        dragX.animateTo(
                                            0f,
                                            animationSpec = spring(
                                                dampingRatio = Spring.DampingRatioMediumBouncy,
                                                stiffness = Spring.StiffnessMedium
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
            .graphicsLayer {
                translationX = dragX.value
                translationY = abs(dragX.value) * 0.08f
                rotationZ = (dragX.value / 38f).coerceIn(-8.5f, 8.5f)
                alpha = (1f - (abs(dragX.value) / (cardWidthPx * 1.35f))).coerceIn(0.25f, 1f)
            }
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            // Top pixel serrated edge + dynamic perforation tear indicator
            SerratedPaperEdge(isTop = true, tearProgress = tearProgress)

            // Thermal paper body
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(KonbiniColors.PaperCream, RectangleShape)
                    .border(width = 1.dp, color = KonbiniColors.PaperEdge, shape = RectangleShape)
                    .padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                // Live tear progress ribbon while dragging
                if (tearable && tearProgress > 0.05f) {
                    val ready = tearProgress >= 1f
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
                            text = if (ready) "✂ 松手撕下小票并归档！" else "✂ 沿齿孔滑动撕下 (${(tearProgress * 100).toInt().coerceAtMost(99)}%)",
                            color = if (ready) Color.White else KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                        Text(
                            text = ">>>",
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

                    // Clickable searchable tags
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

                    // Authentic deterministic pixel barcode footer (clickable to filter by code)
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
                                text = "◀ 左右滑动撕下归档 ▶",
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
                                            tearingOut = true
                                            feedback.tearSnap()
                                            scope.launch {
                                                dragX.animateTo(
                                                    targetValue = cardWidthPx * 1.2f,
                                                    animationSpec = tween(durationMillis = 200)
                                                )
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

            // Bottom pixel zigzag tear edge
            SerratedPaperEdge(isTop = false, tearProgress = 0f)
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
    tearProgress: Float
) {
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

        // Show glowing red perforation zip along top edge while tearing
        if (isTop && tearProgress > 0.04f) {
            val zipWidth = size.width * tearProgress.coerceIn(0f, 1f)
            drawRect(
                color = KonbiniColors.StampCoral,
                topLeft = Offset(0f, 0f),
                size = Size(zipWidth, 2.5f)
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
