package com.personalassistant.mobile.ui

import android.animation.ValueAnimator
import android.graphics.Bitmap
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import com.personalassistant.mobile.capture.*
import com.personalassistant.mobile.ui.theme.AppColors
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

/** Cardless floating drop scene: a pure small black hole beside a draggable screenshot or text fragment. */
@Composable
internal fun BlackHoleDrop(
    photo: Bitmap? = null,
    text: String? = null,
    mode: ShareMode,
    close: () -> Unit,
    submitImage: (Bitmap, ShareMode) -> Unit = { _, _ -> },
    submitText: (String, ShareMode) -> Unit = { _, _ -> },
    transient: Boolean = false,
    holeOnRight: Boolean = true
) {
    val density = LocalDensity.current
    val isText = photo == null && !text.isNullOrBlank()
    val visual = remember(photo, text, density) {
        photo ?: text?.takeIf { it.isNotBlank() }?.let { renderTextSlipBitmap(it, density.density) }
    } ?: return
    val key: Any = photo ?: text!!
    val haptics = LocalHapticFeedback.current
    val progress = remember(key) { Animatable(0f) }
    var drag by remember(key) { mutableStateOf(Offset.Zero) }
    var dragging by remember(key) { mutableStateOf(false) }
    var accepted by remember(key) { mutableStateOf<ShareMode?>(null) }
    val currentMode by rememberUpdatedState(mode)
    val finishImage by rememberUpdatedState(submitImage)
    val finishText by rememberUpdatedState(submitText)
    val dismiss by rememberUpdatedState(close)

    LaunchedEffect(key, dragging, accepted) {
        val choice = accepted
        if (choice == null) {
            if (transient && !dragging) {
                delay(14_000)
                dismiss()
            }
            return@LaunchedEffect
        }
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        if (ValueAnimator.areAnimatorsEnabled()) {
            progress.animateTo(1f, tween(1370, easing = LinearEasing))
        }
        if (isText) finishText(text!!, choice) else finishImage(photo!!, choice)
    }

    // Fully transparent box: zero card Surface, zero background fill, zero border.
    BoxWithConstraints(Modifier.width(244.dp).height(132.dp)) {
        val layout = remember(maxWidth, maxHeight, visual, density, holeOnRight) {
            with(density) { HorizonLayout(maxWidth.toPx(), maxHeight.toPx(), visual, holeOnRight) }
        }
        val gesture = if (accepted == null) Modifier.pointerInput(layout) {
            detectDragGestures(
                onDragStart = { dragging = layout.nearCard(it) },
                onDragEnd = {
                    if (dragging && layout.dropped(drag)) accepted = currentMode else drag = Offset.Zero
                    dragging = false
                },
                onDragCancel = { drag = Offset.Zero; dragging = false }
            ) { change, move ->
                if (dragging) {
                    change.consume()
                    drag += move
                }
            }
        }.semantics {
            contentDescription = if (isText) "将文字片段拖入小黑洞，交给时屿助手" else "将截图拖入小黑洞，交给时屿助手"
            onClick("送入黑洞") { accepted = currentMode; true }
        } else Modifier

        HorizonScene(layout, visual, drag, progress.asState(), Modifier.fillMaxSize().then(gesture), isText = isText)

        if (!dragging && accepted == null) {
            val pipX = ((layout.dock.x + (if (holeOnRight) -layout.cardWidth / 2f else layout.cardWidth / 2f)) - with(density) { 10.dp.toPx() }).roundToInt()
            val pipY = (layout.dock.y - layout.cardHeight / 2f - with(density) { 10.dp.toPx() }).roundToInt()
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .offset { IntOffset(pipX, pipY) }
                    .size(22.dp)
                    .clip(CircleShape)
                    .background(Color(0xA6080E20))
                    .clickable(onClick = close)
                    .semantics { contentDescription = if (isText) "忽略文字" else "忽略截图" }
            ) {
                Icon(Icons.Rounded.Close, null, tint = Color(0xFFDDE7FF), modifier = Modifier.size(13.dp))
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ScreenshotPopup(
    state: ScreenshotState,
    controller: CaptureController,
    online: Boolean,
    onDay: (Int) -> Unit,
    choose: () -> Unit
) {
    if (state.result != null) {
        ModalBottomSheet(
            onDismissRequest = controller::close,
            containerColor = AppColors.BgCanvas,
            contentColor = AppColors.TextPrimary,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ) {
            ScreenshotResults(state, controller, online, choose, onDay)
        }
        return
    }
    val offset = with(LocalDensity.current) { IntOffset(-8.dp.roundToPx(), -132.dp.roundToPx()) }
    Popup(
        alignment = Alignment.BottomEnd,
        offset = offset,
        onDismissRequest = controller::close,
        properties = PopupProperties(focusable = true)
    ) {
        val photo = state.preview
        val text = state.previewText
        if ((photo != null || !text.isNullOrBlank()) && !state.running) {
            BlackHoleDrop(
                photo = photo,
                text = text,
                mode = state.mode,
                close = controller::close,
                submitImage = controller::accept,
                submitText = controller::acceptText
            )
        } else {
            // Minimal translucent cosmic pill while reading/extracting — no heavy card.
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(Color(0xCC091024))
                    .padding(start = 8.dp, end = 6.dp, top = 4.dp, bottom = 4.dp)
            ) {
                if (state.error == null) {
                    BlackHoleOrb(agitation = 0.75f, modifier = Modifier.size(34.dp))
                }
                Text(
                    state.error ?: if (state.reading) "正在打开截图" else "小黑洞解析中…",
                    fontSize = 13.sp,
                    color = AppColors.TextPrimary
                )
                IconButton(onClick = controller::close, modifier = Modifier.size(28.dp)) {
                    Icon(Icons.Rounded.Close, "取消", tint = AppColors.TextSecondary, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@Composable
private fun ScreenshotResults(
    state: ScreenshotState,
    controller: CaptureController,
    online: Boolean,
    choose: () -> Unit,
    onDay: (Int) -> Unit
) {
    var editor by remember { mutableStateOf<CaptureEntry?>(null) }
    var original by remember { mutableStateOf(false) }
    val rows = state.result.orEmpty()
    val modes = if (state.isText) listOf(ShareMode.LOCAL, ShareMode.OCR) else ShareMode.entries
    LazyColumn(
        Modifier.fillMaxWidth().heightIn(max = 520.dp).imePadding(),
        contentPadding = PaddingValues(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text(
                state.error ?: if (rows.isEmpty()) "没有待加入的日程" else "找到 " + rows.size + " 项安排",
                fontSize = 21.sp,
                color = AppColors.TextPrimary,
                fontWeight = FontWeight.SemiBold
            )
            if (state.engine.isNotBlank()) {
                Text(state.engine, fontSize = 13.sp, color = AppColors.TextSecondary)
            }
        }
        if (online) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        modes.forEach { option ->
                            FilterChip(
                                selected = state.mode == option,
                                onClick = { if (state.mode != option) controller.reanalyze(option) },
                                label = { Text(option.label, fontSize = 12.sp) }
                            )
                        }
                    }
                    if (state.mode != ShareMode.LOCAL) {
                        Text(
                            if (state.mode == ShareMode.IMAGE) "压缩图发至电脑，可能调用第三方 API"
                            else "脱敏文字发至电脑，可能调用第三方 API",
                            color = AppColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }
        items(rows, key = { it.id }) { entry ->
            CaptureRow(
                entry,
                onReview = { editor = entry },
                onRemove = if (entry.state == CaptureState.ADDED) null else {
                    { controller.replaceResult(entry.id, null) }
                },
                onView = {
                    entry.schedule(System.currentTimeMillis())?.let {
                        onDay(it.dayOffset)
                        controller.close()
                    }
                }
            )
        }
        if (state.error != null) item { TextButton(onClick = controller::feed) { Text("重试") } }
        if (state.text.isNotBlank()) {
            item {
                TextButton(onClick = { original = !original }) {
                    Text(if (original) "收起原文" else if (state.isText) "查看原文" else "查看手机识别的原文")
                }
                if (original) Text(state.text, color = AppColors.TextSecondary, fontSize = 14.sp)
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (!state.isText) {
                    OutlinedButton(onClick = choose, modifier = Modifier.weight(1f)) { Text("再选一张") }
                }
                Button(onClick = controller::close, modifier = Modifier.weight(1f)) { Text("完成") }
            }
        }
    }
    editor?.let { row ->
        CaptureEditor(
            row,
            controller,
            onCancel = { editor = null },
            onSaved = { result ->
                controller.replaceResult(row.id, result)
                editor = null
            }
        )
    }
}
