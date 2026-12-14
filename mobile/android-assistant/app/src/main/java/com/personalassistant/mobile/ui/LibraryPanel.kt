package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.*
import kotlinx.coroutines.launch

@Composable
fun LibraryPanel(vm: MainViewModel, state: AppUiState) {
    val snap = state.snapshot
    val paired = state.pairing.isPaired
    var search by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<LibraryRow?>(null) }
    var editing by remember { mutableStateOf<LibraryRow?>(null) }
    var limit by remember { mutableIntStateOf(25) }
    Text(if (state.libraryUpgrade) "请更新电脑端，离线修改已保留。" else if (paired)
        "电脑保留的最近 500 条对话会同步到手机。本机旧记录可逐条导入。导入的目标默认暂停，历史消息不会触发 AI。"
        else "本机记录可离线编辑。配对后可逐条选择发送到电脑。")
    if (paired) OutlinedButton(onClick = vm::syncNow) { Text("立即同步") }
    snap.changes.filter { it.issue != null }.forEach { c ->
        Text(c.issue.orEmpty(), color = MaterialTheme.colorScheme.error)
        Text("手机 · ${c.after?.describe() ?: "已删除"}\n电脑 · ${c.desktop?.describe() ?: "已删除"}")
        Row {
            TextButton(onClick = { vm.resolveLibrary(c.id, false); vm.syncNow() }) { Text("采用电脑版本") }
            if (c.after != null) TextButton(onClick = { vm.resolveLibrary(c.id, true); vm.syncNow() }) { Text("另存手机副本") }
        }
    }
    Field("搜索目标、记忆、对话", search) { search = it; limit = 25 }
    val rows = remember(snap, search) { snap.library().filter { it.text.contains(search, true) }.sortedByDescending { it.created } }
    rows.take(limit).forEach { row ->
        HorizontalDivider()
        val local = row.id in snap.phoneOnly || !paired
        val type = when (row.type) { "goal" -> "目标"; "memory" -> "记忆"; else -> if (row.role == "assistant") "助手" else "我" }
        Text("$type · " + if (local) "仅手机" else if (snap.changes.any { it.id == row.id }) "待同步" else "电脑", style = MaterialTheme.typography.labelMedium)
        Text(row.describe())
        Row {
            if (local && paired) TextButton(onClick = { selected = row }) { Text("导入电脑") }
            if (row.type == "memory") TextButton(onClick = { editing = row }) { Text("编辑记忆") }
        }
    }
    if (rows.size > limit) TextButton(onClick = { limit += 25 }) { Text("继续查看") }
    selected?.let { r ->
        AlertDialog(onDismissRequest = { selected = null }, title = { Text("将此条记录导入电脑？") },
            text = { Text(r.describe(), maxLines = 10) },
            confirmButton = { Button(onClick = { vm.shareRow(r); selected = null; vm.syncNow() }) { Text("确认导入") } },
            dismissButton = { TextButton(onClick = { selected = null }) { Text("取消") } })
    }
    editing?.let { r ->
        var text by remember(r) { mutableStateOf(r.text) }
        AlertDialog(onDismissRequest = { editing = null }, title = { Text("编辑记忆") },
            text = { Field("内容，最多 200 字", text, false) { text = it } },
            confirmButton = { Button(enabled = text.isNotBlank() && text.length <= 200, onClick = {
                vm.editMemory(r.id, text); editing = null
            }) { Text("保存") } },
            dismissButton = { TextButton(onClick = { editing = null }) { Text("取消") } })
    }
}

private fun LibraryRow.describe() = when (type) {
    "goal" -> "$text · $progress% · " + when (status) { "active" -> "进行中"; "paused" -> "已暂停"; "completed" -> "已完成"; else -> "草稿" }
    else -> if (pinned) "置顶 · $text" else text
}
