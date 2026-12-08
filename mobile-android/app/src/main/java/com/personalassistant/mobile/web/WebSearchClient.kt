package com.personalassistant.mobile.web

import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

object WebSearchClient {
    private const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    private val client = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(7, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    fun search(query: String, maxResults: Int = 5): List<WebSearchResult> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return emptyList()
        val encoded = URLEncoder.encode(trimmed, StandardCharsets.UTF_8.name())

        val endpoints = listOf(
            "bing" to "https://cn.bing.com/search?q=$encoded&mkt=zh-CN",
            "bing" to "https://www.bing.com/search?q=$encoded",
            "ddg" to "https://html.duckduckgo.com/html/?q=$encoded"
        )

        for ((engine, url) in endpoints) {
            val html = fetchHtmlWithSafeRedirects(url) ?: continue
            val parsed = if (engine == "bing") {
                WebRules.parseBingHtml(html, maxResults)
            } else {
                WebRules.parseDuckDuckGoHtml(html, maxResults)
            }
            if (parsed.isNotEmpty()) {
                return parsed
            }
        }
        return emptyList()
    }

    fun fetchPage(url: String, maxChars: Int = 2400): WebPageSnapshot? {
        if (!WebRules.isSafeFetchUrl(url)) return null
        val html = fetchHtmlWithSafeRedirects(url) ?: return null
        val (title, excerpt) = WebRules.extractReadableHtmlText(html, maxChars)
        if (excerpt.isBlank() && title.isBlank()) return null
        return WebPageSnapshot(
            url = url,
            title = title.ifBlank { url },
            excerpt = excerpt
        )
    }

    private fun fetchHtmlWithSafeRedirects(startUrl: String, maxHops: Int = 3): String? {
        var current = startUrl
        repeat(maxHops + 1) {
            if (!WebRules.isSafeFetchUrl(current)) return null
            val req = Request.Builder()
                .url(current)
                .header("User-Agent", USER_AGENT)
                .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                .build()
            try {
                client.newCall(req).execute().use { resp ->
                    if (resp.code in 300..399) {
                        val location = resp.header("Location")?.trim() ?: return null
                        val resolved = try {
                            java.net.URI(current).resolve(location).toString()
                        } catch (_: Exception) {
                            return null
                        }
                        current = resolved
                        return@use
                    }
                    if (!resp.isSuccessful) return null
                    val body = resp.body?.string().orEmpty()
                    return body.take(400_000)
                }
            } catch (_: Exception) {
                return null
            }
        }
        return null
    }
}
