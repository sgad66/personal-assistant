package com.personalassistant.mobile.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.SampleScheduleData
import com.personalassistant.mobile.model.ScheduleItem
import com.personalassistant.mobile.model.TodoItem
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.model.WeekViewMode
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainUiState
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit

@Composable
fun TodayScreen(
    state: MainUiState,
    onOpenPcBridge: () -> Unit,
    onSelectWeekViewMode: (WeekViewMode) -> Unit,
    onSelectDayOffset: (Int) -> Unit,
    onToggleTodo: (String) -> Unit,
    onToggleEventDone: (String) -> Unit,
    onPrefillAi: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val today = remember { LocalDate.now() }
    val weekDays = remember(today) { SampleScheduleData.weekDays(today) }
    val doneTodos = remember(state.todos) { state.todos.count { it.done } }
    val dateLabel = remember(today) { formatTodayHeader(today) }
    var detailEvent by remember { mutableStateOf<ScheduleItem?>(null) }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 92.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item(key = "header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = dateLabel,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    Surface(
                        color = AppColors.PrimarySoft,
                        shape = RoundedCornerShape(999.dp)
                    ) {
                        Text(
                            text = "今日",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.Primary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                        )
                    }
                }

                PcBridgeChip(
                    status = state.wanStatus,
                    peerCount = state.wanPeers.size,
                    unreadCount = state.unreadPcCount,
                    onClick = onOpenPcBridge
                )
            }
        }

        item(key = "summary") {
            Surface(
                color = AppColors.PrimarySoft,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, AppColors.Primary.copy(alpha = 0.12f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = AppColors.Primary,
                        modifier = Modifier
                            .padding(top = 2.dp)
                            .size(15.dp)
                    )
                    Text(
                        text = state.dailySummary,
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                        color = AppColors.TextPrimary
                    )
                }
            }
        }

        item(key = "week-timetable-section") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = "本周日程表",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        val firstDay = weekDays.first()
                        val lastDay = weekDays.last()
                        Text(
                            text = "${firstDay.monthValue}/${firstDay.dayOfMonth}–${lastDay.monthValue}/${lastDay.dayOfMonth} · ${state.events.size} 项",
                            fontSize = 12.sp,
                            color = AppColors.TextSecondary
                        )
                    }

                    WeekModeToggle(
                        mode = state.weekViewMode,
                        onSelect = onSelectWeekViewMode
                    )
                }

                WeekTimetableCard(
                    today = today,
                    weekDays = weekDays,
                    events = state.events,
                    mode = state.weekViewMode,
                    selectedDayOffset = state.selectedDayOffset,
                    highlightedId = state.highlightedId,
                    onSelectDayOffset = onSelectDayOffset,
                    onEventClick = { detailEvent = it }
                )
            }
        }

        item(key = "todo-section") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "待办清单",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    Text(
                        text = "已完成 $doneTodos/${state.todos.size}",
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary
                    )
                }

                Surface(
                    color = AppColors.CardSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
                        state.todos.forEachIndexed { idx, todo ->
                            TodoRow(
                                todo = todo,
                                showDivider = idx != state.todos.lastIndex,
                                highlighted = state.highlightedId == todo.id,
                                onToggle = { onToggleTodo(todo.id) }
                            )
                        }
                    }
                }
            }
        }
    }

    val activeDetail = detailEvent
    if (activeDetail != null) {
        val evtDate = today.plusDays(activeDetail.dayOffset.toLong())
        val isEnded = activeDetail.status == EventStatus.ENDED
        AlertDialog(
            onDismissRequest = { detailEvent = null },
            containerColor = AppColors.CardSurface,
            title = {
                Text(
                    text = activeDetail.title,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "${evtDate.monthValue}月${evtDate.dayOfMonth}日 ${weekdayShort(evtDate.dayOfWeek)} · ${activeDetail.timeRangeText}",
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.Primary
                    )
                    if (activeDetail.location.isNotEmpty()) {
                        Text(
                            text = "地点：${activeDetail.location}",
                            fontSize = 13.sp,
                            color = AppColors.TextSecondary
                        )
                    }
                    val statusLabel = when {
                        isEnded -> "已结束"
                        activeDetail.status == EventStatus.ACTIVE -> "进行中"
                        else -> activeDetail.tag.ifEmpty { "待开始" }
                    }
                    Text(
                        text = "状态：$statusLabel",
                        fontSize = 12.5.sp,
                        color = AppColors.TextMuted
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onToggleEventDone(activeDetail.id)
                        detailEvent = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isEnded) AppColors.Primary else AppColors.Success
                    )
                ) {
                    Text(if (isEnded) "恢复待办" else "标为完成", fontSize = 13.sp)
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(
                        onClick = {
                            val title = activeDetail.title
                            detailEvent = null
                            onPrefillAi("把「$title」改到")
                        },
                        border = BorderStroke(1.dp, AppColors.CardBorder)
                    ) {
                        Text("AI 改期", fontSize = 13.sp, color = AppColors.Primary)
                    }
                    TextButton(onClick = { detailEvent = null }) {
                        Text("关闭", fontSize = 13.sp, color = AppColors.TextSecondary)
                    }
                }
            }
        )
    }
}

@Composable
private fun WeekModeToggle(
    mode: WeekViewMode,
    onSelect: (WeekViewMode) -> Unit
) {
    Surface(
        color = AppColors.SubtleSurface,
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder)
    ) {
        Row(modifier = Modifier.padding(2.dp)) {
            val options = listOf(WeekViewMode.CLEAR to "清晰", WeekViewMode.FULL to "全周")
            options.forEach { (optionMode, label) ->
                val selected = mode == optionMode
                Surface(
                    color = if (selected) AppColors.CardSurface else Color.Transparent,
                    shape = RoundedCornerShape(999.dp),
                    shadowElevation = if (selected) 1.dp else 0.dp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onSelect(optionMode) }
                ) {
                    Text(
                        text = label,
                        fontSize = 11.5.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) AppColors.Primary else AppColors.TextSecondary,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun WeekTimetableCard(
    today: LocalDate,
    weekDays: List<LocalDate>,
    events: List<ScheduleItem>,
    mode: WeekViewMode,
    selectedDayOffset: Int,
    highlightedId: String?,
    onSelectDayOffset: (Int) -> Unit,
    onEventClick: (ScheduleItem) -> Unit
) {
    val hScrollState = rememberScrollState()
    val vScrollState = rememberScrollState()
    val density = LocalDensity.current
    val timeAxisWidth = 42.dp
    val hourHeightDp = WeekTimetableLayout.HOUR_HEIGHT_DP.dp
    val totalHours = WeekTimetableLayout.END_HOUR - WeekTimetableLayout.START_HOUR
    val totalGridHeight = hourHeightDp * totalHours

    val dayOffsets = remember(today, weekDays) {
        weekDays.map { ChronoUnit.DAYS.between(today, it).toInt() }
    }

    LaunchedEffect(Unit) {
        val initialY = with(density) { ((9 - WeekTimetableLayout.START_HOUR) * WeekTimetableLayout.HOUR_HEIGHT_DP - 16).dp.toPx().toInt() }
        vScrollState.scrollTo(initialY.coerceAtLeast(0))
    }

    LaunchedEffect(selectedDayOffset, mode) {
        if (mode == WeekViewMode.CLEAR) {
            val colIdx = dayOffsets.indexOf(selectedDayOffset).coerceAtLeast(0)
            val targetX = with(density) { (colIdx * 112 - 20).coerceAtLeast(0).dp.toPx().toInt() }
            hScrollState.animateScrollTo(targetX)
        }
    }

    LaunchedEffect(highlightedId) {
        if (highlightedId != null) {
            val evt = events.firstOrNull { it.id == highlightedId }
            if (evt != null) {
                val minsFromStart = (evt.startMinute - WeekTimetableLayout.START_HOUR * 60).coerceAtLeast(0)
                val targetY = with(density) { ((minsFromStart / 60f) * WeekTimetableLayout.HOUR_HEIGHT_DP - 36f).coerceAtLeast(0f).dp.toPx().toInt() }
                vScrollState.animateScrollTo(targetY)
            }
        }
    }

    Surface(
        color = AppColors.CardSurface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
            val availGridWidth = (maxWidth - timeAxisWidth).coerceAtLeast(220.dp)
            val colWidth = if (mode == WeekViewMode.CLEAR) 114.dp else (availGridWidth / 7f)
            val totalGridWidth = colWidth * 7

            Column(modifier = Modifier.fillMaxWidth()) {
                // 顶部固定星期与日期表头
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(AppColors.SubtleSurface.copy(alpha = 0.55f)),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .width(timeAxisWidth)
                            .height(44.dp)
                    ) {
                        Text(
                            text = "${today.monthValue}月",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary
                        )
                    }

                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(hScrollState)
                    ) {
                        Row(modifier = Modifier.width(totalGridWidth)) {
                            weekDays.forEachIndexed { idx, date ->
                                val offset = dayOffsets[idx]
                                val isToday = offset == 0
                                val isSelected = offset == selectedDayOffset
                                val dayCount = events.count { it.dayOffset == offset }

                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center,
                                    modifier = Modifier
                                        .width(colWidth)
                                        .height(44.dp)
                                        .clickable { onSelectDayOffset(offset) }
                                        .background(
                                            when {
                                                isToday -> AppColors.PrimarySoft.copy(alpha = 0.7f)
                                                isSelected -> AppColors.SubtleSurface
                                                else -> Color.Transparent
                                            }
                                        )
                                ) {
                                    Text(
                                        text = if (mode == WeekViewMode.FULL) weekdayUltraShort(date.dayOfWeek) else weekdayShort(date.dayOfWeek),
                                        fontSize = if (mode == WeekViewMode.FULL) 10.5.sp else 11.sp,
                                        color = if (isToday) AppColors.Primary else AppColors.TextSecondary,
                                        fontWeight = if (isToday) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                                    ) {
                                        Box(
                                            contentAlignment = Alignment.Center,
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(if (isToday) AppColors.Primary else Color.Transparent)
                                                .padding(horizontal = 5.dp, vertical = 1.dp)
                                        ) {
                                            Text(
                                                text = date.dayOfMonth.toString(),
                                                fontSize = if (mode == WeekViewMode.FULL) 11.sp else 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = if (isToday) Color.White else AppColors.TextPrimary
                                            )
                                        }
                                        if (dayCount > 0 && mode == WeekViewMode.CLEAR) {
                                            Text(
                                                text = "$dayCount",
                                                fontSize = 10.sp,
                                                color = AppColors.TextMuted
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(0.8.dp)
                        .background(AppColors.CardBorder)
                )

                // 纵横同步二维时间网格
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(352.dp)
                        .verticalScroll(vScrollState)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(totalGridHeight)
                    ) {
                        // 左侧固定时间刻度列
                        Box(
                            modifier = Modifier
                                .width(timeAxisWidth)
                                .height(totalGridHeight)
                        ) {
                            for (h in WeekTimetableLayout.START_HOUR until WeekTimetableLayout.END_HOUR) {
                                val topOffset = hourHeightDp * (h - WeekTimetableLayout.START_HOUR)
                                Text(
                                    text = "%02d:00".format(h),
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = AppColors.TextMuted,
                                    modifier = Modifier
                                        .offset(y = topOffset + 2.dp)
                                        .padding(horizontal = 4.dp)
                                )
                            }
                        }

                        // 右侧 7 天日程网格
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(totalGridHeight)
                                .horizontalScroll(hScrollState)
                        ) {
                            Box(
                                modifier = Modifier
                                    .width(totalGridWidth)
                                    .height(totalGridHeight)
                            ) {
                                // 今日列柔和底色
                                val todayColIdx = dayOffsets.indexOf(0)
                                if (todayColIdx >= 0) {
                                    Box(
                                        modifier = Modifier
                                            .offset(x = colWidth * todayColIdx)
                                            .width(colWidth)
                                            .fillMaxHeight()
                                            .background(AppColors.PrimarySoft.copy(alpha = 0.25f))
                                    )
                                }

                                // 整点横线
                                for (h in WeekTimetableLayout.START_HOUR until WeekTimetableLayout.END_HOUR) {
                                    val y = hourHeightDp * (h - WeekTimetableLayout.START_HOUR)
                                    Box(
                                        modifier = Modifier
                                            .offset(y = y)
                                            .fillMaxWidth()
                                            .height(0.6.dp)
                                            .background(AppColors.CardBorder.copy(alpha = 0.65f))
                                    )
                                }

                                // 7 列分隔线
                                for (c in 0 until 7) {
                                    Box(
                                        modifier = Modifier
                                            .offset(x = colWidth * c)
                                            .width(0.6.dp)
                                            .fillMaxHeight()
                                            .background(AppColors.CardBorder.copy(alpha = 0.55f))
                                    )
                                }

                                // 今日当前时间线
                                if (todayColIdx >= 0) {
                                    val nowTime = LocalTime.now()
                                    val nowMinutes = nowTime.hour * 60 + nowTime.minute
                                    val startMin = WeekTimetableLayout.START_HOUR * 60
                                    val endMin = WeekTimetableLayout.END_HOUR * 60
                                    if (nowMinutes in startMin..endMin) {
                                        val nowY = hourHeightDp * ((nowMinutes - startMin) / 60f)
                                        Box(
                                            modifier = Modifier
                                                .offset(x = colWidth * todayColIdx, y = nowY)
                                                .width(colWidth)
                                                .height(1.5.dp)
                                                .background(AppColors.Primary)
                                        )
                                        Box(
                                            modifier = Modifier
                                                .offset(x = colWidth * todayColIdx - 3.dp, y = nowY - 3.dp)
                                                .size(7.dp)
                                                .clip(CircleShape)
                                                .background(AppColors.Primary)
                                        )
                                    }
                                }

                                // 逐天绘制日程块
                                dayOffsets.forEachIndexed { colIdx, dayOffset ->
                                    val dayEvents = events.filter { it.dayOffset == dayOffset }
                                    val positioned = WeekTimetableLayout.layoutDayBlocks(dayEvents)
                                    positioned.forEach { block ->
                                        TimetableEventBlock(
                                            block = block,
                                            colX = colWidth * colIdx,
                                            colWidth = colWidth,
                                            hourHeight = hourHeightDp,
                                            compactMode = mode == WeekViewMode.FULL,
                                            highlighted = highlightedId == block.event.id,
                                            onClick = { onEventClick(block.event) }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TimetableEventBlock(
    block: PositionedBlock,
    colX: Dp,
    colWidth: Dp,
    hourHeight: Dp,
    compactMode: Boolean,
    highlighted: Boolean,
    onClick: () -> Unit
) {
    val evt = block.event
    val startBase = WeekTimetableLayout.START_HOUR * 60
    val topDp = hourHeight * ((block.startMinuteClamped - startBase) / 60f) + 1.dp
    val rawHeight = hourHeight * ((block.endMinuteClamped - block.startMinuteClamped) / 60f) - 2.dp
    val heightDp = maxOf(rawHeight, WeekTimetableLayout.MIN_BLOCK_HEIGHT_DP.dp)

    val laneWidth = (colWidth - 4.dp) / block.laneCount
    val xDp = colX + 2.dp + laneWidth * block.laneIndex
    val wDp = (laneWidth - 2.dp).coerceAtLeast(24.dp)

    val (bgColor, accentColor, titleColor) = when {
        evt.status == EventStatus.ENDED -> Triple(Color(0xFFF1F5F9), AppColors.TextMuted, AppColors.TextSecondary)
        evt.status == EventStatus.ACTIVE -> Triple(AppColors.PrimarySoft, AppColors.Primary, Color(0xFF1E3A8A))
        evt.fromDesktop -> Triple(AppColors.SuccessSoft, AppColors.Success, Color(0xFF065F46))
        evt.tag in listOf("重要", "高优") -> Triple(AppColors.WarningSoft, AppColors.Warning, Color(0xFF78350F))
        evt.tag in listOf("习惯", "复习") -> Triple(Color(0xFFF5F3FF), Color(0xFF7C3AED), Color(0xFF4C1D95))
        else -> Triple(Color(0xFFF0F9FF), Color(0xFF0284C7), Color(0xFF0C4A6E))
    }

    val shape = RoundedCornerShape(if (compactMode) 6.dp else 9.dp)
    Surface(
        color = bgColor,
        shape = shape,
        border = if (highlighted) {
            BorderStroke(1.5.dp, AppColors.Primary)
        } else {
            BorderStroke(0.6.dp, accentColor.copy(alpha = 0.25f))
        },
        modifier = Modifier
            .offset(x = xDp, y = topDp)
            .width(wDp)
            .height(heightDp)
            .clip(shape)
            .clickable(onClick = onClick)
    ) {
        Row(modifier = Modifier.fillMaxSize()) {
            Box(
                modifier = Modifier
                    .width(if (compactMode) 2.5.dp else 3.dp)
                    .fillMaxHeight()
                    .background(accentColor)
            )
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = if (compactMode) 3.dp else 6.dp, vertical = if (compactMode) 3.dp else 4.dp),
                verticalArrangement = Arrangement.spacedBy(1.dp)
            ) {
                Text(
                    text = evt.title,
                    fontSize = if (compactMode) 10.5.sp else 12.sp,
                    lineHeight = if (compactMode) 13.sp else 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = titleColor,
                    textDecoration = if (evt.status == EventStatus.ENDED) TextDecoration.LineThrough else TextDecoration.None,
                    maxLines = if (compactMode) 3 else 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (!compactMode) {
                    Text(
                        text = buildString {
                            append(ScheduleItem.formatMinute(evt.startMinute))
                            if (evt.location.isNotEmpty()) {
                                append(" · ")
                                append(evt.location)
                            }
                        },
                        fontSize = 10.sp,
                        color = titleColor.copy(alpha = 0.72f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun PcBridgeChip(
    status: WanStatus,
    peerCount: Int,
    unreadCount: Int,
    onClick: () -> Unit
) {
    val dotColor = when (status) {
        WanStatus.CONNECTED -> if (peerCount > 0) AppColors.Success else AppColors.Primary
        WanStatus.CONNECTING, WanStatus.RECONNECTING -> AppColors.Warning
        WanStatus.ERROR -> Color(0xFFDC2626)
        WanStatus.DISABLED -> AppColors.TextMuted
    }
    val label = when {
        status == WanStatus.CONNECTED && peerCount > 0 -> "电脑在线"
        status == WanStatus.CONNECTED -> "跨网就绪"
        status == WanStatus.CONNECTING || status == WanStatus.RECONNECTING -> "连接中"
        else -> "电脑互联"
    }

    Surface(
        color = AppColors.CardSurface,
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder),
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
            Icon(
                imageVector = Icons.Rounded.LaptopMac,
                contentDescription = null,
                tint = AppColors.TextSecondary,
                modifier = Modifier.size(13.dp)
            )
            Text(
                text = label,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Medium,
                color = AppColors.TextPrimary
            )
            if (unreadCount > 0) {
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(AppColors.Primary)
                        .padding(horizontal = 5.dp, vertical = 1.dp)
                ) {
                    Text(
                        text = unreadCount.toString(),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White
                    )
                }
            }
        }
    }
}

@Composable
private fun TodoRow(
    todo: TodoItem,
    showDivider: Boolean,
    highlighted: Boolean,
    onToggle: () -> Unit
) {
    val scale by animateFloatAsState(
        targetValue = if (todo.done) 1.0f else 0.96f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
        label = "todo-scale"
    )
    val rowBg by animateColorAsState(
        targetValue = if (highlighted) AppColors.PrimarySoft else Color.Transparent,
        animationSpec = tween(320),
        label = "todo-bg"
    )

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(rowBg)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggle)
                .padding(horizontal = 4.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .scale(scale)
                    .size(19.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (todo.done) AppColors.Primary else Color.Transparent)
                    .border(
                        width = 1.5.dp,
                        color = if (todo.done) AppColors.Primary else AppColors.TextMuted,
                        shape = RoundedCornerShape(6.dp)
                    )
            ) {
                if (todo.done) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(13.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.width(10.dp))

            Text(
                text = todo.title,
                fontSize = 13.5.sp,
                color = if (todo.done) AppColors.TextMuted else AppColors.TextPrimary,
                textDecoration = if (todo.done) TextDecoration.LineThrough else TextDecoration.None,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .weight(1f)
                    .alpha(if (todo.done) 0.78f else 1f)
            )

            Spacer(modifier = Modifier.width(8.dp))

            val tagBg = when {
                todo.done -> AppColors.SubtleSurface
                todo.isHighPriority -> AppColors.WarningSoft
                else -> AppColors.SubtleSurface
            }
            val tagFg = when {
                todo.done -> AppColors.TextMuted
                todo.isHighPriority -> AppColors.Warning
                else -> AppColors.TextSecondary
            }
            val tagText = buildString {
                append(todo.priorityLabel)
                if (!todo.done && todo.dueLabel.isNotEmpty() && todo.dueLabel != todo.priorityLabel) {
                    append(" · ")
                    append(todo.dueLabel)
                }
            }
            Surface(color = tagBg, shape = RoundedCornerShape(999.dp)) {
                Text(
                    text = tagText,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Medium,
                    color = tagFg,
                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                )
            }
        }
        if (showDivider) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(0.6.dp)
                    .background(AppColors.CardBorder.copy(alpha = 0.7f))
            )
        }
    }
}

private fun weekdayShort(dayOfWeek: DayOfWeek): String = when (dayOfWeek) {
    DayOfWeek.MONDAY -> "周一"
    DayOfWeek.TUESDAY -> "周二"
    DayOfWeek.WEDNESDAY -> "周三"
    DayOfWeek.THURSDAY -> "周四"
    DayOfWeek.FRIDAY -> "周五"
    DayOfWeek.SATURDAY -> "周六"
    DayOfWeek.SUNDAY -> "周日"
}

private fun weekdayUltraShort(dayOfWeek: DayOfWeek): String = when (dayOfWeek) {
    DayOfWeek.MONDAY -> "一"
    DayOfWeek.TUESDAY -> "二"
    DayOfWeek.WEDNESDAY -> "三"
    DayOfWeek.THURSDAY -> "四"
    DayOfWeek.FRIDAY -> "五"
    DayOfWeek.SATURDAY -> "六"
    DayOfWeek.SUNDAY -> "日"
}

private fun formatTodayHeader(today: LocalDate): String =
    "${today.monthValue}月${today.dayOfMonth}日 · ${weekdayShort(today.dayOfWeek)}"
