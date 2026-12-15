package com.personalassistant.mobile.domain

import com.personalassistant.mobile.model.DesktopEmailUpdate
import com.personalassistant.mobile.model.DesktopMonitorFeed
import com.personalassistant.mobile.model.DesktopMonitorSnapshot
import com.personalassistant.mobile.model.DesktopPluginItem
import com.personalassistant.mobile.model.DesktopWebsiteItem
import com.personalassistant.mobile.model.DesktopWechatAccount
import com.personalassistant.mobile.model.MonitorRepoEvent
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.MonitorSourceKind
import com.personalassistant.mobile.model.MonitorUpdateItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.net.URI
import java.security.MessageDigest
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

data class WebpageSnapshot(
    val title: String,
    val normalizedText: String,
    val contentHash: String,
    val excerpt: String
)

object MonitorFeedParser {
    private val json = Json { ignoreUnknownKeys = true }
    private val repoPathRegex = Regex("""^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$""")
    private val htmlCommentRegex = Regex("""<!--[\s\S]*?-->""")
    private val scriptStyleRegex = Regex("""<(script|style|noscript)\b[\s\S]*?</\1>""", RegexOption.IGNORE_CASE)
    private val brTagRegex = Regex("""<br\s*/?>""", RegexOption.IGNORE_CASE)
    private val anyTagRegex = Regex("""<[^>]+>""")
    private val cdataRegex = Regex("""<!\[CDATA\[([\s\S]*?)\]\]>""")
    private val whitespaceRegex = Regex("""\s+""")
    private val numericEntityRegex = Regex("""&#(?:x([0-9a-fA-F]+)|(\d+));""")

    fun parseGitHubRepoInput(raw: String, event: MonitorRepoEvent): Pair<String, String> {
        val cleaned = raw.trim()
            .replace(Regex("""^https?://(?:www\.)?github\.com/""", RegexOption.IGNORE_CASE), "")
            .trimEnd('/')
            .replace(Regex("""\.git$""", RegexOption.IGNORE_CASE), "")
        if (!repoPathRegex.matches(cleaned) || cleaned.endsWith("/.") || cleaned.endsWith("/..") || cleaned.contains("..")) {
            throw IllegalArgumentException("请输入公开仓库全称（如 owner/repo）或 GitHub 链接")
        }
        val query = when (event) {
            MonitorRepoEvent.COMMITS -> "?per_page=5"
            MonitorRepoEvent.RELEASES -> "?per_page=10"
            MonitorRepoEvent.PULLS, MonitorRepoEvent.ISSUES -> "?state=open&per_page=20"
        }
        val name = "$cleaned · ${event.label}"
        val url = "https://api.github.com/repos/$cleaned/${event.apiSegment}$query"
        return name to url
    }

    fun validatePublicHttpUrl(raw: String, rejectWechatArticle: Boolean = false): String {
        val normalizedInput = raw.trim().replace(Regex("""^feed://""", RegexOption.IGNORE_CASE), "https://")
        val uri = try {
            URI(normalizedInput)
        } catch (_: Exception) {
            throw IllegalArgumentException("请输入有效的 http(s) 网址")
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") {
            throw IllegalArgumentException("仅支持 http:// 或 https:// 网址")
        }
        val host = uri.host?.lowercase(Locale.ROOT)?.trimEnd('.')
            ?: throw IllegalArgumentException("网址缺少有效域名")
        if (isPrivateOrLocalHost(host)) {
            throw IllegalArgumentException("请填写公开网络地址，不支持本机或内网地址")
        }
        if (rejectWechatArticle && host == "mp.weixin.qq.com") {
            throw IllegalArgumentException("请使用公众号 RSS 桥地址，单篇文章链接无法持续跟踪")
        }
        return uri.toASCIIString()
    }

    private fun isPrivateOrLocalHost(host: String): Boolean {
        val bare = host.removeSurrounding("[", "]")
        if (bare == "localhost" || bare.endsWith(".local") || bare.endsWith(".internal") || bare == "::1") {
            return true
        }
        val lower = bare.lowercase(Locale.ROOT)
        if (lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) {
            return true
        }
        val parts = bare.split('.')
        if (parts.size == 4 && parts.all { it.toIntOrNull() in 0..255 }) {
            val a = parts[0].toInt()
            val b = parts[1].toInt()
            if (a == 0 || a == 10 || a == 127) return true
            if (a == 169 && b == 254) return true
            if (a == 172 && b in 16..31) return true
            if (a == 192 && b == 168) return true
        }
        return false
    }

    fun parseKeywords(raw: String): List<String> =
        raw.split(Regex("""[,，;；\n]+"""))
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(10)

    fun parseGitHubEntries(jsonText: String, event: MonitorRepoEvent): List<MonitorUpdateItem> {
        val root = try {
            json.parseToJsonElement(jsonText)
        } catch (_: Exception) {
            throw IllegalArgumentException("GitHub 返回内容异常")
        }
        val arr = root as? JsonArray ?: throw IllegalArgumentException("GitHub 返回格式异常")
        return arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val htmlUrl = obj.str("html_url") ?: return@mapNotNull null
            if (event == MonitorRepoEvent.ISSUES && obj.containsKey("pull_request")) return@mapNotNull null
            if (event == MonitorRepoEvent.PULLS && obj.str("state") == "closed") return@mapNotNull null

            val rawMessageLines = obj["commit"]?.let { it as? JsonObject }?.str("message")?.split('\n').orEmpty()
            val title = when (event) {
                MonitorRepoEvent.COMMITS -> rawMessageLines.firstOrNull().orEmpty().ifBlank { htmlUrl }
                MonitorRepoEvent.RELEASES -> obj.str("name").orEmpty().ifBlank { obj.str("tag_name").orEmpty() }.ifBlank { htmlUrl }
                MonitorRepoEvent.PULLS, MonitorRepoEvent.ISSUES -> {
                    val num = obj["number"]?.jsonPrimitive?.longOrNull
                    val t = obj.str("title").orEmpty()
                    if (num != null) "#$num $t".trim() else t.ifBlank { htmlUrl }
                }
            }
            val summary = when (event) {
                MonitorRepoEvent.COMMITS -> rawMessageLines.drop(1).joinToString("\n").trim().take(400)
                else -> cleanText(obj.str("body").orEmpty()).take(400)
            }
            val id = obj.str("sha") ?: obj["id"]?.jsonPrimitive?.contentOrNull ?: htmlUrl
            val dateStr = when (event) {
                MonitorRepoEvent.COMMITS ->
                    obj["commit"]?.let { it as? JsonObject }
                        ?.get("committer")?.let { it as? JsonObject }
                        ?.str("date").orEmpty()
                MonitorRepoEvent.RELEASES ->
                    obj.str("published_at") ?: obj.str("created_at").orEmpty()
                MonitorRepoEvent.PULLS ->
                    obj.str("updated_at") ?: obj.str("created_at").orEmpty()
                MonitorRepoEvent.ISSUES ->
                    obj.str("created_at").orEmpty()
            }
            MonitorUpdateItem(
                id = id,
                title = title,
                link = htmlUrl,
                summary = summary,
                publishedAt = parseDateMillis(dateStr) ?: 0L
            )
        }
    }

    fun parseFeedEntries(text: String): List<MonitorUpdateItem> {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return emptyList()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            return parseJsonFeed(trimmed)
        }
        return parseXmlFeed(trimmed)
    }

    private fun parseJsonFeed(text: String): List<MonitorUpdateItem> {
        val root = try {
            json.parseToJsonElement(text)
        } catch (_: Exception) {
            return emptyList()
        }
        val items = when (root) {
            is JsonArray -> root
            is JsonObject -> root["items"] as? JsonArray ?: return emptyList()
            else -> return emptyList()
        }
        return items.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val title = cleanText(obj.str("title").orEmpty())
            val link = obj.str("url") ?: obj.str("external_url") ?: obj.str("id").orEmpty()
            if (title.isEmpty() && link.isEmpty()) return@mapNotNull null
            val summary = cleanText(
                obj.str("summary") ?: obj.str("content_text") ?: obj.str("content_html").orEmpty()
            ).take(400)
            val id = obj.str("id") ?: link.ifEmpty { title }
            val dateStr = obj.str("date_published") ?: obj.str("date_modified").orEmpty()
            MonitorUpdateItem(
                id = id,
                title = title.ifEmpty { link },
                link = link,
                summary = summary,
                publishedAt = parseDateMillis(dateStr) ?: 0L
            )
        }
    }

    private fun parseXmlFeed(xml: String): List<MonitorUpdateItem> {
        val itemBlocks = matchTagBlocks(xml, "item")
        val blocks = if (itemBlocks.isNotEmpty()) itemBlocks else matchTagBlocks(xml, "entry")
        return blocks.mapNotNull { block ->
            val title = cleanText(pickFirstTag(block, listOf("title")))
            val link = pickXmlLink(block)
            if (title.isEmpty() && link.isEmpty()) return@mapNotNull null
            val rawDesc = pickFirstTag(block, listOf("description", "summary", "content:encoded", "content", "media:description"))
            val summary = cleanText(rawDesc).take(400)
            val guid = cleanText(pickFirstTag(block, listOf("guid", "id")))
            val id = guid.ifEmpty { link.ifEmpty { title } }
            val dateStr = pickFirstTag(block, listOf("pubDate", "published", "updated", "dc:date"))
            MonitorUpdateItem(
                id = id,
                title = title.ifEmpty { link },
                link = link,
                summary = summary,
                publishedAt = parseDateMillis(dateStr) ?: 0L
            )
        }
    }

    private fun matchTagBlocks(xml: String, tag: String): List<String> {
        val pattern = Regex("""<$tag(?:\s[^>]*)?>([\s\S]*?)</$tag>""", RegexOption.IGNORE_CASE)
        return pattern.findAll(xml).map { it.groupValues[1] }.filter { it.isNotBlank() }.toList()
    }

    private fun pickFirstTag(block: String, tags: List<String>): String {
        for (tag in tags) {
            val escaped = Regex.escape(tag)
            val pattern = Regex("""<$escaped(?:\s[^>]*)?>([\s\S]*?)</$escaped>""", RegexOption.IGNORE_CASE)
            val content = pattern.find(block)?.groupValues?.getOrNull(1)
            if (!content.isNullOrBlank()) return content
        }
        return ""
    }

    private fun pickXmlLink(block: String): String {
        val attrPattern = Regex("""<link\b([^>]*)/?>""", RegexOption.IGNORE_CASE)
        val hrefPattern = Regex("""href\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE)
        val alternatePattern = Regex("""rel\s*=\s*["']alternate["']""", RegexOption.IGNORE_CASE)
        var fallback = ""
        for (match in attrPattern.findAll(block)) {
            val attrs = match.groupValues[1]
            val href = hrefPattern.find(attrs)?.groupValues?.getOrNull(1)?.trim() ?: continue
            if (alternatePattern.containsMatchIn(attrs)) return decodeHtmlEntities(href)
            if (fallback.isEmpty()) fallback = href
        }
        if (fallback.isNotEmpty()) return decodeHtmlEntities(fallback)
        val textMatch = Regex("""<link(?:\s[^>]*)?>([\s\S]*?)</link>""", RegexOption.IGNORE_CASE).find(block)
        return textMatch?.groupValues?.getOrNull(1)?.let { decodeHtmlEntities(stripCdata(it).trim()) }.orEmpty()
    }

    fun extractWebpageSnapshot(html: String, url: String): WebpageSnapshot {
        val rawTitle = pickFirstTag(html, listOf("title"))
        val fallbackHost = runCatching { URI(url).host.orEmpty() }.getOrDefault(url)
        val title = cleanText(rawTitle).ifBlank { fallbackHost }.take(120)
        val withoutNoise = html
            .replace(htmlCommentRegex, " ")
            .replace(scriptStyleRegex, " ")
        val normalizedText = cleanText(withoutNoise).take(100_000)
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(normalizedText.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        val excerpt = normalizedText.take(220)
        return WebpageSnapshot(
            title = title,
            normalizedText = normalizedText,
            contentHash = digest,
            excerpt = excerpt
        )
    }

    fun applyFeedCheckResult(
        source: MonitorSource,
        fetched: List<MonitorUpdateItem>,
        nowMs: Long
    ): Pair<MonitorSource, Int> {
        val skipKeywords = source.kind == MonitorSourceKind.GITHUB &&
            (source.repoEvent == MonitorRepoEvent.COMMITS || source.repoEvent == MonitorRepoEvent.PULLS)
        val filtered = if (!skipKeywords && source.keywords.isNotEmpty()) {
            fetched.filter { item ->
                val haystack = "${item.title} ${item.summary}".lowercase(Locale.ROOT)
                source.keywords.any { kw -> haystack.contains(kw.lowercase(Locale.ROOT)) }
            }
        } else {
            fetched
        }

        val previousSeen = source.seenIds.toSet()
        val isInitialSync = source.lastSyncAt == null

        val nextUpdates = when {
            source.kind == MonitorSourceKind.GITHUB && source.repoEvent == MonitorRepoEvent.COMMITS -> {
                filtered.take(1)
            }
            source.kind == MonitorSourceKind.GITHUB && source.repoEvent == MonitorRepoEvent.PULLS -> {
                val readIds = source.updates.filter { it.read }.map { it.id }.toSet()
                val readLinks = source.updates.filter { it.read && it.link.isNotEmpty() }.map { it.link }.toSet()
                filtered.take(30).map { item ->
                    val alreadyRead = item.id in readIds || (item.link.isNotEmpty() && item.link in readLinks)
                    if (alreadyRead) item.copy(read = true) else item
                }
            }
            else -> filtered.take(20)
        }

        val newItems = if (isInitialSync) {
            emptyList()
        } else {
            nextUpdates.filter { it.id !in previousSeen }
        }
        val newCount = newItems.size
        val mergedSeen = (nextUpdates.map { it.id } + source.seenIds).distinct().take(400)

        val updated = source.copy(
            updates = nextUpdates,
            seenIds = mergedSeen,
            received = source.received + newCount,
            lastSyncAt = nowMs,
            lastError = null,
            unreadCount = source.unreadCount + newCount
        )
        return updated to newCount
    }

    fun applyWebpageCheckResult(
        source: MonitorSource,
        snapshot: WebpageSnapshot,
        nowMs: Long
    ): Pair<MonitorSource, Int> {
        val prevHash = source.lastContentHash
        if (prevHash == null) {
            val baseItem = MonitorUpdateItem(
                id = "base_$nowMs",
                title = "已建立基线：${snapshot.title}",
                link = source.url,
                summary = snapshot.excerpt.ifBlank { "页面暂无可读正文" },
                publishedAt = nowMs
            )
            val updated = source.copy(
                lastContentHash = snapshot.contentHash,
                lastExcerpt = snapshot.excerpt,
                updates = listOf(baseItem),
                lastSyncAt = nowMs,
                lastError = null
            )
            return updated to 0
        }

        if (prevHash == snapshot.contentHash) {
            val updated = source.copy(
                lastExcerpt = snapshot.excerpt,
                lastSyncAt = nowMs,
                lastError = null
            )
            return updated to 0
        }

        val matchesKeywords = source.keywords.isEmpty() || source.keywords.any { kw ->
            val lower = kw.lowercase(Locale.ROOT)
            snapshot.title.lowercase(Locale.ROOT).contains(lower) ||
                snapshot.normalizedText.lowercase(Locale.ROOT).contains(lower)
        }
        if (!matchesKeywords) {
            val updated = source.copy(
                lastContentHash = snapshot.contentHash,
                lastExcerpt = snapshot.excerpt,
                lastSyncAt = nowMs,
                lastError = null
            )
            return updated to 0
        }

        val changeItem = MonitorUpdateItem(
            id = "chg_${nowMs}_${snapshot.contentHash.take(8)}",
            title = "页面内容更新：${snapshot.title}",
            link = source.url,
            summary = snapshot.excerpt.ifBlank { "检测到页面文本内容发生变化" },
            publishedAt = nowMs
        )
        val updated = source.copy(
            lastContentHash = snapshot.contentHash,
            lastExcerpt = snapshot.excerpt,
            updates = (listOf(changeItem) + source.updates).take(20),
            received = source.received + 1,
            lastSyncAt = nowMs,
            lastError = null,
            unreadCount = source.unreadCount + 1
        )
        return updated to 1
    }

    fun parseDesktopMonitorSnapshot(jsonBody: String, nowMs: Long): DesktopMonitorSnapshot {
        val root = json.parseToJsonElement(jsonBody).jsonObject
        val stationObj = root["station"] as? JsonObject
        val intervalLabel = when (stationObj?.get("intervalMinutes")?.jsonPrimitive?.intOrNull) {
            15 -> "每 15 分钟"
            60 -> "每 1 小时"
            1440 -> "每 1 天"
            else -> "手动监测"
        }
        val notifyLabel = when (stationObj?.str("notification")) {
            "desktop" -> "电脑弹窗"
            "app" -> "应用内弹窗"
            else -> "仅站内更新"
        }

        val feeds = (root["feeds"] as? JsonArray).orEmpty().mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.str("id") ?: return@mapNotNull null
            val name = obj.str("name") ?: id
            val url = obj.str("url").orEmpty()
            val keywords = (obj["keywords"] as? JsonArray).orEmpty().mapNotNull { it.jsonPrimitive.contentOrNull }
            val updates = (obj["updates"] as? JsonArray).orEmpty().mapIndexedNotNull { idx, uEl ->
                val uObj = uEl as? JsonObject ?: return@mapIndexedNotNull null
                val title = uObj.str("title") ?: return@mapIndexedNotNull null
                val link = uObj.str("link").orEmpty()
                MonitorUpdateItem(
                    id = link.ifEmpty { "$id-$idx" },
                    title = title,
                    link = link,
                    publishedAt = uObj["time"]?.jsonPrimitive?.longOrNull ?: 0L,
                    read = uObj["read"]?.jsonPrimitive?.booleanOrNull ?: false
                )
            }
            DesktopMonitorFeed(
                id = id,
                name = name,
                url = url,
                repoEvent = obj.str("repoEvent"),
                keywords = keywords,
                received = obj["received"]?.jsonPrimitive?.intOrNull ?: 0,
                lastSyncAt = obj["lastSyncAt"]?.jsonPrimitive?.longOrNull,
                lastError = obj.str("lastError"),
                updates = updates
            )
        }

        val wechatAccounts = (root["wechatAccounts"] as? JsonArray).orEmpty().mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.str("id") ?: return@mapNotNull null
            val name = obj.str("name") ?: id
            val articleObj = obj["article"] as? JsonObject
            DesktopWechatAccount(
                id = id,
                name = name,
                alias = obj.str("alias"),
                articleTitle = articleObj?.str("title"),
                articleLink = articleObj?.str("link"),
                articleTime = articleObj?.get("time")?.jsonPrimitive?.longOrNull,
                directoryTime = articleObj?.get("directoryTime")?.jsonPrimitive?.longOrNull
            )
        }

        val emailObj = root["email"] as? JsonObject
        val emailAccount = emailObj?.str("account")
        val emailUpdates = (emailObj?.get("updates") as? JsonArray).orEmpty().mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val subject = obj.str("subject") ?: return@mapNotNull null
            val digestObj = obj["digest"] as? JsonObject
            DesktopEmailUpdate(
                subject = subject,
                sender = obj.str("sender").orEmpty(),
                time = obj["time"]?.jsonPrimitive?.longOrNull ?: 0L,
                digestCategory = digestObj?.str("category"),
                digestSummary = digestObj?.str("summary")
            )
        }

        val websites = (root["websites"] as? JsonArray).orEmpty().mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.str("id") ?: return@mapNotNull null
            DesktopWebsiteItem(
                id = id,
                name = obj.str("name") ?: id,
                url = obj.str("url").orEmpty(),
                lastSyncAt = obj["lastSyncAt"]?.jsonPrimitive?.longOrNull,
                lastError = obj.str("lastError"),
                recentTitles = (obj["recentTitles"] as? JsonArray).orEmpty().mapNotNull { it.jsonPrimitive.contentOrNull }
            )
        }

        val plugins = (root["plugins"] as? JsonArray).orEmpty().mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.str("id") ?: return@mapNotNull null
            val items = (obj["items"] as? JsonArray).orEmpty().mapNotNull { iEl ->
                val iObj = iEl as? JsonObject ?: return@mapNotNull null
                val title = iObj.str("title") ?: return@mapNotNull null
                MonitorUpdateItem(
                    id = iObj.str("id") ?: title,
                    title = title,
                    link = iObj.str("link").orEmpty(),
                    publishedAt = iObj["time"]?.jsonPrimitive?.longOrNull ?: 0L
                )
            }
            DesktopPluginItem(
                id = id,
                name = obj.str("name") ?: id,
                version = obj.str("version").orEmpty(),
                enabled = obj["enabled"]?.jsonPrimitive?.booleanOrNull ?: true,
                lastSyncAt = obj["lastSyncAt"]?.jsonPrimitive?.longOrNull,
                lastError = obj.str("lastError"),
                items = items
            )
        }

        return DesktopMonitorSnapshot(
            fetchedAt = nowMs,
            stationSummary = "$intervalLabel · $notifyLabel",
            feeds = feeds,
            wechatAccounts = wechatAccounts,
            emailAccount = emailAccount,
            emailUpdates = emailUpdates,
            websites = websites,
            plugins = plugins
        )
    }

    fun matchesSearch(source: MonitorSource, query: String): Boolean {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return true
        if (source.name.lowercase(Locale.ROOT).contains(q)) return true
        if (source.url.lowercase(Locale.ROOT).contains(q)) return true
        if (source.keywords.any { it.lowercase(Locale.ROOT).contains(q) }) return true
        return source.updates.any {
            it.title.lowercase(Locale.ROOT).contains(q) || it.summary.lowercase(Locale.ROOT).contains(q)
        }
    }

    fun filterUpdates(updates: List<MonitorUpdateItem>, query: String): List<MonitorUpdateItem> {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return updates
        return updates.filter {
            it.title.lowercase(Locale.ROOT).contains(q) || it.summary.lowercase(Locale.ROOT).contains(q)
        }
    }

    fun parseDateMillis(raw: String): Long? {
        val text = cleanText(raw)
        if (text.isEmpty()) return null
        runCatching { return Instant.parse(text).toEpochMilli() }
        runCatching { return OffsetDateTime.parse(text).toInstant().toEpochMilli() }
        runCatching { return ZonedDateTime.parse(text, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli() }
        return null
    }

    private fun stripCdata(value: String): String =
        value.replace(cdataRegex) { it.groupValues[1] }

    private fun cleanText(value: String): String {
        val stripped = stripCdata(value)
            .replace(brTagRegex, " ")
            .replace(anyTagRegex, " ")
        return decodeHtmlEntities(stripped).replace(whitespaceRegex, " ").trim()
    }

    private fun decodeHtmlEntities(value: String): String {
        return value
            .replace(numericEntityRegex) { match ->
                val hex = match.groupValues[1]
                val dec = match.groupValues[2]
                val code = if (hex.isNotEmpty()) hex.toIntOrNull(16) else dec.toIntOrNull(10)
                if (code != null && code in 0..0x10FFFF && (code < 0xD800 || code > 0xDFFF)) {
                    String(Character.toChars(code))
                } else {
                    "\uFFFD"
                }
            }
            .replace("&nbsp;", " ", ignoreCase = true)
            .replace("&quot;", "\"", ignoreCase = true)
            .replace("&apos;", "'", ignoreCase = true)
            .replace("&#39;", "'", ignoreCase = true)
            .replace("&lt;", "<", ignoreCase = true)
            .replace("&gt;", ">", ignoreCase = true)
            .replace("&amp;", "&", ignoreCase = true)
    }

    private fun JsonObject.str(key: String): String? =
        this[key]?.jsonPrimitive?.contentOrNull
}
