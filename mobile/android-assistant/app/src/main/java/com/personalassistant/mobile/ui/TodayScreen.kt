package com.personalassistant.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.mobile.model.EventStatus
import com.personalassistant.mobile.model.ScheduleItem
import com.personalassistant.mobile.model.TodoItem
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.theme.AppColors
import com.personalassistant.mobile.viewmodel.MainUiState
import java.time.DayOfWeek
import java.time.LocalDate

@Composable
fun TodayScreen(
    state: MainUiState,
    onOpenPcBridge: () -> Unit,
    onToggleTomorrow: () -> Unit,
    onToggleTodo: (String) -> Unit,
    onToggleEventDone: (String) -> Unit,
    onPrefillAi: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val todayEvents = remember(state.events) {
        state.events.filter { it.dayOffset == 0 }.sortedBy { it.startMinute }
    }
    val tomorrowEvents = remember(state.events) {
        state.events.filter { it.dayOffset > 0 }.sortedWith(compareBy({ it.dayOffset }, { it.startMinute }))
    }
    val doneTodos = remember(state.todos) { state.todos.count { it.done } }
    val dateLabel = remember { formatTodayHeader() }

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
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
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

        item(key = "schedule-section") {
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
                            text = "今日日程",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary
                        )
                        val activeCount = todayEvents.count { it.status == EventStatus.ACTIVE }
                        Text(
                            text = if (activeCount > 0) "${todayEvents.size} 项 · 进行中 $activeCount" else "${todayEvents.size} 项",
                            fontSize = 12.sp,
                            color = AppColors.TextSecondary
                        )
                    }

                    if (tomorrowEvents.isNotEmpty()) {
                        Surface(
                            color = AppColors.CardSurface,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(1.dp, AppColors.CardBorder),
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .clickable(onClick = onToggleTomorrow)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Text(
                                    text = "明日已排 ${tomorrowEvents.size} 项",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = AppColors.Primary
                                )
                                Icon(
                                    imageVector = if (state.tomorrowExpanded) {
                                        Icons.Rounded.KeyboardArrowDown
                                    } else {
                                        Icons.Rounded.KeyboardArrowRight
                                    },
                                    contentDescription = null,
                                    tint = AppColors.Primary,
                                    modifier = Modifier.size(14.dp)
                                )
                            }
                        }
                    }
                }

                AnimatedVisibility(
                    visible = state.tomorrowExpanded && tomorrowEvents.isNotEmpty(),
                    enter = expandVertically(tween(200)) + fadeIn(tween(200)),
                    exit = shrinkVertically(tween(180)) + fadeOut(tween(150))
                ) {
                    Surface(
                        color = AppColors.PrimarySoft.copy(alpha = 0.55f),
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, AppColors.Primary.copy(alpha = 0.16f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 4.dp)
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            tomorrowEvents.forEach { evt ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${if (evt.dayOffset == 2) "后天" else "明天"} ${evt.timeRangeText} · ${evt.title}",
                                        fontSize = 12.sp,
                                        color = AppColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }
                }

                Surface(
                    color = AppColors.CardSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                        todayEvents.forEachIndexed { idx, event ->
                            TimelineEventRow(
                                event = event,
                                isLast = idx == todayEvents.lastIndex,
                                highlighted = state.highlightedId == event.id,
                                onToggleDone = { onToggleEventDone(event.id) },
                                onQuickReschedule = {
                                    onPrefillAi("把「${event.title}」改到明天")
                                }
                            )
                        }
                    }
                }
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
private fun TimelineEventRow(
    event: ScheduleItem,
    isLast: Boolean,
    highlighted: Boolean,
    onToggleDone: () -> Unit,
    onQuickReschedule: () -> Unit
) {
    val bgColor by animateColorAsState(
        targetValue = if (highlighted) AppColors.PrimarySoft else Color.Transparent,
        animationSpec = tween(320),
        label = "evt-bg"
    )
    val isEnded = event.status == EventStatus.ENDED
    val isActive = event.status == EventStatus.ACTIVE

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(bgColor)
            .clickable(onClick = onToggleDone)
            .padding(vertical = 5.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.Top
    ) {
        Text(
            text = event.timeRangeText,
            fontSize = 11.5.sp,
            fontFamily = FontFamily.Monospace,
            color = if (isActive) AppColors.Primary else AppColors.TextSecondary,
            fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier
                .width(86.dp)
                .padding(top = 2.dp)
        )

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .width(18.dp)
                .padding(top = 4.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(if (isActive) 9.dp else 7.dp)
                    .clip(CircleShape)
                    .background(
                        when {
                            isActive -> AppColors.Primary
                            isEnded -> AppColors.TextMuted.copy(alpha = 0.45f)
                            else -> Color.White
                        }
                    )
                    .then(
                        if (!isActive && !isEnded) {
                            Modifier.border(1.5.dp, AppColors.Primary, CircleShape)
                        } else {
                            Modifier
                        }
                    )
            )
            if (!isLast) {
                Box(
                    modifier = Modifier
                        .padding(top = 3.dp)
                        .width(1.dp)
                        .height(26.dp)
                        .background(AppColors.CardBorder)
                )
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .padding(start = 6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = event.title,
                    fontSize = 13.5.sp,
                    fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Medium,
                    color = if (isEnded) AppColors.TextMuted else AppColors.TextPrimary,
                    textDecoration = if (isEnded) TextDecoration.LineThrough else TextDecoration.None,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(6.dp))
                val pillBg = when {
                    isActive -> AppColors.PrimarySoft
                    event.fromDesktop -> AppColors.SuccessSoft
                    else -> AppColors.SubtleSurface
                }
                val pillFg = when {
                    isActive -> AppColors.Primary
                    event.fromDesktop -> AppColors.Success
                    else -> AppColors.TextSecondary
                }
                val pillLabel = if (isActive) "进行中" else event.tag.ifEmpty { "日程" }
                Surface(
                    color = pillBg,
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(onClick = onQuickReschedule)
                ) {
                    Text(
                        text = pillLabel,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = pillFg,
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                    )
                }
            }
            if (event.location.isNotEmpty()) {
                Text(
                    text = event.location,
                    fontSize = 11.5.sp,
                    color = AppColors.TextMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 1.dp)
                )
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

private fun formatTodayHeader(): String {
    val today = LocalDate.now()
    val weekStr = when (today.dayOfWeek) {
        DayOfWeek.MONDAY -> "周一"
        DayOfWeek.TUESDAY -> "周二"
        DayOfWeek.WEDNESDAY -> "周三"
        DayOfWeek.THURSDAY -> "周四"
        DayOfWeek.FRIDAY -> "周五"
        DayOfWeek.SATURDAY -> "周六"
        DayOfWeek.SUNDAY -> "周日"
    }
    return "${today.monthValue}月${today.dayOfMonth}日 · $weekStr"
}
