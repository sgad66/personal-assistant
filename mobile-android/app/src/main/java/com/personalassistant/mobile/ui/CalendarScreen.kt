package com.personalassistant.mobile.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.ScheduleEvent
import com.personalassistant.mobile.ui.haptics.HapticPattern
import com.personalassistant.mobile.ui.haptics.LocalHaptics
import com.personalassistant.mobile.ui.haptics.SwipeDetentTracker
import com.personalassistant.mobile.ui.haptics.TactileSwipeCard
import com.personalassistant.mobile.ui.haptics.tactileClickable
import com.personalassistant.mobile.ui.haptics.tactileScale
import com.personalassistant.mobile.ui.theme.MacaronPalette
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private const val DAY_MS = 24 * 3600_000L

private val FieldShape = RoundedCornerShape(14.dp)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarScreen(
    state: AppUiState,
    onCreateEvent: (String, Long, Long, String?, String?, (Boolean, String?) -> Unit) -> Unit,
    onUpdateEvent: (String, String, Long, Long, String, String, (Boolean, String?) -> Unit) -> Unit,
    onCancelEvent: (String, (Boolean) -> Unit) -> Unit
) {
    val online = state.conn == ConnectionStatus.Online || state.conn == ConnectionStatus.Standalone
    val isOfflinePaired = state.conn == ConnectionStatus.Offline
    val haptics = LocalHaptics.current
    val todayStart = remember { startOfDay(System.currentTimeMillis()) }
    var weekOffset by remember { mutableIntStateOf(0) }
    var selectedDayStart by remember { mutableLongStateOf(todayStart) }

    val weekStart = remember(todayStart, weekOffset) { startOfWeek(todayStart) + weekOffset * 7L * DAY_MS }
    val weekDays = remember(weekStart) { (0 until 7).map { weekStart + it * DAY_MS } }

    val dayEvents = remember(state.snapshot.events, selectedDayStart) {
        val nextDay = selectedDayStart + DAY_MS
        state.snapshot.events
            .filter { it.endAt > selectedDayStart && it.startAt < nextDay }
            .sortedBy { it.startAt }
    }

    var activeDetail by remember { mutableStateOf<ScheduleEvent?>(null) }
    var formMode by remember { mutableStateOf<ScheduleEvent?>(null) } // null = closed; empty eventId = create
    var showForm by remember { mutableStateOf(false) }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Week header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = SimpleDateFormat("yyyy年M月", Locale.CHINA).format(Date(selectedDayStart)),
                    style = MaterialTheme.typography.titleLarge,
                    color = MacaronPalette.Ink
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = {
                        haptics.play(HapticPattern.TICK)
                        weekOffset -= 1
                        selectedDayStart -= 7 * DAY_MS
                    }) { Icon(Icons.Rounded.ChevronLeft, contentDescription = "上一周") }
                    TextButton(onClick = {
                        haptics.play(HapticPattern.TICK)
                        weekOffset = 0
                        selectedDayStart = todayStart
                    }) { Text("本周", color = MacaronPalette.Accent) }
                    IconButton(onClick = {
                        haptics.play(HapticPattern.TICK)
                        weekOffset += 1
                        selectedDayStart += 7 * DAY_MS
                    }) { Icon(Icons.Rounded.ChevronRight, contentDescription = "下一周") }
                }
            }

            // 7-day pill strip (supports swipe left/right to switch week with haptic detent)
            val weekSwipeThresholdPx = with(LocalDensity.current) { 72.dp.toPx() }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp)
                    .pointerInput(weekSwipeThresholdPx) {
                        var totalDrag = 0f
                        val tracker = SwipeDetentTracker(weekSwipeThresholdPx)
                        detectHorizontalDragGestures(
                            onDragStart = {
                                totalDrag = 0f
                                tracker.reset()
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                totalDrag += dragAmount
                                val sign = tracker.update(totalDrag)
                                if (sign != 0) {
                                    haptics.play(HapticPattern.SWIPE_DETENT)
                                }
                            },
                            onDragEnd = {
                                if (totalDrag <= -weekSwipeThresholdPx) {
                                    weekOffset += 1
                                    selectedDayStart += 7 * DAY_MS
                                } else if (totalDrag >= weekSwipeThresholdPx) {
                                    weekOffset -= 1
                                    selectedDayStart -= 7 * DAY_MS
                                }
                                tracker.reset()
                            },
                            onDragCancel = { tracker.reset() }
                        )
                    },
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                val weekLabels = listOf("一", "二", "三", "四", "五", "六", "日")
                weekDays.forEachIndexed { idx, dayTs ->
                    val isSelected = dayTs == selectedDayStart
                    val isToday = dayTs == todayStart
                    val hasAny = state.snapshot.events.any { it.endAt > dayTs && it.startAt < dayTs + DAY_MS }
                    val bgColor by animateColorAsState(
                        targetValue = when {
                            isSelected -> MacaronPalette.Accent
                            isToday -> MacaronPalette.Surface2
                            else -> MacaronPalette.Surface
                        },
                        label = "dayPillBg"
                    )
                    val pillScale by animateFloatAsState(
                        targetValue = if (isSelected) 1.04f else 1f,
                        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
                        label = "dayPillScale"
                    )
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = bgColor,
                        border = BorderStroke(1.dp, if (isSelected) MacaronPalette.Accent else MacaronPalette.Line),
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 2.dp)
                            .graphicsLayer {
                                scaleX = pillScale
                                scaleY = pillScale
                            }
                            .tactileClickable(pattern = HapticPattern.TICK, pressedScale = 0.94f) {
                                selectedDayStart = dayTs
                            }
                    ) {
                        Column(
                            modifier = Modifier.padding(vertical = 8.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Text(
                                text = weekLabels[idx],
                                style = MaterialTheme.typography.labelMedium,
                                color = if (isSelected) Color.White else MacaronPalette.Muted
                            )
                            Text(
                                text = Calendar.getInstance().apply { timeInMillis = dayTs }.get(Calendar.DAY_OF_MONTH).toString(),
                                fontWeight = FontWeight.Bold,
                                color = if (isSelected) Color.White else MacaronPalette.Ink
                            )
                            Box(
                                modifier = Modifier
                                    .size(5.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (hasAny) (if (isSelected) Color.White else MacaronPalette.Accent) else Color.Transparent
                                    )
                            )
                        }
                    }
                }
            }

            if (isOfflinePaired) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MacaronPalette.Surface2,
                    border = BorderStroke(1.dp, MacaronPalette.Line),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp)
                ) {
                    Text(
                        text = "当前与电脑离线 · 新建会保存在本地（重新连上时以电脑同步为准）",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Ink2,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }

            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (dayEvents.isEmpty()) {
                    item {
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, MacaronPalette.Line),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Mascot(mood = MascotMood.HAPPY, size = 56.dp)
                                Text("这一天还没有安排", style = MaterialTheme.typography.titleMedium, color = MacaronPalette.Ink)
                                Text(
                                    text = if (online) "点右下角 ＋ 按钮即可手动新建" else "连上电脑后可随时新建日程",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MacaronPalette.Muted
                                )
                            }
                        }
                    }
                } else {
                    items(dayEvents, key = { it.eventId }) { event ->
                        TactileSwipeCard(
                            enabled = online,
                            startActionLabel = "编辑",
                            startActionColor = MacaronPalette.Sage,
                            startActionIcon = Icons.Rounded.Edit,
                            onStartAction = {
                                haptics.play(HapticPattern.PRIMARY_PRESS)
                                formMode = event
                                showForm = true
                            },
                            endActionLabel = "取消日程",
                            endActionColor = MacaronPalette.Danger,
                            endActionIcon = Icons.Rounded.Delete,
                            onEndAction = {
                                haptics.play(HapticPattern.WARNING)
                                onCancelEvent(event.eventId) {}
                            },
                            modifier = Modifier.animateItem()
                        ) {
                            CalendarEventCard(event = event, onClick = { activeDetail = event })
                        }
                    }
                }
            }
        }

        val fabInteraction = remember { MutableInteractionSource() }
        val fabPressed by fabInteraction.collectIsPressedAsState()
        FloatingActionButton(
            onClick = {
                if (online) {
                    haptics.play(HapticPattern.PRIMARY_PRESS)
                    formMode = null
                    showForm = true
                } else {
                    haptics.play(HapticPattern.WARNING)
                }
            },
            interactionSource = fabInteraction,
            containerColor = if (online) MacaronPalette.Accent else MacaronPalette.Surface2,
            contentColor = if (online) Color.White else MacaronPalette.Muted,
            elevation = FloatingActionButtonDefaults.elevation(
                defaultElevation = 0.dp,
                pressedElevation = 0.dp,
                focusedElevation = 0.dp,
                hoveredElevation = 0.dp
            ),
            shape = CircleShape,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 20.dp, bottom = 20.dp)
                .tactileScale(fabPressed, pressedScale = 0.92f)
        ) {
            Icon(Icons.Rounded.Add, contentDescription = "新建日程")
        }
    }

    if (activeDetail != null) {
        val evt = activeDetail!!
        var confirmDel by remember(evt.eventId) { mutableStateOf(false) }
        val fmt = remember { SimpleDateFormat("M月d日 HH:mm", Locale.getDefault()) }
        val endFmt = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

        ModalBottomSheet(onDismissRequest = { activeDetail = null }, containerColor = Color.White) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(evt.title, style = MaterialTheme.typography.headlineMedium, color = MacaronPalette.Ink)
                Text(
                    "${fmt.format(Date(evt.startAt))}–${endFmt.format(Date(evt.endAt))}",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MacaronPalette.Accent
                )
                if (!evt.location.isNullOrBlank()) {
                    Text("地点：${evt.location}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
                }
                if (!evt.note.isNullOrBlank()) {
                    Text("备注：${evt.note}", style = MaterialTheme.typography.bodyMedium, color = MacaronPalette.Ink2)
                }
                if (!online) {
                    Text("连上电脑后可编辑或删除", style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Muted)
                }
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = {
                            if (!confirmDel) {
                                haptics.play(HapticPattern.SOFT_TAP)
                                confirmDel = true
                            } else {
                                haptics.play(HapticPattern.WARNING)
                                onCancelEvent(evt.eventId) { ok ->
                                    if (ok) activeDetail = null
                                }
                            }
                        },
                        enabled = online,
                        shape = RoundedCornerShape(999.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(if (confirmDel) "确认删除" else "删除", color = if (online) MacaronPalette.Danger else MacaronPalette.Muted)
                    }
                    Button(
                        onClick = {
                            haptics.play(HapticPattern.PRIMARY_PRESS)
                            formMode = evt
                            activeDetail = null
                            showForm = true
                        },
                        enabled = online,
                        shape = RoundedCornerShape(999.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("编辑")
                    }
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }

    if (showForm) {
        EventFormSheet(
            initial = formMode,
            defaultDayStart = selectedDayStart,
            onDismiss = { showForm = false },
            onSave = { title, startAt, endAt, location, note, onDone ->
                val editing = formMode
                if (editing == null) {
                    onCreateEvent(title, startAt, endAt, location.ifBlank { null }, note.ifBlank { null }) { ok, err ->
                        if (ok) {
                            haptics.play(HapticPattern.TASK_COMPLETE)
                            showForm = false
                        } else {
                            haptics.play(HapticPattern.WARNING)
                        }
                        onDone(err)
                    }
                } else {
                    onUpdateEvent(editing.eventId, title, startAt, endAt, location, note) { ok, err ->
                        if (ok) {
                            haptics.play(HapticPattern.TASK_COMPLETE)
                            showForm = false
                        } else {
                            haptics.play(HapticPattern.WARNING)
                        }
                        onDone(err)
                    }
                }
            }
        )
    }
}

@Composable
private fun CalendarEventCard(event: ScheduleEvent, onClick: () -> Unit) {
    val pastel = PastelColors.of(event.eventId)
    val bg = if (event.hasConflict) MacaronPalette.Surface2 else pastel.bg
    val border = if (event.hasConflict) MacaronPalette.Warn else pastel.border
    val fg = if (event.hasConflict) MacaronPalette.Ink else pastel.fg
    val fmt = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = bg),
        border = BorderStroke(1.dp, border),
        modifier = Modifier
            .fillMaxWidth()
            .tactileClickable(pattern = HapticPattern.SOFT_TAP, pressedScale = 0.975f) { onClick() }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = "${fmt.format(Date(event.startAt))}–${fmt.format(Date(event.endAt))}",
                    style = MaterialTheme.typography.labelMedium,
                    color = fg.copy(alpha = 0.85f)
                )
                Text(event.title, style = MaterialTheme.typography.titleMedium, color = fg)
                if (!event.location.isNullOrBlank()) {
                    Text(event.location, style = MaterialTheme.typography.labelMedium, color = fg.copy(alpha = 0.75f))
                }
            }
            if (event.hasConflict) {
                Surface(shape = RoundedCornerShape(999.dp), color = MacaronPalette.Warn.copy(alpha = 0.2f)) {
                    Text(
                        text = "重叠",
                        style = MaterialTheme.typography.labelMedium,
                        color = MacaronPalette.Warn,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EventFormSheet(
    initial: ScheduleEvent?,
    defaultDayStart: Long,
    onDismiss: () -> Unit,
    onSave: (String, Long, Long, String, String, (String?) -> Unit) -> Unit
) {
    val initStart = initial?.startAt ?: (defaultDayStart + 10 * 3600_000L)
    val initEnd = initial?.endAt ?: (initStart + 3600_000L)

    val startCal = remember(initStart) { Calendar.getInstance().apply { timeInMillis = initStart } }
    val endCal = remember(initEnd) { Calendar.getInstance().apply { timeInMillis = initEnd } }

    var dayTs by remember { mutableLongStateOf(startOfDay(initStart)) }
    var title by remember { mutableStateOf(initial?.title ?: "") }
    var startHour by remember { mutableIntStateOf(startCal.get(Calendar.HOUR_OF_DAY)) }
    var startMin by remember { mutableIntStateOf(startCal.get(Calendar.MINUTE)) }
    var endHour by remember { mutableIntStateOf(endCal.get(Calendar.HOUR_OF_DAY)) }
    var endMin by remember { mutableIntStateOf(endCal.get(Calendar.MINUTE)) }
    var location by remember { mutableStateOf(initial?.location ?: "") }
    var note by remember { mutableStateOf(initial?.note ?: "") }
    var errorText by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    val haptics = LocalHaptics.current
    var pickingStart by remember { mutableStateOf(false) }
    var pickingEnd by remember { mutableStateOf(false) }

    if (pickingStart || pickingEnd) {
        val state = rememberTimePickerState(
            initialHour = if (pickingStart) startHour else endHour,
            initialMinute = if (pickingStart) startMin else endMin,
            is24Hour = true
        )
        AlertDialog(
            onDismissRequest = {
                pickingStart = false
                pickingEnd = false
            },
            confirmButton = {
                TextButton(onClick = {
                    if (pickingStart) {
                        startHour = state.hour
                        startMin = state.minute
                    } else {
                        endHour = state.hour
                        endMin = state.minute
                    }
                    pickingStart = false
                    pickingEnd = false
                }) { Text("确定") }
            },
            dismissButton = {
                TextButton(onClick = {
                    pickingStart = false
                    pickingEnd = false
                }) { Text("取消") }
            },
            text = { TimePicker(state = state) }
        )
    }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Color.White) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                text = if (initial == null) "新建日程" else "编辑日程",
                style = MaterialTheme.typography.titleLarge,
                color = MacaronPalette.Ink
            )
            OutlinedTextField(
                value = title,
                onValueChange = { title = it.take(50) },
                label = { Text("标题") },
                singleLine = true,
                shape = FieldShape,
                modifier = Modifier.fillMaxWidth()
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "日期：${SimpleDateFormat("M月d日 EEEE", Locale.CHINA).format(Date(dayTs))}",
                    color = MacaronPalette.Ink
                )
                Row {
                    TextButton(onClick = { dayTs -= DAY_MS }) { Text("前一天") }
                    TextButton(onClick = { dayTs += DAY_MS }) { Text("后一天") }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = { pickingStart = true },
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Text("开始 %02d:%02d".format(startHour, startMin))
                }
                OutlinedButton(
                    onClick = { pickingEnd = true },
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Text("结束 %02d:%02d".format(endHour, endMin))
                }
            }
            OutlinedTextField(
                value = location,
                onValueChange = { location = it.take(100) },
                label = { Text("地点（可选）") },
                singleLine = true,
                shape = FieldShape,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = note,
                onValueChange = { note = it.take(500) },
                label = { Text("备注（可选）") },
                maxLines = 3,
                shape = FieldShape,
                modifier = Modifier.fillMaxWidth()
            )
            if (!errorText.isNullOrBlank()) {
                Text(errorText!!, color = MacaronPalette.Danger, style = MaterialTheme.typography.labelMedium)
            }
            Button(
                onClick = {
                    val trimmed = title.trim()
                    if (trimmed.isEmpty()) {
                        haptics.play(HapticPattern.WARNING)
                        errorText = "请填写标题"
                        return@Button
                    }
                    val startAt = combineDayAndTime(dayTs, startHour, startMin)
                    val endAt = combineDayAndTime(dayTs, endHour, endMin)
                    if (endAt <= startAt) {
                        haptics.play(HapticPattern.WARNING)
                        errorText = "结束时间需要晚于开始时间"
                        return@Button
                    }
                    haptics.play(HapticPattern.PRIMARY_PRESS)
                    saving = true
                    errorText = null
                    onSave(trimmed, startAt, endAt, location.trim(), note.trim()) { err ->
                        saving = false
                        if (err != null) errorText = err
                    }
                },
                enabled = !saving,
                shape = RoundedCornerShape(999.dp),
                colors = ButtonDefaults.buttonColors(containerColor = MacaronPalette.Accent),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (saving) "保存中…" else "保存")
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

private fun startOfDay(ts: Long): Long {
    return Calendar.getInstance().apply {
        timeInMillis = ts
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis
}

private fun startOfWeek(dayStart: Long): Long {
    val cal = Calendar.getInstance().apply { timeInMillis = dayStart }
    val dow = cal.get(Calendar.DAY_OF_WEEK) // Sun=1, Mon=2
    val diff = if (dow == Calendar.SUNDAY) 6 else dow - Calendar.MONDAY
    return dayStart - diff * DAY_MS
}

private fun combineDayAndTime(dayStart: Long, hour: Int, minute: Int): Long {
    return Calendar.getInstance().apply {
        timeInMillis = dayStart
        set(Calendar.HOUR_OF_DAY, hour)
        set(Calendar.MINUTE, minute)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis
}
