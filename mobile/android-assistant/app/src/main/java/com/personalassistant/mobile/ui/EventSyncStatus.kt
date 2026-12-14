package com.personalassistant.mobile.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.EventChange
import com.personalassistant.mobile.data.ScheduleEvent
import com.personalassistant.mobile.ui.theme.MacaronPalette
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun EventSyncStatus(
    state: AppUiState,
    share: () -> Unit,
    resolve: (EventChange, Boolean) -> Unit,
    retry: () -> Unit
) {
    if (!state.pairing.isPaired) return
    val snap = state.snapshot
    val offline = state.conn == ConnectionStatus.Offline
    val waiting = snap.pendingEvents.distinctBy { it.eventId }
    val issues = waiting.filter { it.issue != null }
    val local = snap.events.filter { it.eventId in snap.phoneOnly }
    if (!offline && waiting.isEmpty() && local.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val label = when {
        state.needsDesktopUpdate && waiting.isNotEmpty() -> "日程已保存 · 请更新电脑端"
        issues.isNotEmpty() -> "${issues.size} 条日程需要处理"
        waiting.isNotEmpty() -> "${waiting.size} 条待同步" + if (offline) " · 已保存在手机" else ""
        local.isNotEmpty() -> "${local.size} 条日程仅在手机"
        else -> "电脑离线 · 修改将保存在手机"
    }
    Surface(modifier = Modifier.padding(horizontal = 16.dp), shape = RoundedCornerShape(14.dp), color = MacaronPalette.Surface2) {
        Row(Modifier.fillMaxWidth().clickable { open = true }.padding(horizontal = 14.dp, vertical = 10.dp)) {
            Text(label, Modifier.weight(1f), color = MacaronPalette.Ink, style = MaterialTheme.typography.bodyMedium)
            Text("查看", color = MacaronPalette.Accent, style = MaterialTheme.typography.bodyMedium)
        }
    }
    if (!open) return
    AlertDialog(
        onDismissRequest = { open = false },
        title = { Text("日程同步") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (state.needsDesktopUpdate) {
                    Text("这台电脑的版本不支持离线日程同步。修改已保存在手机，更新电脑端后即可补发。")
                } else {
                    Text("连接到「${snap.desktopName.ifBlank { state.pairing.desktopName }}」后，打开应用会自动补发修改。")
                }
                for (item in waiting) {
                    HorizontalDivider()
                    val mine = snap.events.find { it.eventId == item.eventId }
                    if (item.issue == null) {
                        Text("待同步 · " + (mine?.title ?: "删除「${item.before?.title}」"))
                    } else {
                        Text(item.issue, color = MacaronPalette.Danger)
                        Text("手机　" + (mine?.summary() ?: "已删除「${item.before?.title}」"))
                        Text("电脑　" + (item.desktop?.summary() ?: "没有这条日程"))
                        if (mine != null) {
                            OutlinedButton(onClick = { resolve(item, true) }) {
                                Text(if (item.desktop == null) "仅保存在手机" else "保留两份，手机另存")
                            }
                        }
                        if (item.desktop != null || mine == null) {
                            TextButton(onClick = { resolve(item, false) }) {
                                Text(if (mine == null) "放弃删除，使用电脑版" else "放弃手机修改，使用电脑版")
                            }
                        }
                    }
                }
                if (local.isNotEmpty()) {
                    HorizontalDivider()
                    Text("以下日程仅保存在手机。同步后可在电脑上查看和修改。")
                    local.forEach { Text(it.summary()) }
                    OutlinedButton(enabled = !state.needsDesktopUpdate, onClick = { share(); open = false }) {
                        Text("同步这 ${local.size} 条到电脑")
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { open = false }) { Text("关闭") } },
        dismissButton = { TextButton(onClick = retry) { Text("立即同步") } }
    )
}

private fun ScheduleEvent.summary(): String {
    val format = SimpleDateFormat("M月d日 HH:mm", Locale.CHINA)
    val time = if (isDeadlineOnly) "截止 " + format.format(Date(deadlineAt ?: endAt))
        else format.format(Date(startAt)) + " 至 " + format.format(Date(endAt))
    return listOfNotNull(title, time, location, note).filter { it.isNotBlank() }.joinToString(" · ")
}
