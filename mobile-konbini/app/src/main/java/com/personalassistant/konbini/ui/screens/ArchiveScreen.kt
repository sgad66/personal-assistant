package com.personalassistant.konbini.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalassistant.konbini.data.ReceiptFormatter
import com.personalassistant.konbini.data.ScheduleEventDto
import com.personalassistant.konbini.tactile.LocalKonbiniFeedback
import com.personalassistant.konbini.ui.ArchiveSubTab
import com.personalassistant.konbini.ui.KonbiniUiState
import com.personalassistant.konbini.ui.components.ThermalReceiptCard
import com.personalassistant.konbini.ui.theme.KonbiniColors
import com.personalassistant.konbini.ui.theme.pixelBevel
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@Composable
fun ArchiveScreen(
    state: KonbiniUiState,
    onSelectSubTab: (ArchiveSubTab) -> Unit,
    onQueryChange: (String) -> Unit,
    onReprint: (String) -> Unit,
    onDeleteReceipt: (String) -> Unit,
    onCreateQuickSchedule: (String, Long, Long, String?) -> Unit,
    onCancelEvent: (ScheduleEventDto) -> Unit,
    modifier: Modifier = Modifier
) {
    val feedback = LocalKonbiniFeedback.current
    var showAddSchedule by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 10.dp)
    ) {
        // Sub-tab switcher: Receipts Box vs Thermal Schedule Roll
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .pixelBevel(background = KonbiniColors.RegisterDark, borderWidth = 2.dp)
                .padding(6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            ArchiveSubTab.entries.forEach { sub ->
                val active = state.archiveSubTab == sub
                val count = if (sub == ArchiveSubTab.RECEIPTS) state.archivedReceipts.size else state.allEvents.size
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .pixelBevel(
                            background = if (active) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterFace,
                            highlight = if (active) KonbiniColors.WarmLamp else KonbiniColors.RegisterHighlight,
                            borderWidth = 1.5.dp
                        )
                        .clickable {
                            feedback.keyClick()
                            onSelectSubTab(sub)
                        }
                        .padding(vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "${sub.label} ($count)",
                        color = if (active) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 12.sp
                    )
                }
            }
        }

        Spacer(Modifier.height(8.dp))

        if (state.archiveSubTab == ArchiveSubTab.RECEIPTS) {
            ReceiptArchiveBody(
                state = state,
                onQueryChange = onQueryChange,
                onReprint = onReprint,
                onDeleteReceipt = onDeleteReceipt
            )
        } else {
            ScheduleRollBody(
                events = state.allEvents,
                isOnline = state.isOnline,
                onOpenAdd = {
                    feedback.keyClick()
                    showAddSchedule = true
                },
                onCancelEvent = onCancelEvent
            )
        }
    }

    if (showAddSchedule) {
        QuickScheduleDialog(
            onDismiss = { showAddSchedule = false },
            onConfirm = { title, startAt, endAt, location ->
                showAddSchedule = false
                onCreateQuickSchedule(title, startAt, endAt, location)
            }
        )
    }
}

@Composable
private fun ReceiptArchiveBody(
    state: KonbiniUiState,
    onQueryChange: (String) -> Unit,
    onReprint: (String) -> Unit,
    onDeleteReceipt: (String) -> Unit
) {
    val feedback = LocalKonbiniFeedback.current
    val archived = state.archivedReceipts
    val filtered = remember(archived, state.archiveQuery) {
        ReceiptFormatter.filterReceiptsByQuery(archived, state.archiveQuery)
    }
    val allTags = remember(archived) {
        archived.flatMap { it.tags }.distinct().take(12)
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Barcode & tag search strip
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(KonbiniColors.LcdBg, RectangleShape)
                .border(2.dp, KonbiniColors.RegisterBorder, RectangleShape)
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "|||",
                color = KonbiniColors.ShelfWarmGlow,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 12.sp
            )
            Spacer(Modifier.width(8.dp))
            BasicTextField(
                value = state.archiveQuery,
                onValueChange = onQueryChange,
                singleLine = true,
                textStyle = TextStyle(
                    color = KonbiniColors.LcdText,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp
                ),
                cursorBrush = SolidColor(KonbiniColors.ShelfWarmGlow),
                decorationBox = { inner ->
                    if (state.archiveQuery.isEmpty()) {
                        Text(
                            text = "按条码 KBN-... / #标签 / 关键词检索小票",
                            color = KonbiniColors.LcdText.copy(alpha = 0.42f),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.5.sp
                        )
                    }
                    inner()
                },
                modifier = Modifier.weight(1f)
            )
            if (state.archiveQuery.isNotEmpty()) {
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "清空",
                    color = KonbiniColors.StampCoral,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp,
                    modifier = Modifier.clickable {
                        feedback.keyClick()
                        onQueryChange("")
                    }
                )
            }
        }

        if (allTags.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                allTags.forEach { tag ->
                    val selected = state.archiveQuery.equals(tag, ignoreCase = true)
                    Text(
                        text = "#$tag",
                        color = if (selected) KonbiniColors.InkCharcoal else KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp,
                        modifier = Modifier
                            .background(
                                if (selected) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterFace,
                                RectangleShape
                            )
                            .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                            .clickable {
                                feedback.keyClick()
                                onQueryChange(if (selected) "" else tag)
                            }
                            .padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }
        }

        Spacer(Modifier.height(8.dp))

        if (filtered.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .pixelBevel(background = KonbiniColors.RegisterDark.copy(alpha = 0.88f))
                        .padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = if (archived.isEmpty()) "票据箱还是空的" else "没有匹配的小票",
                        color = KonbiniColors.WarmLamp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.5.sp
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = if (archived.isEmpty()) {
                            "回到「收银台」，左右滑动任意小票撕下，即可按条码和标签收纳到这里。"
                        } else {
                            "换一个条码编号、#标签 或清空搜索框试试。"
                        },
                        color = KonbiniColors.TextSub,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.5.sp,
                        lineHeight = 18.sp
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 14.dp, start = 4.dp, end = 4.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(items = filtered, key = { it.receiptId }) { receipt ->
                    Column(modifier = Modifier.fillMaxWidth()) {
                        ThermalReceiptCard(
                            receipt = receipt,
                            animatePrint = false,
                            tearable = false,
                            onTagClick = { tag -> onQueryChange(tag) }
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(KonbiniColors.RegisterDark, RectangleShape)
                                .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "已归档 · ${receipt.barcodeCode}",
                                color = KonbiniColors.TextSub,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 10.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "↺ 重新出纸",
                                    color = KonbiniColors.LcdText,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp,
                                    modifier = Modifier
                                        .border(1.dp, KonbiniColors.LcdText.copy(alpha = 0.5f), RectangleShape)
                                        .clickable {
                                            feedback.scanBeep()
                                            onReprint(receipt.receiptId)
                                        }
                                        .padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                                Text(
                                    text = "删除",
                                    color = KonbiniColors.StampCoral,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp,
                                    modifier = Modifier
                                        .border(1.dp, KonbiniColors.StampCoral.copy(alpha = 0.6f), RectangleShape)
                                        .clickable {
                                            feedback.keyClick()
                                            onDeleteReceipt(receipt.receiptId)
                                        }
                                        .padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ScheduleRollBody(
    events: List<ScheduleEventDto>,
    isOnline: Boolean,
    onOpenAdd: () -> Unit,
    onCancelEvent: (ScheduleEventDto) -> Unit
) {
    val feedback = LocalKonbiniFeedback.current
    val dayFmt = remember { SimpleDateFormat("M月d日 EEEE", Locale.CHINA) }
    val hmFmt = remember { SimpleDateFormat("HH:mm", Locale.US) }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .pixelBevel(background = KonbiniColors.RegisterFace, borderWidth = 2.dp)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "热敏日程卷 · 24H 排班表",
                    color = KonbiniColors.WarmLamp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 12.5.sp
                )
                Text(
                    text = if (isOnline) "已与电脑端日程双向联动" else "离线本机日程 · 联机后自动同步",
                    color = KonbiniColors.TextSub,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.sp
                )
            }
            Box(
                modifier = Modifier
                    .pixelBevel(
                        background = KonbiniColors.ScanOrange,
                        highlight = Color(0xFFFFB088),
                        shadow = Color(0xFF9C3014),
                        borderWidth = 1.5.dp
                    )
                    .clickable { onOpenAdd() }
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                Text(
                    text = "+ 补记",
                    color = Color.White,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 11.5.sp
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        if (events.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(KonbiniColors.PaperCream, RectangleShape)
                        .border(2.dp, KonbiniColors.PaperRule, RectangleShape)
                        .padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = "=== 今日日程卷为空 ===",
                        color = KonbiniColors.InkCharcoal,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 13.sp
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = "在收银台输入「明天下午3点开会」或点击右上角「+ 补记」，即刻打印入卷。",
                        color = KonbiniColors.InkSub,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.5.sp,
                        lineHeight = 18.sp
                    )
                }
            }
        } else {
            val grouped = remember(events) {
                events.groupBy { dayFmt.format(Date(it.startAt)) }
            }
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .background(KonbiniColors.PaperCream, RectangleShape)
                    .border(2.dp, KonbiniColors.PaperRule, RectangleShape),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                item(key = "roll_head") {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "★ 24H 日程出货清单 ★",
                            color = KonbiniColors.InkCharcoal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 13.5.sp
                        )
                        Text(
                            text = "--------------------------------",
                            color = KonbiniColors.PaperRule,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                }

                grouped.forEach { (dayLabel, dayEvents) ->
                    item(key = "day_$dayLabel") {
                        Text(
                            text = "▸ $dayLabel",
                            color = KonbiniColors.StampCoral,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(top = 4.dp)
                        )
                    }
                    items(items = dayEvents, key = { it.eventId }) { ev ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(KonbiniColors.PaperEdge.copy(alpha = 0.55f), RectangleShape)
                                .border(1.dp, KonbiniColors.PaperRule, RectangleShape)
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = "${hmFmt.format(Date(ev.startAt))}-${hmFmt.format(Date(ev.endAt))}",
                                        color = KonbiniColors.InkSub,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 11.sp
                                    )
                                    if (ev.hasConflict) {
                                        Spacer(Modifier.width(6.dp))
                                        Text(
                                            text = "【冲突】",
                                            color = KonbiniColors.StampCoral,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 10.sp
                                        )
                                    }
                                }
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = ev.title,
                                    color = KonbiniColors.InkCharcoal,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                if (!ev.location.isNullOrBlank()) {
                                    Text(
                                        text = "@ ${ev.location}",
                                        color = KonbiniColors.InkSub,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 10.5.sp
                                    )
                                }
                            }
                            Text(
                                text = "取消",
                                color = KonbiniColors.StampCoral,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp,
                                modifier = Modifier
                                    .border(1.dp, KonbiniColors.StampCoral, RectangleShape)
                                    .clickable {
                                        feedback.keyClick()
                                        onCancelEvent(ev)
                                    }
                                    .padding(horizontal = 7.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickScheduleDialog(
    onDismiss: () -> Unit,
    onConfirm: (String, Long, Long, String?) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var hourText by remember { mutableStateOf("15") }
    var minuteText by remember { mutableStateOf("00") }
    var isTomorrow by remember { mutableStateOf(false) }
    var location by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = KonbiniColors.RegisterFace,
        titleContentColor = KonbiniColors.WarmLamp,
        textContentColor = KonbiniColors.TextPrimary,
        title = {
            Text(
                text = "补记一条日程",
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 15.sp
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PixelDialogField(
                    label = "事项标题",
                    value = title,
                    placeholder = "例如：周五项目评审",
                    onValueChange = { title = it }
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .background(
                                if (!isTomorrow) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterDark,
                                RectangleShape
                            )
                            .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                            .clickable { isTomorrow = false }
                            .padding(vertical = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "今天",
                            color = if (!isTomorrow) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .background(
                                if (isTomorrow) KonbiniColors.ShelfWarmGlow else KonbiniColors.RegisterDark,
                                RectangleShape
                            )
                            .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                            .clickable { isTomorrow = true }
                            .padding(vertical = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "明天",
                            color = if (isTomorrow) KonbiniColors.InkCharcoal else KonbiniColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(modifier = Modifier.weight(1f)) {
                        PixelDialogField(
                            label = "小时 (0-23)",
                            value = hourText,
                            placeholder = "15",
                            onValueChange = { hourText = it.filter(Char::isDigit).take(2) }
                        )
                    }
                    Box(modifier = Modifier.weight(1f)) {
                        PixelDialogField(
                            label = "分钟 (0-59)",
                            value = minuteText,
                            placeholder = "00",
                            onValueChange = { minuteText = it.filter(Char::isDigit).take(2) }
                        )
                    }
                }
                PixelDialogField(
                    label = "地点（可选）",
                    value = location,
                    placeholder = "会议室 / 线上",
                    onValueChange = { location = it }
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    val h = (hourText.toIntOrNull() ?: 15).coerceIn(0, 23)
                    val m = (minuteText.toIntOrNull() ?: 0).coerceIn(0, 59)
                    val cal = Calendar.getInstance().apply {
                        if (isTomorrow) add(Calendar.DAY_OF_YEAR, 1)
                        set(Calendar.HOUR_OF_DAY, h)
                        set(Calendar.MINUTE, m)
                        set(Calendar.SECOND, 0)
                        set(Calendar.MILLISECOND, 0)
                    }
                    val startAt = cal.timeInMillis
                    onConfirm(title, startAt, startAt + 60 * 60_000L, location)
                },
                enabled = title.isNotBlank()
            ) {
                Text("写入日程", color = KonbiniColors.ShelfWarmGlow, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("取消", color = KonbiniColors.TextSub, fontFamily = FontFamily.Monospace)
            }
        }
    )
}

@Composable
private fun PixelDialogField(
    label: String,
    value: String,
    placeholder: String,
    onValueChange: (String) -> Unit
) {
    Column {
        Text(
            text = label,
            color = KonbiniColors.TextSub,
            fontFamily = FontFamily.Monospace,
            fontSize = 10.5.sp
        )
        Spacer(Modifier.height(3.dp))
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = TextStyle(
                color = KonbiniColors.LcdText,
                fontFamily = FontFamily.Monospace,
                fontSize = 13.sp
            ),
            cursorBrush = SolidColor(KonbiniColors.ShelfWarmGlow),
            decorationBox = { inner ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(KonbiniColors.LcdBg, RectangleShape)
                        .border(1.dp, KonbiniColors.RegisterBorder, RectangleShape)
                        .padding(horizontal = 8.dp, vertical = 7.dp)
                ) {
                    if (value.isEmpty()) {
                        Text(
                            text = placeholder,
                            color = KonbiniColors.LcdText.copy(alpha = 0.38f),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp
                        )
                    }
                    inner()
                }
            }
        )
    }
}
