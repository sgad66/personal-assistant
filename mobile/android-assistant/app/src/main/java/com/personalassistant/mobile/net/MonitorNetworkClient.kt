package com.personalassistant.mobile.net

import com.personalassistant.mobile.domain.MonitorFeedParser
import com.personalassistant.mobile.model.MonitorRepoEvent
import com.personalassistant.mobile.model.MonitorSource
import com.personalassistant.mobile.model.MonitorSourceKind
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

class MonitorNetworkClient {
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .callTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    suspend fun checkSource(
        source: MonitorSource,
        nowMs: Long = System.currentTimeMillis()
    ): Pair<MonitorSource, Int> = withContext(Dispatchers.IO) {
        try {
            val safeUrl = MonitorFeedParser.validatePublicHttpUrl(source.url)
            val reqBuilder = Request.Builder()
                .url(safeUrl)
                .header("User-Agent", "PersonalAssistant-Android/1.0")
            if (source.kind == MonitorSourceKind.GITHUB) {
                reqBuilder.header("Accept", "application/vnd.github+json")
            }

            client.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val errMsg = formatHttpError(source.kind, resp.code, resp.header("x-ratelimit-remaining"))
                    return@withContext source.copy(lastSyncAt = nowMs, lastError = errMsg) to 0
                }
                val maxBytes = if (source.kind == MonitorSourceKind.WEBPAGE) 2_000_000L else 4_000_000L
                val bodyText = readLimitedBody(resp.body, maxBytes)
                when (source.kind) {
                    MonitorSourceKind.GITHUB -> {
                        val event = source.repoEvent ?: MonitorRepoEvent.COMMITS
                        val entries = MonitorFeedParser.parseGitHubEntries(bodyText, event)
                        MonitorFeedParser.applyFeedCheckResult(source, entries, nowMs)
                    }
                    MonitorSourceKind.RSS -> {
                        val entries = MonitorFeedParser.parseFeedEntries(bodyText)
                        MonitorFeedParser.applyFeedCheckResult(source, entries, nowMs)
                    }
                    MonitorSourceKind.WEBPAGE -> {
                        val snapshot = MonitorFeedParser.extractWebpageSnapshot(bodyText, safeUrl)
                        MonitorFeedParser.applyWebpageCheckResult(source, snapshot, nowMs)
                    }
                }
            }
        } catch (e: UnknownHostException) {
            source.copy(lastSyncAt = nowMs, lastError = "无法解析域名，请检查网络连接") to 0
        } catch (e: SocketTimeoutException) {
            source.copy(lastSyncAt = nowMs, lastError = "连接超时，请稍后重试") to 0
        } catch (e: IOException) {
            source.copy(lastSyncAt = nowMs, lastError = "网络请求失败：${e.message ?: "连接异常"}") to 0
        } catch (e: IllegalArgumentException) {
            source.copy(lastSyncAt = nowMs, lastError = e.message ?: "来源配置无效") to 0
        } catch (e: Exception) {
            source.copy(lastSyncAt = nowMs, lastError = e.message ?: "解析失败") to 0
        }
    }

    private fun readLimitedBody(body: ResponseBody?, maxBytes: Long): String {
        if (body == null) return ""
        val source = body.source()
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        var total = 0L
        while (true) {
            val read = source.read(buffer, 0, buffer.size)
            if (read == -1) break
            total += read
            if (total > maxBytes) {
                throw IllegalArgumentException("响应体积超过限制，已停止读取")
            }
            out.write(buffer, 0, read)
        }
        val charset = body.contentType()?.charset(Charsets.UTF_8) ?: Charsets.UTF_8
        return out.toString(charset.name())
    }

    private fun formatHttpError(kind: MonitorSourceKind, code: Int, rateRemaining: String?): String {
        if (kind == MonitorSourceKind.GITHUB) {
            if (code == 429 || (code == 403 && rateRemaining == "0")) {
                return "GitHub 请求频率已达上限（HTTP $code），请稍后再试"
            }
            if (code == 404) return "GitHub 找不到公开仓库（HTTP 404），请核对仓库名称"
            if (code == 401 || code == 403) return "GitHub 拒绝访问（HTTP $code），请确认仓库为公开仓库"
        }
        return "请求失败（HTTP $code）"
    }
}
