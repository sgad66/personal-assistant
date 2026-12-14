package com.personalassistant.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.AppJson
import com.personalassistant.mobile.data.AppUiState
import com.personalassistant.mobile.data.ConnectionStatus
import com.personalassistant.mobile.data.PocketNote
import com.personalassistant.mobile.data.PhoneAi
import com.personalassistant.mobile.data.RecordExtra
import com.personalassistant.mobile.data.forTab
import com.personalassistant.mobile.ui.theme.MacaronPalette
import kotlinx.serialization.encodeToString
import java.time.LocalDate

private val tabs = mapOf("todo" to "待办", "thought" to "随想", "review" to "复盘")

@Composable
fun PocketNotes(
    state: AppUiState, ai: PhoneAi,
    onEdit: (PocketNote, PocketNote?) -> Unit,
    onResolve: (String, Boolean) -> Unit,
    onEnable: (Boolean) -> Unit,
    onSync: () -> Unit
) {
    if (state.unreadableBook) {
        Text("本机记录读取失败，原文件已保留。", color = MacaronPalette.Danger)
        return
    }
    val book = state.book
    val entries = book.items.values
    var type by rememberSaveable { mutableStateOf("todo") }
    var expanded by rememberSaveable(type) { mutableStateOf(false) }
    var editing by remember { mutableStateOf<String?>(null) }
    val list = remember(type, book.items) { entries.toList().forTab(type) }
    val label = tabs.getValue(type)
    val today = LocalDate.now().toString()
    val review = list.firstOrNull { type == "review" && it.day == today }
    fun edit(note: PocketNote) { editing = AppJson.encodeToString(note) }
    Surface(
        shape = RoundedCornerShape(18.dp), color = MacaronPalette.Surface,
        border = BorderStroke(1.dp, MacaronPalette.Line), modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                for ((key, title) in tabs) {
                    TextButton(onClick = { type = key }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                        Text(title, fontWeight = FontWeight.SemiBold, color = if (type == key) MacaronPalette.Accent else MacaronPalette.Ink2)
                    }
                }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = { edit(review ?: PocketNote.draft(type)) }) {
                    Icon(Icons.Rounded.Add, if (review != null) "续写今日复盘" else "新建$label", tint = MacaronPalette.Accent)
                }
            }
            if (list.isEmpty()) {
                TextButton(onClick = { edit(PocketNote.draft(type)) }) {
                    Text(when (type) {
                        "todo" -> "记下一件要做的事"
                        "thought" -> "留住刚想到的点子"
                        else -> "今天做了什么，明天想怎么做？"
                    }, color = MacaronPalette.Ink2)
                }
            }
            for (entry in list.take(if (expanded) list.size else 3)) {
                HorizontalDivider(color = MacaronPalette.Line)
                Row(
                    Modifier.fillMaxWidth().clickable { edit(entry) }.heightIn(min = 48.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (type == "todo") Checkbox(checked = entry.done, onCheckedChange = { onEdit(entry, entry.copy(done = it)) })
                    Text(
                        (if (entry.extra?.parent != null) "↳ " else "") + entry.text.ifBlank { "查看 AI 复盘" }, Modifier.weight(1f).padding(8.dp), maxLines = 2, overflow = TextOverflow.Ellipsis,
                        color = if (entry.done) MacaronPalette.Muted else MacaronPalette.Ink,
                        textDecoration = if (entry.done) TextDecoration.LineThrough else TextDecoration.None
                    )
                    if (!entry.due.isNullOrBlank()) Text(entry.due.replace('T', ' '), style = MaterialTheme.typography.labelMedium)
                    if (type != "todo") Text(if (entry.day == today) "今天" else entry.day, style = MaterialTheme.typography.labelMedium)
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f).padding(vertical = 4.dp)) {
                    RecordStatus(state, onResolve, onEnable, onSync)
                }
                if (list.size > 3) TextButton(onClick = { expanded = !expanded }) {
                    Text(if (expanded) "收起" else "查看全部 ${list.size} 条")
                }
            }
        }
    }
    editing?.let { raw ->
        val note = remember(raw) { AppJson.decodeFromString<PocketNote>(raw) }
        var text by remember(raw) { mutableStateOf(note.text) }
        var info by remember(raw) { mutableStateOf(note.extra ?: RecordExtra(deadline = note.due?.ifBlank { null }, summary = note.ai)) }
        val invalidDue = !validDeadline(info.deadline)
        var confirm by remember(raw) { mutableStateOf(false) }
        val existing = note.modified != 0L
        val maxLength = note.maxLength
        val tooLong = text.trim().length > maxLength
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text(if (type == "review") "${note.day} 复盘" else if (existing) "编辑$label" else "新建$label") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    info.summary?.let {
                        Text("AI 复盘", style = MaterialTheme.typography.labelMedium, color = MacaronPalette.Accent)
                        Text(it, Modifier.padding(vertical = 8.dp))
                    }
                    if (note.type == "thought") RichThought(note) { body, html ->
                        text = body
                        info = info.copy(html = html)
                        confirm = false
                    } else OutlinedTextField(
                        isError = tooLong,
                        value = text, onValueChange = { text = it; confirm = false },
                        minLines = if (type == "todo") 1 else 4, maxLines = 10,
                        placeholder = { Text(if (type == "review") "今天的收获、遇到的问题、明天的第一步" else "输入$label") }
                    )
                    if (type != "thought") RecordDetails(ai, note, text, info, state) { info = it; confirm = false }
                    if (invalidDue) Text("请填有效日期，例如 2027-01-02 或 2027-01-02 09:00", color = MacaronPalette.Danger)
                    if (book.tooLongOnDesktop(note.key)) Text("超长随想请在电脑上编辑", color = MacaronPalette.Danger)
                    else if (tooLong) Text("最多 $maxLength 个字符", color = MacaronPalette.Danger)
                    if (existing && note.text.isNotBlank() && !book.tooLongOnDesktop(note.key)) TextButton(onClick = {
                        if (!confirm) confirm = true else {
                            onEdit(note, null)
                            editing = null
                        }
                    }) { Text(if (confirm) "确认删除" else if (note.ai != null) "删除手记" else "删除", color = MacaronPalette.Danger) }
                }
            },
            dismissButton = { TextButton(onClick = { editing = null }) { Text("取消") } },
            confirmButton = {
                Button(enabled = (text.isNotBlank() || info.summary != note.ai) && !invalidDue && !tooLong && !book.tooLongOnDesktop(note.key), onClick = {
                    onEdit(note, note.copy(text = text.trim(), extra = info.takeUnless { it == RecordExtra() }))
                    editing = null
                }) { Text("保存") }
            }
        )
    }
}

@Composable
private fun RecordStatus(
    state: AppUiState,
    onResolve: (String, Boolean) -> Unit,
    onEnable: (Boolean) -> Unit,
    onSync: () -> Unit
) {
    if (!state.pairing.isPaired) {
        Text("仅保存在手机", style = MaterialTheme.typography.labelSmall, color = MacaronPalette.Muted)
        return
    }
    val book = state.book
    val pending = remember(book) { book.pending().map { it.key }.toSet() + book.inFlight?.changes.orEmpty().map { it.key } }
    val status = when {
        book.owner == null -> "开启同步"
        book.paused -> "同步已暂停"
        state.conn == ConnectionStatus.Offline -> "离线 · 已保存到手机"
        state.bookError != null -> state.bookError
        pending.any { book.tooLong(it) } -> "有记录过长，需缩短"
        pending.isNotEmpty() -> "${pending.size} 条待同步"
        book.conflicts.isNotEmpty() -> "同步设置"
        book.cursor == null -> "正在同步"
        else -> "已同步"
    }
    var dialog by remember { mutableStateOf(false) }
    var compare by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = { dialog = true }, contentPadding = PaddingValues(horizontal = 4.dp)) {
            Text(status, style = MaterialTheme.typography.labelMedium)
        }
        if (book.conflicts.isNotEmpty()) {
            TextButton(onClick = { compare = true }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("${book.conflicts.size} 条冲突", color = MacaronPalette.Danger, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
    if (dialog) AlertDialog(
        onDismissRequest = { dialog = false },
        title = { Text(if (book.enabled) "记录同步" else if (book.paused) "恢复同步" else "开启记录同步") },
        text = {
            Text(if (book.enabled) {
                "待办、随想和复盘手记与已配对电脑双向同步。暂停后可继续在本机修改，恢复时会补传。"
            } else {
                "将手机已有的待办、随想和复盘手记与已配对电脑合并。此后的修改、交付要求、附件和删除也会同步。两端内容冲突时由你选择。电脑生成的 AI 复盘可在手机查看。"
            })
        },
        dismissButton = {
            TextButton(onClick = {
                if (book.enabled) onEnable(false)
                dialog = false
            }) { Text(if (book.enabled) "暂停同步" else "取消") }
        },
        confirmButton = {
            Button(onClick = {
                if (book.enabled) onSync() else onEnable(true)
                dialog = false
            }) { Text(if (book.enabled) "立即同步" else if (book.paused) "恢复同步" else "确认开启") }
        }
    )
    if (!compare) return
    val key = book.conflicts.keys.firstOrNull() ?: return
    val local = book.items[key]
    val remote = book.base[key]
    val kind = key.substringBefore(':')
    fun label(text: String?, done: Boolean?): String = when {
        text == null -> "已删除"
        kind == "todo" -> (if (done == true) "已完成 · " else "未完成 · ") + text
        else -> text.ifBlank { "无手记" }
    }
    AlertDialog(
        onDismissRequest = { compare = false },
        title = { Text("${tabs[kind]} · ${book.conflicts.getValue(key)}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("手机", fontWeight = FontWeight.Bold)
                Text(label(local?.text, local?.done), Modifier.padding(vertical = 8.dp))
                Text("电脑", fontWeight = FontWeight.Bold)
                Text(label(remote?.text, remote?.done), Modifier.padding(vertical = 8.dp))
                if (local != null) Text(
                    if (kind == "review") "保留两份会将手机手记另存为随想。" else "保留两份会将手机版本另存为新记录。",
                    style = MaterialTheme.typography.bodySmall
                )
            }
        },
        dismissButton = {
            TextButton(onClick = { onResolve(key, false); compare = false }) {
                Text(if (remote == null) "接受删除" else "采用电脑版")
            }
        },
        confirmButton = {
            if (local != null) Button(onClick = { onResolve(key, true); compare = false }) {
                Text(if (remote == null) "另存手机版" else "保留两份")
            } else TextButton(onClick = { compare = false }) { Text("稍后处理") }
        }
    )
}

