package com.personalassistant.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import com.personalassistant.mobile.model.WeekViewMode
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.ui.theme.LocalAppAppearance
import com.personalassistant.mobile.viewmodel.MainUiState
import kotlinx.coroutines.delay
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit

@Composable
fun WeekTimetableScreen(
    state: MainUiState,
    onBack: () -> Unit,
    onSelectWeekViewMode: (WeekViewMode) -> Unit,
    onSelectDayOffset: (Int) -> Unit,
    onToggleEventDone: (String) -> Unit,
    onPrefillAi: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    BackHandler(onBack = onBack)

    val today = remember { LocalDate.now() }
    val weekDays = remember(today) { SampleScheduleData.weekDays(today) }
    val dayOffsets = remember(today, weekDays) {
        weekDays.map { ChronoUnit.DAYS.between(today, it).toInt() }
    }
    var detailEvent by remember { mutableStateOf<ScheduleItem?>(null) }
    var recenterTick by remember { mutableIntStateOf(0) }

    val hScrollState = rememberScrollState()
    val vScrollState = rememberScrollState()
    val density = LocalDensity.current
    val appearance = LocalAppAppearance.current
    val timeAxisWidth = if (appearance.fontScale.scale > 1.05f) 50.dp else 44.dp
    val hourHeightDp = WeekTimetableLayout.HOUR_HEIGHT_DP.dp
    val totalHours = WeekTimetableLayout.END_HOUR - WeekTimetableLayout.START_HOUR
    val totalGridHeight = hourHeightDp * totalHours

    var nowTime by remember { mutableStateOf(LocalTime.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000L)
            nowTime = LocalTime.now()
        }
    }

    val todayColIdx = dayOffsets.indexOf(0)
    val nowMinutes = nowTime.hour * 60 + nowTime.minute
    val nowY = WeekTimetableLayout.minuteToOffsetDp(nowMinutes).dp

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(AppColors.BgCanvas)
    ) {
        NebulaBackdrop(modifier = Modifier.fillMaxSize())

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // 顶部紧凑栏
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = AppColors.CardSurface.copy(alpha = 0.88f),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(onClick = onBack)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = "返回首页",
                            tint = AppColors.TextPrimary,
                            modifier = Modifier.size(15.dp)
                        )
                        Text(
                            text = "返回",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextPrimary
                        )
                    }
                }

                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "本周日程表",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary
                    )
                    val firstDay = weekDays.first()
                    val lastDay = weekDays.last()
                    Text(
                        text = "${firstDay.monthValue}/${firstDay.dayOfMonth}–${lastDay.monthValue}/${lastDay.dayOfMonth} · ${state.events.size} 项",
                        fontSize = 10.5.sp,
                        color = AppColors.TextSecondary
                    )
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Surface(
                        color = AppColors.NowRoseSoft,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, AppColors.NowRose.copy(alpha = 0.4f)),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable {
                                onSelectDayOffset(0)
                                recenterTick += 1
                            }
                    ) {
                        Text(
                            text = "此刻",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.NowRose,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                        )
                    }
                    WeekModeToggle(
                        mode = state.weekViewMode,
                        onSelect = onSelectWeekViewMode
                    )
                }
            }

            // 占满剩余全屏高度的二维日程网格
            Surface(
                color = AppColors.CardSurface.copy(alpha = 0.78f),
                shape = RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
                    val headerHeightDp = 46.dp
                    val viewportHeightDp = (maxHeight - headerHeightDp).value.coerceAtLeast(260f)
                    val availGridWidth = (maxWidth - timeAxisWidth).coerceAtLeast(220.dp)
                    val colWidthDpFloat = if (state.weekViewMode == WeekViewMode.CLEAR) 114f else (availGridWidth.value / 7f)
                    val colWidth = colWidthDpFloat.dp
                    val totalGridWidth = colWidth * 7

                    // 进入全屏时，立刻以当前时刻红线为垂直中心（宽列模式同时居中今日列）
                    LaunchedEffect(Unit) {
                        val initYDp = WeekTimetableLayout.centeredScrollYDp(nowMinutes, viewportHeightDp)
                        vScrollState.scrollTo(with(density) { initYDp.dp.toPx().toInt() })
                        if (state.weekViewMode == WeekViewMode.CLEAR && todayColIdx >= 0) {
                            val initXDp = WeekTimetableLayout.centeredScrollXDp(todayColIdx, colWidthDpFloat, availGridWidth.value)
                            hScrollState.scrollTo(with(density) { initXDp.dp.toPx().toInt() })
                        }
                    }

                    // 点击「此刻」平滑回中
                    LaunchedEffect(recenterTick) {
                        if (recenterTick > 0) {
                            val freshNow = LocalTime.now()
                            nowTime = freshNow
                            val freshMin = freshNow.hour * 60 + freshNow.minute
                            val targetYDp = WeekTimetableLayout.centeredScrollYDp(freshMin, viewportHeightDp)
                            vScrollState.animateScrollTo(with(density) { targetYDp.dp.toPx().toInt() })
                            if (state.weekViewMode == WeekViewMode.CLEAR && todayColIdx >= 0) {
                                val targetXDp = WeekTimetableLayout.centeredScrollXDp(todayColIdx, colWidthDpFloat, availGridWidth.value)
                                hScrollState.animateScrollTo(with(density) { targetXDp.dp.toPx().toInt() })
                            }
                        }
                    }

                    // 点击星期表头或切回清晰模式时居中该列
                    LaunchedEffect(state.selectedDayOffset, state.weekViewMode) {
                        if (state.weekViewMode == WeekViewMode.CLEAR) {
                            val colIdx = dayOffsets.indexOf(state.selectedDayOffset).coerceAtLeast(0)
                            val targetXDp = WeekTimetableLayout.centeredScrollXDp(colIdx, colWidthDpFloat, availGridWidth.value)
                            hScrollState.animateScrollTo(with(density) { targetXDp.dp.toPx().toInt() })
                        }
                    }

                    Column(modifier = Modifier.fillMaxSize()) {
                        // 顶部固定星期与日期表头
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(headerHeightDp)
                                .background(AppColors.SubtleSurface.copy(alpha = 0.65f)),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .width(timeAxisWidth)
                                    .fillMaxHeight()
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
                                        val isSelected = offset == state.selectedDayOffset
                                        val dayCount = state.events.count { it.dayOffset == offset }

                                        Column(
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.Center,
                                            modifier = Modifier
                                                .width(colWidth)
                                                .fillMaxHeight()
                                                .clickable { onSelectDayOffset(offset) }
                                                .background(
                                                    when {
                                                        isToday -> AppColors.PrimarySoft
                                                        isSelected -> AppColors.SubtleSurface.copy(alpha = 0.7f)
                                                        else -> Color.Transparent
                                                    }
                                                )
                                        ) {
                                            Text(
                                                text = if (state.weekViewMode == WeekViewMode.FULL) {
                                                    nebulaWeekdayUltraShort(date.dayOfWeek)
                                                } else {
                                                    nebulaWeekdayShort(date.dayOfWeek)
                                                },
                                                fontSize = if (state.weekViewMode == WeekViewMode.FULL) 10.5.sp else 11.sp,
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
                                                        fontSize = if (state.weekViewMode == WeekViewMode.FULL) 11.sp else 12.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = if (isToday) AppColors.OnPrimary else AppColors.TextPrimary
                                                    )
                                                }
                                                if (dayCount > 0 && state.weekViewMode == WeekViewMode.CLEAR) {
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

                        // 纵横同步二维时间网格（占满全部剩余高度）
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth()
                                .verticalScroll(vScrollState)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(totalGridHeight)
                            ) {
                                // 左侧时间轴 + 当前时刻胶囊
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
                                            fontFamily = appearance.timeFontFamily,
                                            maxLines = 1,
                                            softWrap = false,
                                            color = AppColors.TextMuted,
                                            modifier = Modifier
                                                .offset(y = topOffset + 2.dp)
                                                .padding(horizontal = 4.dp)
                                        )
                                    }
                                    Surface(
                                        color = AppColors.NowRose,
                                        shape = RoundedCornerShape(4.dp),
                                        modifier = Modifier
                                            .offset(x = 3.dp, y = (nowY - 8.dp).coerceAtLeast(0.dp))
                                    ) {
                                        Text(
                                            text = "%02d:%02d".format(nowTime.hour, nowTime.minute),
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            fontFamily = appearance.timeFontFamily,
                                            maxLines = 1,
                                            softWrap = false,
                                            color = AppColors.OnPrimary,
                                            modifier = Modifier.padding(horizontal = 3.dp, vertical = 1.dp)
                                        )
                                    }
                                }

                                // 右侧 7 天网格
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
                                        if (todayColIdx >= 0) {
                                            Box(
                                                modifier = Modifier
                                                    .offset(x = colWidth * todayColIdx)
                                                    .width(colWidth)
                                                    .fillMaxHeight()
                                                    .background(AppColors.PrimarySoft.copy(alpha = 0.22f))
                                            )
                                        }

                                        for (h in WeekTimetableLayout.START_HOUR until WeekTimetableLayout.END_HOUR) {
                                            val y = hourHeightDp * (h - WeekTimetableLayout.START_HOUR)
                                            Box(
                                                modifier = Modifier
                                                    .offset(y = y)
                                                    .fillMaxWidth()
                                                    .height(0.6.dp)
                                                    .background(AppColors.CardBorder.copy(alpha = 0.75f))
                                            )
                                        }

                                        for (c in 0 until 7) {
                                            Box(
                                                modifier = Modifier
                                                    .offset(x = colWidth * c)
                                                    .width(0.6.dp)
                                                    .fillMaxHeight()
                                                    .background(AppColors.CardBorder.copy(alpha = 0.65f))
                                            )
                                        }

                                        dayOffsets.forEachIndexed { colIdx, dayOffset ->
                                            val dayEvents = state.events.filter { it.dayOffset == dayOffset }
                                            val positioned = WeekTimetableLayout.layoutDayBlocks(dayEvents)
                                            positioned.forEach { block ->
                                                NebulaTimetableBlock(
                                                    block = block,
                                                    colX = colWidth * colIdx,
                                                    colWidth = colWidth,
                                                    hourHeight = hourHeightDp,
                                                    compactMode = state.weekViewMode == WeekViewMode.FULL,
                                                    highlighted = state.highlightedId == block.event.id,
                                                    onClick = { detailEvent = block.event }
                                                )
                                            }
                                        }

                                        // 贯穿全周的当前时刻线
                                        Box(
                                            modifier = Modifier
                                                .offset(y = nowY)
                                                .fillMaxWidth()
                                                .height(1.2.dp)
                                                .background(AppColors.NowRose.copy(alpha = 0.5f))
                                        )
                                        if (todayColIdx >= 0) {
                                            Box(
                                                modifier = Modifier
                                                    .offset(x = colWidth * todayColIdx, y = nowY - 0.4.dp)
                                                    .width(colWidth)
                                                    .height(2.dp)
                                                    .background(AppColors.NowRose)
                                            )
                                            Box(
                                                modifier = Modifier
                                                    .offset(x = colWidth * todayColIdx - 4.dp, y = nowY - 3.5.dp)
                                                    .size(8.dp)
                                                    .clip(CircleShape)
                                                    .background(AppColors.NowRose)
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

    val activeDetail = detailEvent
    if (activeDetail != null) {
        EventDetailDialog(
            event = activeDetail,
            today = today,
            onDismiss = { detailEvent = null },
            onToggleDone = {
                onToggleEventDone(activeDetail.id)
                detailEvent = null
            },
            onAiReschedule = {
                val title = activeDetail.title
                detailEvent = null
                onPrefillAi("把「$title」改到")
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
        color = AppColors.SubtleSurface.copy(alpha = 0.85f),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder)
    ) {
        Row(modifier = Modifier.padding(2.dp)) {
            val options = listOf(WeekViewMode.CLEAR to "清晰", WeekViewMode.FULL to "全周")
            options.forEach { (optionMode, label) ->
                val selected = mode == optionMode
                Surface(
                    color = if (selected) AppColors.Primary.copy(alpha = 0.2f) else Color.Transparent,
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onSelect(optionMode) }
                ) {
                    Text(
                        text = label,
                        fontSize = 11.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) AppColors.Primary else AppColors.TextSecondary,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun NebulaTimetableBlock(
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
        evt.status == EventStatus.ENDED -> Triple(Color(0xFF171E36), AppColors.TextMuted, AppColors.TextSecondary)
        evt.status == EventStatus.ACTIVE -> Triple(Color(0xFF192B57), AppColors.Primary, AppColors.TextPrimary)
        evt.fromDesktop -> Triple(Color(0xFF14363A), AppColors.Success, AppColors.TextPrimary)
        evt.tag in listOf("重要", "高优") -> Triple(Color(0xFF362C22), AppColors.Warning, AppColors.TextPrimary)
        evt.tag in listOf("习惯", "复习") -> Triple(Color(0xFF242958), AppColors.PrimaryAccent, AppColors.TextPrimary)
        else -> Triple(Color(0xFF162952), AppColors.Primary, AppColors.TextPrimary)
    }

    val shape = RoundedCornerShape(if (compactMode) 6.dp else 9.dp)
    Surface(
        color = bgColor,
        shape = shape,
        border = if (highlighted) {
            BorderStroke(1.5.dp, AppColors.Primary)
        } else {
            BorderStroke(0.7.dp, accentColor.copy(alpha = 0.35f))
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
                        color = AppColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
fun EventDetailDialog(
    event: ScheduleItem,
    today: LocalDate,
    onDismiss: () -> Unit,
    onToggleDone: () -> Unit,
    onAiReschedule: () -> Unit
) {
    val evtDate = today.plusDays(event.dayOffset.toLong())
    val isEnded = event.status == EventStatus.ENDED
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = AppColors.CardSurface,
        titleContentColor = AppColors.TextPrimary,
        textContentColor = AppColors.TextSecondary,
        title = {
            Text(
                text = event.title,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextPrimary
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "${evtDate.monthValue}月${evtDate.dayOfMonth}日 ${nebulaWeekdayShort(evtDate.dayOfWeek)} · ${event.timeRangeText}",
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Medium,
                    color = AppColors.Primary
                )
                if (event.location.isNotEmpty()) {
                    Text(
                        text = "地点：${event.location}",
                        fontSize = 13.sp,
                        color = AppColors.TextSecondary
                    )
                }
                val statusLabel = when {
                    isEnded -> "已结束"
                    event.status == EventStatus.ACTIVE -> "进行中"
                    else -> event.tag.ifEmpty { "待开始" }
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
                onClick = onToggleDone,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (isEnded) AppColors.Primary else AppColors.Success,
                    contentColor = AppColors.OnPrimary
                )
            ) {
                Text(if (isEnded) "恢复待办" else "标为完成", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedButton(
                    onClick = onAiReschedule,
                    border = BorderStroke(1.dp, AppColors.CardBorderStrong)
                ) {
                    Text("AI 改期", fontSize = 13.sp, color = AppColors.PrimaryAccent)
                }
                TextButton(onClick = onDismiss) {
                    Text("关闭", fontSize = 13.sp, color = AppColors.TextSecondary)
                }
            }
        }
    )
}

internal fun nebulaWeekdayShort(dayOfWeek: DayOfWeek): String = when (dayOfWeek) {
    DayOfWeek.MONDAY -> "周一"
    DayOfWeek.TUESDAY -> "周二"
    DayOfWeek.WEDNESDAY -> "周三"
    DayOfWeek.THURSDAY -> "周四"
    DayOfWeek.FRIDAY -> "周五"
    DayOfWeek.SATURDAY -> "周六"
    DayOfWeek.SUNDAY -> "周日"
}

private fun nebulaWeekdayUltraShort(dayOfWeek: DayOfWeek): String = when (dayOfWeek) {
    DayOfWeek.MONDAY -> "一"
    DayOfWeek.TUESDAY -> "二"
    DayOfWeek.WEDNESDAY -> "三"
    DayOfWeek.THURSDAY -> "四"
    DayOfWeek.FRIDAY -> "五"
    DayOfWeek.SATURDAY -> "六"
    DayOfWeek.SUNDAY -> "日"
}
