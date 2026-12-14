package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.focus.FocusClock
import com.personalassistant.mobile.focus.FocusStorage
import java.time.LocalDate
import java.time.ZoneId
import java.text.SimpleDateFormat
import java.util.Locale
import kotlinx.coroutines.delay

@Composable
fun FocusPanel(state: AppUiState) {
    val context = LocalContext.current
    var clock by remember { mutableStateOf(FocusStorage.read(context)) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var title by remember { mutableStateOf("") }
    var minutes by remember { mutableStateOf("25") }
    var showTasks by remember { mutableStateOf(false) }
    var count by remember { mutableIntStateOf(8) }
    fun update(edit: (FocusClock) -> FocusClock) { clock = FocusStorage.change(context, edit) }
    var finished by remember { mutableStateOf("") }
    LaunchedEffect(clock.deadline) {
        while (clock.deadline > 0) {
            now = System.currentTimeMillis()
            if (clock.left(now) == 0L) {
                finished = if (clock.rest) "休息结束" else "专注结束 · ${clock.title}"
                update { it.finish(now) }
                break
            }
            delay(500)
        }
    }
    if (clock.active) {
        val secs = (clock.left(now) + 999) / 1000
        Text(clock.title, style = MaterialTheme.typography.titleLarge)
        Text("%02d:%02d".format(secs / 60, secs % 60), style = MaterialTheme.typography.displayLarge)
        LinearProgressIndicator(progress = { 1f - clock.left(now).toFloat() / clock.total }, modifier = Modifier.fillMaxWidth())
        Row {
            Button(onClick = { update { it.toggle(System.currentTimeMillis()) } }) { Text(if (clock.paused > 0) "继续" else "暂停") }
            TextButton(onClick = { finished = ""; update { it.finish(System.currentTimeMillis()) } }) {
                Text(if (clock.rest) "结束休息" else "结束并记录")
            }
        }
        Text("关闭面板仍会计时。到时提醒需要通知权限。")
    } else {
        if (finished.isNotBlank()) Text(finished, color = MaterialTheme.colorScheme.primary)
        Field("专注内容", title) { title = it.take(120) }
        val tasks = state.book.items.values.filter { it.type == "todo" && !it.done }
        if (tasks.isNotEmpty()) Box {
            TextButton(onClick = { showTasks = true }) { Text("选择未完成待办") }
            DropdownMenu(expanded = showTasks, onDismissRequest = { showTasks = false }) {
                tasks.forEach { task ->
                    DropdownMenuItem(text = { Text(task.text) }, onClick = { title = task.text; showTasks = false })
                }
            }
        }
        Row { listOf("15", "25", "45", "60").forEach { n ->
            TextButton(onClick = { minutes = n }) { Text("${n}分") }
        } }
        Field("专注时长（1 至 180 分钟）", minutes) { minutes = it.filter(Char::isDigit).take(3) }
        Row {
            Button(enabled = (minutes.toIntOrNull() ?: 0) in 1..180, onClick = {
                now = System.currentTimeMillis()
                update { it.start(title.ifBlank { "自由专注" }, minutes.toInt(), now) }
            }) { Text("开始专注") }
            TextButton(onClick = { update { it.start("短休息", 5, System.currentTimeMillis(), true) } }) { Text("休息 5 分钟") }
        }
    }
    HorizontalDivider()
    val day = LocalDate.now()
    fun since(daysAgo: Long) = day.minusDays(daysAgo).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    val today = clock.log.filter { it.end >= since(0) }
    Text("今天 ${today.size} 次 · ${today.sumOf { it.duration } / 60000} 分钟", style = MaterialTheme.typography.titleMedium)
    Text("最近七天共 ${clock.log.filter { it.end >= since(6) }.sumOf { it.duration } / 60000} 分钟")
    clock.log.take(count).forEach { entry ->
        key(entry.end) {
            var editing by remember { mutableStateOf(false) }
            var note by remember { mutableStateOf(entry.note) }
            HorizontalDivider()
            Text(entry.title)
            Text(SimpleDateFormat("M月d日 HH:mm", Locale.CHINA).format(entry.end) +
                " · ${entry.duration / 60000} 分 ${entry.duration / 1000 % 60} 秒")
            if (editing) Field("完成情况和下一步", note, false) { note = it.take(1000) }
            else if (entry.note.isNotBlank()) Text(entry.note)
            TextButton(onClick = {
                if (editing) update { old -> old.copy(log = old.log.map { if (it.end == entry.end) it.copy(note = note) else it }) }
                editing = !editing
            }) { Text(if (editing) "保存" else "记录复盘") }
        }
    }
    if (clock.log.size > count) TextButton(onClick = { count += 20 }) { Text("更多记录") }
}
