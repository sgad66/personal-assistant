package com.personalassistant.mobile.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.personalassistant.mobile.data.ScheduleEvent
import java.time.LocalDate
import java.time.ZoneId
import java.text.SimpleDateFormat
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*

internal fun pluginDays(events: List<ScheduleEvent>, end: LocalDate, count: Int): List<JsonObject> {
    val zone = ZoneId.systemDefault()
    return (count - 1 downTo 0).map { offset ->
        val day = end.minusDays(offset.toLong())
        val start = day.atStartOfDay(zone).toInstant().toEpochMilli()
        val nextDay = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val items = events.filter { it.startAt in start until nextDay }
        buildJsonObject {
            put("date", start)
            put("count", items.size)
            put("minutes", items.sumOf { if (it.isDeadlineOnly) 0L else (it.endAt - it.startAt).coerceAtLeast(0) } / 60000)
            put("conflicts", items.count { it.hasConflict })
        }
    }
}

@Composable
fun PluginRun(vm: MainViewModel, remote: Remote, plugin: JsonObject, events: List<ScheduleEvent>) {
    val type = plugin.str("type")
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val count = when (type) { "widget" -> 1; "review" -> 7; else -> 0 }
    val days = remember(events, count) { pluginDays(events, LocalDate.now(), count) }
    var text by remember { mutableStateOf("") }
    var draft by remember { mutableStateOf("") }
    var filename by remember { mutableStateOf("手机.txt") }
    var feedback by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<JsonObject?>(null) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    val file = readPhoneFile(context, uri)
                    file.name to attachmentText(file)
                }
            }.onSuccess { (name, body) -> filename = name; text = body; feedback = "" }
                .onFailure { feedback = it.message ?: "读取失败" }
        }
    }
    Text(plugin.str("access"))
    when (type) {
        "widget", "review" -> {
            Text("仅发送以下手机日程统计，按开始日期归入当天。")
            days.forEach { d ->
                val date = SimpleDateFormat("MM/dd", Locale.CHINA).format(d.str("date").toLong())
                Text("$date · ${d.str("count")} 项 · ${d.str("minutes")} 分钟 · ${d.str("conflicts")} 项冲突")
            }
        }
        "check" -> {
            Field("要求原文", text, false) { text = it.take(100000) }
            Field("提交稿正文（可选）", draft, false) { draft = it.take(100000) }
        }
        "import" -> {
            TextButton(onClick = { pick.launch(arrayOf("*/*")) }) { Text("选择文件 · $filename") }
            Field("预览或粘贴正文", text, false) { text = it.take(100000) }
        }
        "workflow" -> Field("模拟监控动态标题", text) { text = it.take(240) }
        else -> Field("本次输入的文字", text, false) { text = it.take(20000) }
    }
    Button(enabled = !remote.busy && (days.isNotEmpty() || text.isNotBlank()), onClick = {
        val payload = buildJsonObject {
            when (type) {
                "check" -> { put("requirements", text); put("draft", draft) }
                "import" -> { put("fileName", filename); put("text", text) }
                "widget" -> put("today", days.first())
                "review" -> put("days", JsonArray(days))
                "workflow" -> putJsonArray("items") { addJsonObject { put("source", "手机"); put("title", text) } }
                else -> put("text", text)
            }
        }
        result = null
        feedback = ""
        remote.call("run", plugin.str("id"), confirmed = true, data = payload) { result = it["output"]?.jsonObject }
    }) { Text(if (remote.busy) "运行中…" else "确认发送并运行") }
    if (feedback.isNotEmpty()) Text(feedback)
    if (remote.notice.isNotBlank()) Text(remote.notice)
    val value = result?.get("value") ?: return
    HorizontalDivider()
    Text("本次结果", style = MaterialTheme.typography.titleMedium)
    when (type) {
        "check" -> {
            if (value.jsonArray.isEmpty()) Text("未返回核对项，请自行核实要求。")
            value.jsonArray.forEach { Text("• " + it.jsonPrimitive.content) }
        }
        "widget" -> listOf("title", "value", "detail").forEach {
            value.jsonObject.str(it).takeIf(String::isNotBlank)?.let { line -> Text(line) }
        }
        "import", "workflow" -> {
            if (value.jsonArray.isEmpty()) Text("未找到可添加的日程")
            value.jsonArray.forEach { item -> PluginEvent(vm, item.jsonObject) }
        }
        else -> Text(value.jsonPrimitive.content)
    }
}

@Composable
private fun PluginEvent(vm: MainViewModel, event: JsonObject) {
    val title = event.str("title")
    val start = event.str("startAt").toLong()
    val end = event.str("endAt").toLong()
    val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA)
    val location = event.str("location").ifBlank { null }
    val note = event.str("note").ifBlank { null }
    var saved by remember(event) { mutableStateOf(false) }
    var saving by remember(event) { mutableStateOf(false) }
    var error by remember(event) { mutableStateOf("") }
    Text(listOfNotNull(title, "${fmt.format(start)} 至 ${fmt.format(end)}", location, note).joinToString("\n"))
    OutlinedButton(enabled = !saved && !saving, onClick = {
        saving = true
        vm.createEvent(title, start, end, location, note) { ok, reason ->
            saving = false
            saved = ok
            error = reason.orEmpty()
        }
    }) { Text(if (saved) "已添加" else "确认添加到日程") }
    if (error.isNotEmpty()) Text(error)
}
