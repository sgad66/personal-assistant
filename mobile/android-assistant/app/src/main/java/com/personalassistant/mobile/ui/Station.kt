package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.*
import kotlinx.coroutines.launch
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import com.personalassistant.mobile.ui.theme.MacaronPalette
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Locale
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*

fun JsonObject.str(name: String) = this[name]?.jsonPrimitive?.contentOrNull.orEmpty()
fun JsonObject.rows(name: String) = this[name]?.jsonArray?.map { it.jsonObject }.orEmpty()
fun JsonObject.flag(name: String) = str(name) == "true"

class Remote(private val vm: MainViewModel, private val scope: CoroutineScope) {
    var items by mutableStateOf(JsonObject(emptyMap()))
    var notice by mutableStateOf("")
    var busy by mutableStateOf(false)
    var confirm by mutableStateOf("")
    var action: (() -> Unit)? = null
    fun approve(label: String, run: () -> Unit) { confirm = label; action = run }
    fun call(op: String, id: String = "", text: String = "", option: String = "", time: Long? = null,
             confirmed: Boolean = false, data: JsonObject? = null, receive: ((JsonObject) -> Unit)? = null) {
        if (busy) return
        busy = true
        notice = ""
        scope.launch {
            try {
                val response = vm.tool(buildJsonObject {
                    put("op", op); put("id", id); put("text", text); put("option", option)
                    put("confirmed", confirmed)
                    time?.let { put("time", it) }
                    data?.let { put("data", it) }
                })
                notice = response.str("notice")
                if (receive != null) receive(response) else items = response
            } catch (e: Exception) {
                notice = if (e is ApiErrorException || e is IllegalArgumentException) e.message ?: "操作失败"
                    else "未收到电脑回复，请检查连接和版本。写入前请刷新核对。"
            } finally { busy = false }
        }
    }
}

@Composable
fun RemoteStatus(remote: Remote) {
    if (remote.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (remote.notice.isNotBlank()) Text(remote.notice, color = MacaronPalette.Accent)
    if (remote.confirm.isNotBlank()) AlertDialog(onDismissRequest = { remote.confirm = "" },
        title = { Text("确认操作") }, text = { Text(remote.confirm) },
        dismissButton = { TextButton(onClick = { remote.confirm = "" }) { Text("取消") } },
        confirmButton = { Button(enabled = !remote.busy, onClick = { remote.confirm = ""; remote.action?.invoke(); remote.action = null }) { Text("确认") } })
}

@Composable
fun Station(vm: MainViewModel, state: AppUiState, market: Boolean) {
    val scope = rememberCoroutineScope()
    val remote = remember(state.pairing.deviceId) { Remote(vm, scope) }
    val paired = state.pairing.isPaired
    LaunchedEffect(remote, paired) { if (paired) remote.call("station") }
    if (!market) WebWatch()
    if (!paired) {
        Text("配对电脑后，可共用 GitHub、RSS、微信公众号和电脑插件市场。")
        return
    }
    Text(if (market) "插件安装在已配对电脑，沿用电脑沙箱及权限。" else "仅点击时查询。公众号使用电脑现有的微信读书登录。")
    RemoteStatus(remote)
    if (market) {
        PluginPanel(remote, vm, state.snapshot.events)
        return
    }
    var add by remember { mutableStateOf("") }
    var value by remember { mutableStateOf("") }
    Row {
        OutlinedButton(onClick = { remote.call("station") }) { Text("读取缓存") }
        TextButton(onClick = { remote.call("poll") }) { Text("立即监测") }
    }
    val groups = listOf("GitHub / RSS" to "feeds", "微信公众号" to "accounts", "监控插件" to "monitors")
    for ((title, group) in groups) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            if (group != "monitors") TextButton(onClick = { add = if (add == group) "" else group; value = "" }) {
                Text(if (add == group) "取消" else "＋ 添加")
            }
        }
        if (add == group) {
            Field(if (group == "feeds") "owner/repo 或 RSS 地址" else "公众号全称", value) { value = it }
            Row {
                val actions = if (group == "feeds") listOf("提交" to "commits", "PR" to "pulls", "RSS" to "rss")
                    else listOf("添加并查询" to "wechat")
                for ((label, code) in actions) TextButton(enabled = value.isNotBlank() && !remote.busy, onClick = {
                    if (code == "wechat" || code == "rss") remote.call(code, text = value.trim())
                    else remote.call("repo", text = value.trim(), option = code)
                    add = ""
                }) { Text(label) }
            }
        }
        val rows = remote.items.rows(group)
        if (rows.isEmpty()) Text("尚未添加", style = MaterialTheme.typography.bodySmall)
        for (row in rows) {
            HorizontalDivider()
            val id = row.str("id")
            val name = row.str("name")
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Text(name, Modifier.weight(1f))
                TextButton(onClick = {
                    when (group) {
                        "accounts" -> remote.call("wechat", id)
                        "monitors" -> remote.call("poll", "plugin:$id")
                        else -> remote.call("poll", id)
                    }
                }) { Text("查询") }
                if (group != "monitors") TextButton(onClick = {
                    remote.approve("从电脑监控站移除 $name？") { remote.call("remove", id, confirmed = true) }
                }) { Text("移除") }
            }
            if (row.str("lastError").isNotBlank()) Text(row.str("lastError"), color = MaterialTheme.colorScheme.error)
            val posts = when (group) {
                "accounts" -> listOfNotNull(row["article"] as? JsonObject)
                "monitors" -> row.rows("items")
                else -> row.rows("updates")
            }
            if (row.str("event") == "pulls") Text("未读 PR · ${posts.size}")
            for (post in posts) {
                val time = post.str("time").toLongOrNull() ?: post.str("directoryTime").toLongOrNull()
                val link = post.str("link")
                WebLink(post.str("title"), link)
                if (time != null) Text(SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA).format(time), style = MaterialTheme.typography.labelSmall)
                if (row.str("event") == "pulls") TextButton(onClick = { remote.call("read", id, link, time = time) }) { Text("标为已读") }
            }
        }
    }
}

@Composable
fun WebLink(title: String, url: String) {
    val context = LocalContext.current
    if (Uri.parse(url).scheme !in listOf("http", "https")) Text(title)
    else TextButton(onClick = { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }) {
        Text(title + " ↗")
    }
}

@Composable
private fun PluginPanel(remote: Remote, vm: MainViewModel, events: List<ScheduleEvent>) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var source by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<JsonObject?>(null) }
    var chosen by remember { mutableStateOf<JsonObject?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            runCatching {
                val bytes = withContext(Dispatchers.IO) { Base64.getDecoder().decode(readPhoneFile(context, uri).data) }
                require(bytes.size <= 65536) { "插件不能超过 64 KiB" }
                source = bytes.toString(Charsets.UTF_8)
                preview = null
                remote.call("preview", text = source) { preview = it["manifest"]?.jsonObject }
            }.onFailure { remote.notice = it.message ?: "无法打开文件" }
        }
    }
    TextButton(enabled = !remote.busy, onClick = { preview = null; remote.call("station") }) { Text("刷新插件列表") }
    Button(enabled = !remote.busy, onClick = { picker.launch(arrayOf("*/*")) }) { Text("选择插件并发送到电脑预览") }
    preview?.let { item ->
        val replace = item.flag("installed")
        Text("${item.str("name")} · ${item.str("label")} · v${item.str("version")}\n${item.str("description")}\n${item.str("access")}\n${item.str("url")}")
        Row {
            Button(enabled = !remote.busy, onClick = {
                remote.call("install", text = source, option = if (replace) "replace" else "", confirmed = true)
                preview = null
            }) { Text(if (replace) "确认覆盖安装" else "确认权限并安装") }
            TextButton(onClick = { preview = null }) { Text("取消") }
        }
    }
    val plugins = remote.items.rows("plugins")
    if (plugins.isEmpty()) Text("尚未安装插件。支持与电脑相同的监控脚本、应用插件及主题文件。")
    for (plugin in plugins) {
        val name = plugin.str("name")
        val id = plugin.str("id")
        val enabled = plugin.flag("enabled")
        HorizontalDivider()
        Text("$name · ${plugin.str("label")} · v${plugin.str("version")}")
        Text(plugin.str("access"), style = MaterialTheme.typography.bodySmall)
        Row {
            if (enabled && plugin.str("type") != "theme") TextButton(onClick = {
                if (plugin.str("type") == "monitor") remote.call("poll", "plugin:$id") else chosen = plugin
            }) { Text("运行") }
            TextButton(onClick = {
                remote.approve(if (enabled) "暂停 $name？" else "允许并启用 $name？\n" + plugin.str("access")) {
                    remote.call("manage", id, option = if (enabled) "pause" else "resume", confirmed = true)
                }
            }) { Text(if (enabled) "暂停" else "启用") }
            TextButton(onClick = {
                remote.approve("从电脑卸载 $name？") { remote.call("manage", id, option = "remove", confirmed = true) }
            }) { Text("卸载") }
        }
    }
    chosen?.let { plugin ->
        ToolSheet(plugin.str("name"), { chosen = null }) {
            PluginRun(vm, remote, plugin, events)
        }
    }
}
