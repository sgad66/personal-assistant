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
import androidx.compose.ui.platform.LocalContext
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

@Serializable
data class WatchedSite(val url: String, val title: String = "", val hash: String = "", val checked: String = "")

fun siteSummary(html: String, url: String): WatchedSite {
    val visible = html.replace(Regex("(?is)<(style|script|noscript)\\b[^>]*>.*?</\\1>"), "")
        .replace(Regex("(?s)<[^>]+>"), " ").replace(Regex("\\s+"), " ").trim()
    require(visible.isNotBlank()) { "未读取到静态网页正文" }
    val title = Regex("(?is)<title[^>]*>(.*?)</title>").find(html)?.groupValues?.get(1)?.trim().orEmpty()
    val hash = MessageDigest.getInstance("SHA-256").digest(visible.toByteArray()).joinToString("") { "%02x".format(it) }
    return WatchedSite(url, title.take(100), hash)
}

private suspend fun querySite(site: WatchedSite) = withContext(Dispatchers.IO) {
    val client = OkHttpClient.Builder().followRedirects(false).callTimeout(15, TimeUnit.SECONDS).build()
    client.newCall(Request.Builder().url(site.url).build()).execute().use { response ->
        check(response.isSuccessful) { "网站返回 HTTP ${response.code}，请使用最终地址" }
        val body = response.body ?: error("没有网页内容")
        val input = body.source()
        check(!input.request(2_000_001)) { "网页超过 2 MB" }
        val summary = siteSummary(body.string(), site.url)
        val mark = when (site.hash) { "" -> "首次记录"; summary.hash -> "正文未变"; else -> "正文有更新" }
        summary.copy(checked = mark + " · " + java.time.LocalDateTime.now().withSecond(0).withNano(0).toString().replace('T', ' '))
    }
}

@Composable
fun WebWatch() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("sites", 0) }
    var sites by remember { mutableStateOf(runCatching { AppJson.decodeFromString<List<WatchedSite>>(prefs.getString("list", "[]")!!) }.getOrDefault(emptyList())) }
    val scope = rememberCoroutineScope()
    var editing by remember { mutableStateOf(false) }
    var url by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    fun save(next: List<WatchedSite>) {
        sites = next
        prefs.edit().putString("list", AppJson.encodeToString(sites)).apply()
    }
    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Text("网页 · 仅手机", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        TextButton(onClick = { editing = !editing }) { Text(if (editing) "取消" else "＋ 添加") }
    }
    if (editing) {
        Field("公开 HTTPS 静态网页", url) { url = it }
        Button(onClick = {
            val parsed = url.trim().toHttpUrlOrNull()
            if (parsed == null || !parsed.isHttps || parsed.username.isNotEmpty() || parsed.password.isNotEmpty())
                notice = "请使用不含账号的 HTTPS 网址"
            else {
                save((sites + WatchedSite(parsed.toString())).distinctBy { it.url })
                url = ""; notice = ""; editing = false
            }
        }) { Text("保存地址") }
    }
    sites.forEach { site ->
        WebLink(site.title.ifEmpty { site.url }, site.url)
        Text(site.checked.ifEmpty { "手动比对静态正文，不使用登录信息" }, style = MaterialTheme.typography.bodySmall)
        Row {
            TextButton(enabled = !busy, onClick = {
                busy = true; notice = "查询中…"
                scope.launch {
                    runCatching { querySite(site) }.onSuccess { result ->
                        save(sites.map { if (it.url == site.url) result else it }); notice = ""
                    }.onFailure { notice = it.message ?: "网页查询失败" }
                    busy = false
                }
            }) { Text("查询变化") }
            TextButton(enabled = !busy, onClick = { save(sites - site) }) { Text("移除") }
        }
    }
    if (notice.isNotBlank()) Text(notice)
    HorizontalDivider()
}
