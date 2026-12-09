package com.personalassistant.mobile.web

import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

data class WebSearchResult(
    val title: String,
    val url: String,
    val snippet: String,
    val source: String
)

data class WebPageSnapshot(
    val url: String,
    val title: String,
    val excerpt: String
)

data class OpenWebIntent(
    val url: String,
    val label: String
)

object WebRules {
    private val httpUrlRegex = Regex("""https?://[^\s<>"'`\])）}，。、；；！？!?]+""")

    private val knownSiteShortcuts: List<Pair<Regex, Pair<String, String>>> = listOf(
        Regex("""(?:打开|访问|前往|进入|去|看下?|逛逛)\s*(?:哔哩哔哩|[Bb]\s*站|bilibili\b)""") to ("https://www.bilibili.com/" to "哔哩哔哩"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:知乎|zhihu\b)""", RegexOption.IGNORE_CASE) to ("https://www.zhihu.com/" to "知乎"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:微博|weibo\b)""", RegexOption.IGNORE_CASE) to ("https://weibo.com/" to "微博"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:小红书|xiaohongshu\b)""", RegexOption.IGNORE_CASE) to ("https://www.xiaohongshu.com/" to "小红书"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:抖音|douyin\b)""", RegexOption.IGNORE_CASE) to ("https://www.douyin.com/" to "抖音"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:百度|baidu\b)""", RegexOption.IGNORE_CASE) to ("https://www.baidu.com/" to "百度"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:谷歌|google\b)""", RegexOption.IGNORE_CASE) to ("https://www.google.com/" to "Google"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:必应|bing\b)""", RegexOption.IGNORE_CASE) to ("https://cn.bing.com/" to "必应搜索"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:GitHub|github\b)""") to ("https://github.com/" to "GitHub"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:淘宝|taobao\b)""", RegexOption.IGNORE_CASE) to ("https://www.taobao.com/" to "淘宝"),
        Regex("""(?:打开|访问|前往|进入)\s*(?:京东|jd\b)""", RegexOption.IGNORE_CASE) to ("https://www.jd.com/" to "京东")
    )

    private val explicitSearchPrefix = Regex("""^(?:帮我|请)?(?:联网|上网)?(?:搜一下|搜索一下|搜搜|搜索|查一下|查询|查查|百度一下|bing一下|必应一下|google一下)\s*(.+)$""", RegexOption.IGNORE_CASE)
    private val openWebSearchRegex = Regex("""(?:打开|跳转到?)\s*(?:浏览器|网页)?(?:搜索|搜一下|查一下|找一下)\s+(.+)""")
    private val openSiteDomainRegex = Regex("""(?:打开|访问|跳转到?|点开)\s*(?:网站|网页|链接)?\s*((?:https?://)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:/[^\s]*)?)""")
    private val openSearchUrlVerb = Regex("""^(?:帮我|请|麻烦)?(?:打开|点开|跳转|访问|浏览|进入)\s*""")

    private val searchTriggerHints = Regex(
        """(最新|最近|今天|实时|官网|官方|攻略|解锁条件|怎么解锁|怎么获得|技能|羁绊|阵容|版本|更新|新闻|热搜|股价|汇率|天气|比赛|比分|票房|教程|报错|bug|wiki|攻略网|数据库|多少钱|价格|在哪买|怎么去|营业时间|官网地址|什么意思|是谁|什么时候出|发售日期|金铲铲|云顶|原神|崩铁|王者荣耀|和平精英)""",
        RegexOption.IGNORE_CASE
    )
    private val pureScheduleKeywords = Regex("""(提醒我|定个闹钟|安排一下|建个日程|加到日程|帮我记一下|每周|每天|明天上午|明天下午|下周[一二三四五六日天]|开会|复盘|打卡)""")

    fun isSafeHttpUrl(raw: String): Boolean {
        val uri = try {
            URI(raw.trim())
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        return !uri.host.isNullOrBlank()
    }

    fun isPrivateOrLocalHostname(rawHost: String): Boolean {
        val host = rawHost.trim().lowercase().removePrefix("[").removeSuffix("]")
        if (host.isEmpty()) return true
        if (host == "localhost" || host == "0.0.0.0" || host == "::1" || host.endsWith(".local") || host.endsWith(".internal")) {
            return true
        }
        val ipv4 = Regex("""^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$""").matchEntire(host)
        if (ipv4 != null) {
            val a = ipv4.groupValues[1].toIntOrNull() ?: return true
            val b = ipv4.groupValues[2].toIntOrNull() ?: return true
            if (a == 127 || a == 10 || a == 0) return true
            if (a == 169 && b == 254) return true
            if (a == 192 && b == 168) return true
            if (a == 172 && b in 16..31) return true
        }
        if (host.startsWith("fe80:") || host.startsWith("fc00:") || host.startsWith("fd00:")) {
            return true
        }
        return false
    }

    fun isSafeFetchUrl(raw: String): Boolean {
        if (!isSafeHttpUrl(raw)) return false
        val uri = try {
            URI(raw.trim())
        } catch (_: Exception) {
            return false
        }
        val host = uri.host ?: return false
        return !isPrivateOrLocalHostname(host)
    }

    fun extractHttpUrls(text: String): List<String> {
        val seen = linkedSetOf<String>()
        for (m in httpUrlRegex.findAll(text)) {
            val cleaned = m.value.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '}', '>', '\'', '"', '）', '。', '，')
            if (isSafeHttpUrl(cleaned)) {
                seen += cleaned
            }
        }
        return seen.toList()
    }

    fun detectOpenWebIntent(text: String): OpenWebIntent? {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return null

        val searchOpen = openWebSearchRegex.find(trimmed)
        if (searchOpen != null) {
            val query = searchOpen.groupValues[1].trim()
            if (query.isNotEmpty()) {
                val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
                return OpenWebIntent(
                    url = "https://cn.bing.com/search?q=$encoded",
                    label = "网页搜索「$query」"
                )
            }
        }

        for ((pattern, target) in knownSiteShortcuts) {
            if (pattern.containsMatchIn(trimmed)) {
                return OpenWebIntent(url = target.first, label = target.second)
            }
        }

        if (openSearchUrlVerb.containsMatchIn(trimmed)) {
            val urls = extractHttpUrls(trimmed)
            if (urls.isNotEmpty()) {
                val url = urls.first()
                return OpenWebIntent(url = url, label = formatHost(url))
            }
            val domainMatch = openSiteDomainRegex.find(trimmed)
            if (domainMatch != null) {
                val rawDomain = domainMatch.groupValues[1]
                val candidate = if (rawDomain.startsWith("http://", true) || rawDomain.startsWith("https://", true)) {
                    rawDomain
                } else {
                    "https://$rawDomain"
                }
                if (isSafeFetchUrl(candidate)) {
                    return OpenWebIntent(url = candidate, label = formatHost(candidate))
                }
            }
        }
        return null
    }

    fun shouldTriggerWebSearch(text: String): Pair<Boolean, String> {
        val trimmed = text.trim()
        if (trimmed.isEmpty() || extractHttpUrls(trimmed).isNotEmpty()) {
            return false to ""
        }
        val explicit = explicitSearchPrefix.matchEntire(trimmed)
        if (explicit != null) {
            val q = explicit.groupValues[1].trim()
            if (q.isNotEmpty()) return true to q
        }
        if (pureScheduleKeywords.containsMatchIn(trimmed) && !trimmed.contains("联网") && !trimmed.contains("查")) {
            return false to ""
        }
        if (searchTriggerHints.containsMatchIn(trimmed)) {
            return true to trimmed
        }
        if ((trimmed.contains('?') || trimmed.contains('？')) && trimmed.length >= 6 && !pureScheduleKeywords.containsMatchIn(trimmed)) {
            return true to trimmed
        }
        return false to ""
    }

    fun decodeHtmlEntities(input: String): String {
        return input
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .replace("&nbsp;", " ")
            .replace(Regex("""&#(\d+);""")) { m ->
                val code = m.groupValues[1].toIntOrNull() ?: return@replace m.value
                if (code in 1..0xFFFF) code.toChar().toString() else m.value
            }
            .replace(Regex("""\s+"""), " ")
            .trim()
    }

    private fun stripTags(html: String): String {
        return decodeHtmlEntities(html.replace(Regex("""<[^>]+>"""), " "))
    }

    fun parseBingHtml(html: String, maxResults: Int = 5): List<WebSearchResult> {
        val results = mutableListOf<WebSearchResult>()
        val blocks = Regex("""<li class="b_algo"[\s\S]*?(?=<li class="b_algo"|</ol>)""").findAll(html)
        for (block in blocks) {
            if (results.size >= maxResults) break
            val chunk = block.value
            val linkMatch = Regex("""<h2[^>]*>[\s\S]*?<a[^>]*href="(https?://[^"]+)"[^>]*>([\s\S]*?)</a>""").find(chunk)
                ?: continue
            val url = decodeHtmlEntities(linkMatch.groupValues[1])
            val title = stripTags(linkMatch.groupValues[2])
            if (title.isBlank() || !isSafeFetchUrl(url)) continue
            val snippetMatch = Regex("""<div class="b_caption"[\s\S]*?<p[^>]*>([\s\S]*?)</p>""").find(chunk)
                ?: Regex("""<p[^>]*>([\s\S]*?)</p>""").find(chunk)
            val snippet = snippetMatch?.let { stripTags(it.groupValues[1]) }.orEmpty()
            results += WebSearchResult(title = title, url = url, snippet = snippet, source = "bing")
        }
        return results
    }

    fun parseDuckDuckGoHtml(html: String, maxResults: Int = 5): List<WebSearchResult> {
        val results = mutableListOf<WebSearchResult>()
        val links = Regex("""<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>""").findAll(html)
        for (link in links) {
            if (results.size >= maxResults) break
            var rawUrl = decodeHtmlEntities(link.groupValues[1])
            if (rawUrl.contains("uddg=")) {
                val encoded = rawUrl.substringAfter("uddg=").substringBefore('&')
                rawUrl = try {
                    java.net.URLDecoder.decode(encoded, StandardCharsets.UTF_8.name())
                } catch (_: Exception) {
                    rawUrl
                }
            } else if (rawUrl.startsWith("//")) {
                rawUrl = "https:$rawUrl"
            }
            val title = stripTags(link.groupValues[2])
            if (title.isBlank() || !isSafeFetchUrl(rawUrl)) continue
            val tail = html.substring(link.range.last + 1, minOf(html.length, link.range.last + 1200))
            val snippetMatch = Regex("""class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)</(?:a|div)>""").find(tail)
            val snippet = snippetMatch?.let { stripTags(it.groupValues[1]) }.orEmpty()
            results += WebSearchResult(title = title, url = rawUrl, snippet = snippet, source = "duckduckgo")
        }
        return results
    }

    fun extractReadableHtmlText(html: String, maxChars: Int = 2400): Pair<String, String> {
        val titleMatch = Regex("""<title[^>]*>([\s\S]*?)</title>""", RegexOption.IGNORE_CASE).find(html)
        val title = titleMatch?.let { stripTags(it.groupValues[1]) }.orEmpty()
        val cleaned = html
            .replace(Regex("""<script[\s\S]*?</script>""", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("""<style[\s\S]*?</style>""", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("""<noscript[\s\S]*?</noscript>""", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("""<!--[\s\S]*?-->"""), " ")
        val text = stripTags(cleaned).take(maxChars)
        return title to text
    }

    private fun formatHost(url: String): String {
        return try {
            URI(url).host?.removePrefix("www.") ?: "网页"
        } catch (_: Exception) {
            "网页"
        }
    }
}
