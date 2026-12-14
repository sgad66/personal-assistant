package com.personalassistant.mobile.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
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
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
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
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

private val STAR_POINTS = listOf(
    0.08f to 0.06f, 0.22f to 0.12f, 0.38f to 0.04f, 0.56f to 0.09f, 0.74f to 0.05f, 0.91f to 0.14f,
    0.14f to 0.24f, 0.45f to 0.21f, 0.67f to 0.28f, 0.86f to 0.31f, 0.05f to 0.42f, 0.31f to 0.48f,
    0.58f to 0.43f, 0.79f to 0.52f, 0.94f to 0.58f, 0.17f to 0.65f, 0.42f to 0.71f, 0.69f to 0.68f,
    0.88f to 0.78f, 0.11f to 0.84f, 0.34f to 0.91f, 0.61f to 0.87f, 0.82f to 0.94f
)

@Composable
fun NebulaBackdrop(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        drawRect(
            brush = Brush.verticalGradient(
                colors = listOf(AppColors.BgDeep, AppColors.BgCanvas, AppColors.BgDeep)
            )
        )
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color(0x28354690), Color(0x0F1C2758), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.16f),
                radius = size.width * 0.78f
            ),
            center = Offset(size.width * 0.5f, size.height * 0.16f),
            radius = size.width * 0.78f
        )
        STAR_POINTS.forEachIndexed { idx, (rx, ry) ->
            val r = if (idx % 4 == 0) 1.5f else 1.0f
            val alpha = if (idx % 3 == 0) 0.48f else 0.26f
            drawCircle(
                color = Color(0xFFDCE6FF).copy(alpha = alpha),
                radius = r,
                center = Offset(size.width * rx, size.height * ry)
            )
        }
    }
}

@Composable
fun TodayScreen(
    state: MainUiState,
    onOpenFullWeek: () -> Unit,
    onOpenPcBridge: () -> Unit,
    onToggleTodo: (String) -> Unit,
    onToggleEventDone: (String) -> Unit,
    onPrefillAi: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val today = remember { LocalDate.now() }
    val todayEvents = remember(state.events) {
        state.events.filter { it.dayOffset == 0 }.sortedBy { it.startMinute }
    }
    val doneTodos = remember(state.todos) { state.todos.count { it.done } }
    val dateLabel = remember(today) { "${today.monthValue}月${today.dayOfMonth}日 · ${nebulaWeekdayShort(today.dayOfWeek)}" }
    var detailEvent by remember { mutableStateOf<ScheduleItem?>(null) }

    var nowTime by remember { mutableStateOf(LocalTime.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000L)
            nowTime = LocalTime.now()
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 92.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // 顶部栏：左上角「全周」切换按钮 + 日期星期 + 右上角「电脑互联」
        item(key = "header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = AppColors.CardSurface.copy(alpha = 0.85f),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorderStrong),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(onClick = onOpenFullWeek)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DateRange,
                            contentDescription = "查看全周日程表",
                            tint = AppColors.Primary,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = "全周",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextPrimary
                        )
                    }
                }

                Text(
                    text = dateLabel,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary
                )

                PcBridgeChip(
                    status = state.wanStatus,
                    peerCount = state.wanPeers.size,
                    unreadCount = state.unreadPcCount,
                    onClick = onOpenPcBridge
                )
            }
        }

        // 朴素版「今日星轨」紧凑核心区
        item(key = "nebula-orbit") {
            NebulaOrbitHeader(
                nowTime = nowTime,
                todayEvents = todayEvents,
                undoneTodos = state.todos.count { !it.done }
            )
        }

        // AI 当日摘要条
        item(key = "summary") {
            Surface(
                color = AppColors.CardSurface.copy(alpha = 0.78f),
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, AppColors.CardBorder),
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
                        tint = AppColors.PrimaryAccent,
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

        // 今日日程时间轴卡片
        item(key = "today-schedule") {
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
                    Text(
                        text = "全周 ${state.events.size} 项 ›",
                        fontSize = 11.5.sp,
                        color = AppColors.Primary,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onOpenFullWeek)
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }

                Surface(
                    color = AppColors.CardSurface.copy(alpha = 0.84f),
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, AppColors.CardBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                        if (todayEvents.isEmpty()) {
                            Text(
                                text = "今日暂无日程安排，点击下方按钮或右上角「全周」规划。",
                                fontSize = 12.5.sp,
                                color = AppColors.TextMuted,
                                modifier = Modifier.padding(vertical = 10.dp, horizontal = 4.dp)
                            )
                        } else {
                            todayEvents.forEachIndexed { idx, evt ->
                                NebulaTimelineEventRow(
                                    event = evt,
                                    isLast = idx == todayEvents.lastIndex,
                                    highlighted = state.highlightedId == evt.id,
                                    onClick = { detailEvent = evt }
                                )
                            }
                        }
                    }
                }
            }
        }

        // 待办清单卡片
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
                    color = AppColors.CardSurface.copy(alpha = 0.84f),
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
private fun NebulaOrbitHeader(
    nowTime: LocalTime,
    todayEvents: List<ScheduleItem>,
    undoneTodos: Int
) {
    val activeEvt = todayEvents.firstOrNull { it.status == EventStatus.ACTIVE }
    val nextEvt = todayEvents.firstOrNull { it.status == EventStatus.UPCOMING }
    val subtitle = when {
        activeEvt != null -> "当前 · ${activeEvt.title}"
        nextEvt != null -> "下一站 ${ScheduleItem.formatMinute(nextEvt.startMinute)} · ${nextEvt.title}"
        else -> "今日剩余 ${todayEvents.count { it.status != EventStatus.ENDED }} 项安排 · 待办 $undoneTodos 项"
    }

    Surface(
        color = AppColors.CardSurface.copy(alpha = 0.56f),
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, AppColors.CardBorder),
        modifier = Modifier
            .fillMaxWidth()
            .height(98.dp)
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.fillMaxSize()
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val padX = size.width * 0.09f
                val padY = size.height * 0.14f
                val ovalW = size.width - padX * 2f
                val ovalH = size.height - padY * 2f
                drawOval(
                    color = Color(0x28CEE0FF),
                    topLeft = Offset(padX, padY),
                    size = Size(ovalW, ovalH),
                    style = Stroke(width = 1.2f)
                )

                val cx = size.width / 2f
                val cy = size.height / 2f
                val rx = ovalW / 2f
                val ry = ovalH / 2f

                // 在轨道上按时刻分布今日事件行星点
                todayEvents.forEach { evt ->
                    val ratio = ((evt.startMinute - 420) / 960f).coerceIn(0f, 1f)
                    val angle = (-PI * 0.85 + ratio * PI * 1.7)
                    val px = cx + (rx * cos(angle)).toFloat()
                    val py = cy + (ry * sin(angle)).toFloat()
                    val dotColor = when (evt.status) {
                        EventStatus.ENDED -> AppColors.TextMuted
                        EventStatus.ACTIVE -> AppColors.Primary
                        EventStatus.UPCOMING -> AppColors.PrimaryAccent
                    }
                    if (evt.status == EventStatus.ACTIVE) {
                        drawCircle(color = AppColors.Primary.copy(alpha = 0.28f), radius = 8.5f, center = Offset(px, py))
                    }
                    drawCircle(color = dotColor, radius = if (evt.status == EventStatus.ACTIVE) 4.8f else 3.6f, center = Offset(px, py))
                }

                // 当前时刻光点
                val nowMin = nowTime.hour * 60 + nowTime.minute
                val nowRatio = ((nowMin - 420) / 960f).coerceIn(0f, 1f)
                val nowAngle = (-PI * 0.85 + nowRatio * PI * 1.7)
                val nx = cx + (rx * cos(nowAngle)).toFloat()
                val ny = cy + (ry * sin(nowAngle)).toFloat()
                drawCircle(color = AppColors.NowRose.copy(alpha = 0.3f), radius = 7.5f, center = Offset(nx, ny))
                drawCircle(color = AppColors.NowRose, radius = 4f, center = Offset(nx, ny))
            }

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp),
                modifier = Modifier.padding(horizontal = 24.dp)
            ) {
                Text(
                    text = "%02d:%02d".format(nowTime.hour, nowTime.minute),
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Light,
                    fontFamily = FontFamily.Monospace,
                    color = AppColors.TextPrimary
                )
                Text(
                    text = subtitle,
                    fontSize = 11.5.sp,
                    color = AppColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun NebulaTimelineEventRow(
    event: ScheduleItem,
    isLast: Boolean,
    highlighted: Boolean,
    onClick: () -> Unit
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
            .clickable(onClick = onClick)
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
                            isEnded -> AppColors.TextMuted.copy(alpha = 0.5f)
                            else -> AppColors.CardSurface
                        }
                    )
                    .then(
                        if (!isActive && !isEnded) {
                            Modifier.border(1.5.dp, AppColors.PrimaryAccent, CircleShape)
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
                Surface(color = pillBg, shape = RoundedCornerShape(999.dp)) {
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
private fun PcBridgeChip(
    status: WanStatus,
    peerCount: Int,
    unreadCount: Int,
    onClick: () -> Unit
) {
    val dotColor = when (status) {
        WanStatus.CONNECTED -> if (peerCount > 0) AppColors.Success else AppColors.Primary
        WanStatus.CONNECTING, WanStatus.RECONNECTING -> AppColors.Warning
        WanStatus.ERROR -> AppColors.NowRose
        WanStatus.DISABLED -> AppColors.TextMuted
    }
    val label = when {
        status == WanStatus.CONNECTED && peerCount > 0 -> "电脑在线"
        status == WanStatus.CONNECTED -> "跨网就绪"
        status == WanStatus.CONNECTING || status == WanStatus.RECONNECTING -> "连接中"
        else -> "电脑互联"
    }

    Surface(
        color = AppColors.CardSurface.copy(alpha = 0.85f),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, AppColors.CardBorderStrong),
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
                        color = AppColors.OnPrimary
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
                    .background(if (todo.done) AppColors.Success else Color.Transparent)
                    .border(
                        width = 1.5.dp,
                        color = if (todo.done) AppColors.Success else AppColors.TextMuted,
                        shape = RoundedCornerShape(6.dp)
                    )
            ) {
                if (todo.done) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = AppColors.OnPrimary,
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
