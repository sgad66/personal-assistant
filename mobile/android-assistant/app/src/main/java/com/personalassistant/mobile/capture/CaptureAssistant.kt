package com.personalassistant.mobile.capture

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.WebView
import com.personalassistant.mobile.net.WanRelayClient
import com.personalassistant.mobile.model.WanStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.json.JSONObject
import kotlin.coroutines.resume

@Serializable
data class CaptureDraft(
    val title: String,
    val startAt: Long? = null,
    val endAt: Long? = null,
    val location: String = "",
    val certain: Boolean = false,
    val deadline: Boolean = false
)

@Serializable
data class CaptureAnalysis(
    val engine: String = "手机本地解析",
    val drafts: List<CaptureDraft> = emptyList(),
    val outbound: String = ""
)

class CaptureAssistant(private val context: Context, private val relay: WanRelayClient) {
    private val json = Json { ignoreUnknownKeys = true }
    private val script by lazy { context.assets.open("capture.js").bufferedReader().use { it.readText() } }

    // The WebView never navigates, exposes a Java interface or loads remote scripts.
    // JSON-encode all untrusted text, including line separators, as a single JS argument.
    @SuppressLint("SetJavaScriptEnabled")
    internal suspend fun local(text: String, image: Boolean, at: Long): CaptureAnalysis {
        val value = JSONObject.quote(text.take(8000)).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        // Chromium's generic result bridge may coerce epoch milliseconds to doubles
        // and turn optional fields into null. Serialize before crossing that bridge.
        val program = script + "\n;JSON.stringify(Shiyu.parsePhoneCapture($value,$image,$at))"
        val response = withContext(Dispatchers.Main) {
            val web = WebView(context.applicationContext)
            try {
                web.settings.apply {
                    blockNetworkLoads = true
                    allowContentAccess = false
                    allowFileAccess = false
                    javaScriptEnabled = true
                }
                withTimeoutOrNull(20000) {
                    suspendCancellableCoroutine<String?> { continuation ->
                        web.evaluateJavascript(program) { if (continuation.isActive) continuation.resume(it) }
                    }
                }
            } finally {
                web.destroy()
            }
        }
        return json.decodeFromString(json.decodeFromString<String>(requireNotNull(response)))
    }

    suspend fun analyze(
        text: String, image: Boolean, at: Long, useDesktop: Boolean,
        jpeg: String? = null, stillAllowed: suspend () -> Boolean = { true }
    ): CaptureAnalysis = withContext(Dispatchers.IO) {
        val local = try {
            local(text, image, at)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            CaptureAnalysis(engine = "本地解析不可用，请更新系统 WebView")
        }
        val fallback = local.copy(outbound = "")
        if (!useDesktop || relay.status.value != WanStatus.CONNECTED || !stillAllowed()) return@withContext fallback
        val request = buildJsonObject {
            if (image && jpeg != null) {
                put("kind", "image")
                put("jpeg", jpeg)
            } else {
                if (local.outbound.isBlank()) return@withContext fallback
                put("kind", if (image) "ocr" else "notification")
                put("text", local.outbound.take(8000))
            }
        }.toString()
        val remote = try {
            val waitMs = if (relay.peers.value.any { it.role == "desktop" }) 32_000L else 6_000L
            withTimeoutOrNull(waitMs) {
                val (status, body) = relay.requestRpc("POST", "/api/v1/agent/capture", request, waitMs + 500)
                if (status == 200) json.decodeFromString<CaptureAnalysis>(body) else null
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        } ?: return@withContext fallback.copy(engine = "电脑未响应 · " + fallback.engine)
        // A model cannot invent a time that silently goes straight onto the calendar.
        remote.copy(outbound = "", drafts = remote.drafts.take(10).map { item ->
            item.copy(title = item.title.take(50), location = item.location.take(100),
                certain = !image && item.certain && local.drafts.any {
                    it.certain && it.startAt == item.startAt && it.endAt == item.endAt
                })
        })
    }
}
