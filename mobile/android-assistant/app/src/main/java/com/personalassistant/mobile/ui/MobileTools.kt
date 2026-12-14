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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.text.SimpleDateFormat
import java.util.Locale

@Composable
fun ToolSheet(title: String, close: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(shape = MaterialTheme.shapes.extraLarge, modifier = Modifier.fillMaxWidth(.95f).fillMaxHeight(.9f)) {
            Column(Modifier.padding(18.dp).imePadding()) {
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    TextButton(onClick = close) { Text("关闭") }
                }
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
            }
        }
    }
}

@Composable
fun Field(label: String, value: String, single: Boolean = true, change: (String) -> Unit) {
    OutlinedTextField(value, change, label = { Text(label) }, singleLine = single, modifier = Modifier.fillMaxWidth())
}

@Composable
fun MobileTools(vm: MainViewModel, state: AppUiState) {
    var tool by remember { mutableStateOf("") }
    val settings by vm.phoneAi.settings.collectAsState()
    val tools = listOf("手机 AI", "资料同步", "专注", "监控站", "插件市场", "好友", "社群", "看板主题")
    tools.chunked(3).forEach { group ->
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            group.forEach { name ->
                OutlinedButton(onClick = { tool = name }, modifier = Modifier.weight(1f).guide("tool-" + name), contentPadding = PaddingValues(6.dp)) {
                    Text(if (name == "手机 AI" && settings.enabled) "AI 已开启" else name)
                }
            }
        }
    }
    if (state.snapshot.changes.isNotEmpty()) TextButton(onClick = { tool = "资料同步" }) {
        Text("目标、记忆与对话 · ${state.snapshot.changes.count { it.issue == null }} 条待发，${state.snapshot.changes.count { it.issue != null }} 条冲突")
    }
    if (tool.isNotEmpty()) ToolSheet(tool, { tool = "" }) {
        when (tool) {
            "手机 AI" -> PhoneAiSettings(vm.phoneAi)
            "看板主题" -> BoardSettings()
            "专注" -> FocusPanel(state)
            "好友", "社群" -> CommunityPanel(vm, state, tool == "好友")
            "资料同步" -> LibraryPanel(vm, state)
            "监控站", "插件市场" -> Station(vm, state, tool == "插件市场")
        }
    }
}

@Composable
private fun PhoneAiSettings(ai: PhoneAi) {
    val saved by ai.settings.collectAsState()
    var cfg by remember(saved) { mutableStateOf(saved) }
    var key by remember { mutableStateOf("") }
    var result by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    Text("开启后，对话、图片和语音将从手机直连你指定的服务。会带上最近 6 条手机 AI 消息，可能产生费用。关闭后沿用电脑或本地处理。")
    Field("兼容 OpenAI 的 HTTPS 根地址（含 /v1）", cfg.endpoint) { cfg = cfg.copy(endpoint = it.trim()) }
    Field("对话模型", cfg.model) { cfg = cfg.copy(model = it.trim()) }
    Field("视觉模型（可与对话共用）", cfg.vision) { cfg = cfg.copy(vision = it.trim()) }
    Field("语音转写模型（选填）", cfg.speech) { cfg = cfg.copy(speech = it.trim()) }
    OutlinedTextField(key, { key = it }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
        modifier = Modifier.fillMaxWidth(), label = { Text(if (saved.endpoint.isBlank()) "API Key" else "同一地址留空沿用密钥") })
    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Text("启用手机 AI", Modifier.weight(1f))
        Switch(cfg.enabled, { cfg = cfg.copy(enabled = it) })
    }
    Row {
        Button(onClick = {
            result = runCatching { ai.save(cfg, key); key = ""; "已保存到手机" }.getOrElse { it.message ?: "配置保存失败" }
        }) { Text("保存") }
        TextButton(enabled = saved.enabled && saved == cfg && key.isEmpty(), onClick = {
            result = "正在测试"
            scope.launch { result = runCatching { ai.ask("回复 OK", "只回答 OK"); "对话连接成功" }
                .getOrElse { if (it is IllegalStateException) it.message ?: "请求失败" else "请检查网络和配置" } }
        }) { Text("测试连接") }
        TextButton(onClick = { ai.clear(); key = ""; cfg = AiSettings(); result = "已清除" }) { Text("清除") }
    }
    Text(result)
}

@Composable
fun ProposalDialog(event: ScheduleEvent, resolve: (Boolean) -> Unit) {
    val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA)
    AlertDialog(onDismissRequest = { resolve(false) }, title = { Text("添加到日程？") },
        text = { Text("${event.title}\n${fmt.format(event.startAt)} 至 ${fmt.format(event.endAt)}\n${event.location.orEmpty()}") },
        confirmButton = { Button(onClick = { resolve(true) }) { Text("确认添加") } },
        dismissButton = { TextButton(onClick = { resolve(false) }) { Text("取消") } })
}
