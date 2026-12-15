package com.personalassistant.mobile.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.personalassistant.mobile.capture.*
import com.personalassistant.mobile.ui.theme.AppColors
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatMonitorCard(book: CaptureBook, controller: CaptureController, onDay: (Int) -> Unit) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    var granted by remember { mutableStateOf(CaptureConnection.granted(context)) }
    LifecycleResumeEffect(Unit) {
        granted = CaptureConnection.granted(context)
        onPauseOrDispose {}
    }
    val active = book.rules.wechat || book.rules.qq
    val waiting = book.entries.count { it.state == CaptureState.REVIEW }
    Surface(
        modifier = Modifier.fillMaxWidth(), color = AppColors.CardSurface, shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, if (book.unread) AppColors.Primary else AppColors.CardBorder),
        onClick = { controller.markRead(); open = true }
    ) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(Icons.Rounded.Forum, null, tint = if (active && granted) AppColors.Success else AppColors.Primary)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("微信与 QQ 日程", color = AppColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                val status = when {
                    !active -> "选择联系人，从通知中提取安排"
                    !granted -> "等待授予通知使用权"
                    else -> listOfNotNull(if (book.rules.wechat) "微信" else null, if (book.rules.qq) "QQ" else null,
                        book.rules.mode.label, if (book.rules.autoAdd) "自动排程" else "逐条确认").joinToString(" · ")
                }
                Text(status, color = AppColors.TextSecondary, fontSize = 12.sp)
            }
            if (waiting > 0) Text("$waiting 待确认", color = AppColors.Warning, fontSize = 12.sp)
            Icon(Icons.Rounded.ChevronRight, "查看消息日程", tint = AppColors.TextSecondary)
        }
    }
    if (!open) return
    var edit by remember { mutableStateOf<CaptureEntry?>(null) }
    var settings by remember { mutableStateOf(!active || !granted) }
    var config by remember(book.rules) { mutableStateOf(book.rules) }
    var removing by remember { mutableStateOf<CaptureEntry?>(null) }
    LaunchedEffect(book.unread) { if (book.unread) controller.markRead() }
    ModalBottomSheet(onDismissRequest = { open = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = AppColors.BgCanvas, contentColor = AppColors.TextPrimary) {
        LazyColumn(
            Modifier.fillMaxWidth().imePadding(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("微信与 QQ 日程", Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 20.sp)
                    TextButton(onClick = { settings = !settings }) { Text(if (settings) "收起规则" else "监听设置") }
                }
                Text(book.notice.ifBlank { "只处理开启后收到的新通知" }, fontSize = 12.sp, color = AppColors.TextSecondary)
            }
            if (settings) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("安卓会授予读取通知的权限。时屿只处理你勾选的应用，聊天记录和隐藏正文无法读取。",
                            color = AppColors.TextSecondary, fontSize = 13.sp)
                        OutlinedButton(onClick = {
                            runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
                                .onFailure { Toast.makeText(context, "请在系统设置中搜索“通知使用权”", Toast.LENGTH_LONG).show() }
                        }) { Text(if (granted) "已授权 · 管理通知使用权" else "去授予通知使用权") }
                        CaptureToggle("微信", config.wechat) { config = config.copy(wechat = it) }
                        CaptureToggle("QQ", config.qq) { config = config.copy(qq = it) }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            SenderMode.entries.forEach { mode ->
                                FilterChip(selected = mode == config.mode, onClick = { config = config.copy(mode = mode) },
                                    label = { Text(mode.label, fontSize = 13.sp) })
                            }
                        }
                        if (config.mode != SenderMode.ALL) {
                            OutlinedTextField(value = config.names, onValueChange = { config = config.copy(names = it.take(1200)) },
                                label = { Text("通知中显示的发送人") }, placeholder = { Text("用逗号或换行分隔") },
                                maxLines = 4, modifier = Modifier.fillMaxWidth())
                        }
                        Text("按通知显示名完整匹配。同名可能误认，群聊优先使用发送人字段。无法辨认时跳过。",
                            fontSize = 12.sp, color = AppColors.TextSecondary)
                        CaptureToggle("自动加入明确、无冲突的安排", config.autoAdd) { config = config.copy(autoAdd = it) }
                        CaptureToggle("连接时使用电脑助手", config.desktop) { config = config.copy(desktop = it) }
                        Text(if (config.desktop) "匹配后的正文会先遮盖常见敏感字段，再发给配对电脑。按电脑隐私设置可能使用第三方 API 并产生费用。断联时在手机解析。"
                            else "仅在手机使用电脑端同一套离线解析规则。", fontSize = 12.sp, color = AppColors.TextSecondary)
                        val enabled = config.wechat || config.qq
                        Button(onClick = {
                            controller.saveRules(config)
                            settings = false
                        }, enabled = !enabled || (granted && (config.mode == SenderMode.ALL || config.senders.isNotEmpty())),
                            modifier = Modifier.fillMaxWidth()) {
                            Text(if (enabled) "保存并开启监听" else "保存并关闭监听")
                        }
                        if (active) TextButton(onClick = {
                            controller.saveRules(book.rules.copy(wechat = false, qq = false))
                            settings = false
                        }) { Text("立即停用两个来源", color = AppColors.NowRose) }
                    }
                }
            }
            item {
                Text("最近处理", fontWeight = FontWeight.SemiBold)
                if (book.entries.isEmpty()) Text("有安排时会在这里显示。不会保存通知原文。", color = AppColors.TextSecondary, fontSize = 13.sp)
            }
            items(book.visible(), key = { it.id }) { entry ->
                CaptureRow(entry, onReview = { edit = entry }, onRemove = {
                    if (entry.state == CaptureState.ADDED) removing = entry else controller.dismiss(entry.id)
                }, onView = {
                    entry.schedule(System.currentTimeMillis())?.let { open = false; onDay(it.dayOffset) }
                })
            }
        }
    }
    removing?.let { entry ->
        AlertDialog(onDismissRequest = { removing = null }, title = { Text("从日程移除？") },
            text = { Text(entry.draft.title) }, confirmButton = {
                TextButton(onClick = { controller.dismiss(entry.id); removing = null }) { Text("移除") }
            }, dismissButton = { TextButton(onClick = { removing = null }) { Text("保留") } })
    }
    edit?.let { entry ->
        CaptureEditor(entry, controller, onCancel = { edit = null }, onSaved = { edit = null })
    }
}

@Composable
internal fun CaptureToggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onChange(!checked) }, verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), fontSize = 14.sp)
        Switch(checked, onCheckedChange = onChange)
    }
}

private val timeLabel = DateTimeFormatter.ofPattern("MM月dd日 HH:mm")
private val clockLabel = DateTimeFormatter.ofPattern("HH:mm")
private fun Long.toLocal() = Instant.ofEpochMilli(this).atZone(ZoneId.systemDefault()).toLocalDateTime()

@Composable
internal fun CaptureRow(entry: CaptureEntry, onReview: () -> Unit, onRemove: (() -> Unit)?, onView: () -> Unit) {
    val draft = entry.draft
    val added = entry.state == CaptureState.ADDED
    Surface(color = AppColors.CardSurface, shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(entry.source + " · " + entry.engine, fontSize = 12.sp, color = AppColors.TextSecondary)
            Text(draft.title, color = AppColors.TextPrimary, fontWeight = FontWeight.SemiBold)
            val start = draft.startAt?.toLocal()
            val end = draft.endAt?.toLocal()
            Text(listOfNotNull(start?.format(timeLabel)?.let { a -> a + (end?.let {
                " – " + it.format(if (it.toLocalDate() == start.toLocalDate()) clockLabel else timeLabel)
            } ?: "") }, draft.location.takeIf { it.isNotBlank() }).joinToString(" · ").ifBlank { "时间待定" },
                fontSize = 13.sp, color = AppColors.TextSecondary)
            Text(if (added) "已加入日程" else entry.reason.ifBlank { "待确认" }, fontSize = 13.sp,
                color = if (added) AppColors.Success else AppColors.Warning)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                if (onRemove != null) TextButton(onClick = onRemove) { Text(if (added) "移除" else "忽略", color = AppColors.TextSecondary) }
                if (added) TextButton(onClick = onView) { Text("查看日程") }
                if (entry.state == CaptureState.REVIEW) TextButton(onClick = onReview) { Text("核对并加入") }
            }
        }
    }
}

@Composable
internal fun CaptureEditor(entry: CaptureEntry, controller: CaptureController, onCancel: () -> Unit, onSaved: (CaptureEntry) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val draft = entry.draft
    var title by remember { mutableStateOf(draft.title) }
    var location by remember { mutableStateOf(draft.location) }
    val initial = remember { draft.startAt?.toLocal() ?: LocalDateTime.now().plusHours(1).withMinute(0) }
    var date by remember { mutableStateOf(initial.toLocalDate()) }
    var start by remember { mutableStateOf(initial.toLocalTime().withSecond(0).withNano(0)) }
    var end by remember { mutableStateOf(draft.endAt?.toLocal()?.toLocalTime() ?: start.plusHours(1)) }
    var hint by remember { mutableStateOf(entry.reason) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest = { if (!busy) onCancel() }, title = { Text("核对日程") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(title, { title = it.take(50) }, label = { Text("事项") })
                OutlinedTextField(location, { location = it.take(100) }, label = { Text("地点（选填）") })
                OutlinedButton(onClick = {
                    DatePickerDialog(context, { _, y, m, d -> date = java.time.LocalDate.of(y, m + 1, d) },
                        date.year, date.monthValue - 1, date.dayOfMonth).show()
                }) { Text(date.toString()) }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = {
                        TimePickerDialog(context, { _, h, m -> start = java.time.LocalTime.of(h, m) }, start.hour, start.minute, true).show()
                    }) { Text(start.format(clockLabel)) }
                    Text("至")
                    OutlinedButton(onClick = {
                        TimePickerDialog(context, { _, h, m -> end = java.time.LocalTime.of(h, m) }, end.hour, end.minute, true).show()
                    }) { Text(end.format(clockLabel)) }
                }
                if (hint.isNotBlank()) Text(hint, color = AppColors.Warning, fontSize = 13.sp)
            }
        },
        dismissButton = { TextButton(onClick = onCancel, enabled = !busy) { Text("返回") } },
        confirmButton = {
            Button(enabled = title.isNotBlank() && !busy, onClick = {
                busy = true
                scope.launch {
                    val zone = ZoneId.systemDefault()
                    val updated = entry.copy(draft = draft.copy(title = title.trim(), location = location.trim(),
                        startAt = date.atTime(start).atZone(zone).toInstant().toEpochMilli(),
                        endAt = date.atTime(end).atZone(zone).toInstant().toEpochMilli()))
                    runCatching { controller.confirm(updated) }.onSuccess { result ->
                        if (result.state == CaptureState.ADDED) onSaved(result) else hint = result.reason
                    }.onFailure { hint = "保存失败，请重试" }
                    busy = false
                }
            }) { Text("加入日程") }
        })
}
