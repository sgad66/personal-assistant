package com.personalassistant.konbini.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiUnauthorizedException(message: String = "设备授权已失效，请重新配对") : Exception(message)
class ApiErrorException(message: String) : Exception(message)

@Serializable
private data class ErrorBody(
    val error: String? = null,
    val errorCode: String? = null
)

class KonbiniApiClient {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val shortClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val agentClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var preferredHost: String? = null

    private fun orderedHosts(hosts: List<String>): List<String> {
        val current = preferredHost
        if (current == null || !hosts.contains(current)) return hosts
        return listOf(current) + hosts.filter { it != current }
    }

    suspend fun checkHealth(hosts: List<String>, port: Int): Pair<String, HealthResponseDto> {
        var lastError: Exception? = null
        for (host in orderedHosts(hosts)) {
            try {
                val raw = executeRaw(
                    client = shortClient,
                    url = "http://$host:$port/sync/v1/health",
                    method = "GET",
                    bodyJson = null,
                    deviceId = null,
                    secret = null
                )
                preferredHost = host
                return host to KonbiniJson.decodeFromString(raw)
            } catch (e: IOException) {
                lastError = e
            }
        }
        throw lastError ?: IOException("无法连接电脑端")
    }

    suspend fun pairComplete(
        hosts: List<String>,
        port: Int,
        code: String,
        deviceId: String,
        deviceName: String
    ): PairCompleteResponseDto {
        val body = buildJsonObject {
            put("pairingCode", code)
            put("deviceId", deviceId)
            put("deviceName", deviceName)
            put("fingerprintConfirm", "")
        }.toString()
        val raw = requestWithFailover(
            hosts = hosts,
            port = port,
            path = "/sync/v1/pair/complete",
            method = "POST",
            bodyJson = body,
            deviceId = null,
            secret = null,
            client = shortClient
        )
        return KonbiniJson.decodeFromString(raw)
    }

    suspend fun fetchRevision(config: PairingConfig): RevisionResponseDto {
        val raw = authedRequest(config, "GET", "/api/v1/revision", null, shortClient)
        return KonbiniJson.decodeFromString(raw)
    }

    suspend fun fetchSnapshot(config: PairingConfig): SnapshotDto {
        val raw = authedRequest(config, "GET", "/api/v1/snapshot", null, shortClient)
        return KonbiniJson.decodeFromString(raw)
    }

    suspend fun submitAgent(
        config: PairingConfig,
        clientMessageId: String,
        text: String?,
        attachments: List<MobileAttachmentPayload> = emptyList()
    ): ConversationTurnDto {
        val body = buildJsonObject {
            put("clientMessageId", clientMessageId)
            if (!text.isNullOrBlank()) put("text", text)
            if (attachments.isNotEmpty()) {
                put(
                    "attachments",
                    KonbiniJson.encodeToJsonElement(
                        ListSerializer(MobileAttachmentPayload.serializer()),
                        attachments
                    )
                )
            }
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/agent/submit", body, agentClient)
        return KonbiniJson.decodeFromString(raw)
    }

    suspend fun createEvent(
        config: PairingConfig,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String? = null,
        note: String? = null
    ): EventMutationOutcomeDto {
        val body = buildJsonObject {
            put("title", title)
            put("startAt", startAt)
            put("endAt", endAt)
            if (!location.isNullOrBlank()) put("location", location)
            if (!note.isNullOrBlank()) put("note", note)
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/events/create", body, shortClient)
        return KonbiniJson.decodeFromString(raw)
    }

    suspend fun cancelEvent(config: PairingConfig, eventId: String) {
        val body = buildJsonObject { put("eventId", eventId) }.toString()
        authedRequest(config, "POST", "/api/v1/events/cancel", body, shortClient)
    }

    suspend fun createMemory(config: PairingConfig, content: String, kind: String = "fact") {
        val body = buildJsonObject {
            put("content", content)
            put("kind", kind)
        }.toString()
        authedRequest(config, "POST", "/api/v1/memories/create", body, shortClient)
    }

    /** Optional lightweight live weather lookup (gracefully returns null when offline). */
    suspend fun fetchLiveWeatherStamp(): String? = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("https://wttr.in/?format=%C+%t&lang=zh-cn")
                .header("User-Agent", "KonbiniReceipt/1.0")
                .get()
                .build()
            shortClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val raw = resp.body?.string()?.trim().orEmpty()
                if (raw.isEmpty() || raw.length > 36 || raw.contains('<')) null else raw.replace("+", "")
            }
        }.getOrNull()
    }

    private suspend fun authedRequest(
        config: PairingConfig,
        method: String,
        path: String,
        bodyJson: String?,
        client: OkHttpClient
    ): String = requestWithFailover(
        hosts = config.hosts,
        port = config.port,
        path = path,
        method = method,
        bodyJson = bodyJson,
        deviceId = config.deviceId,
        secret = config.deviceSecret,
        client = client
    )

    private suspend fun requestWithFailover(
        hosts: List<String>,
        port: Int,
        path: String,
        method: String,
        bodyJson: String?,
        deviceId: String?,
        secret: String?,
        client: OkHttpClient
    ): String {
        var lastIo: IOException? = null
        for (host in orderedHosts(hosts)) {
            try {
                val response = executeRaw(
                    client = client,
                    url = "http://$host:$port$path",
                    method = method,
                    bodyJson = bodyJson,
                    deviceId = deviceId,
                    secret = secret
                )
                preferredHost = host
                return response
            } catch (e: IOException) {
                lastIo = e
            }
        }
        throw lastIo ?: IOException("连不上电脑端，请确认手机与电脑在同一 Wi-Fi")
    }

    private suspend fun executeRaw(
        client: OkHttpClient,
        url: String,
        method: String,
        bodyJson: String?,
        deviceId: String?,
        secret: String?
    ): String = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(url)
        if (!deviceId.isNullOrBlank()) builder.header("x-pa-device", deviceId)
        if (!secret.isNullOrBlank()) builder.header("authorization", "Bearer $secret")
        if (method == "POST") {
            builder.post((bodyJson ?: "{}").toRequestBody(jsonMediaType))
        } else {
            builder.get()
        }
        client.newCall(builder.build()).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (resp.code == 401) throw ApiUnauthorizedException()
            if (!resp.isSuccessful) {
                val parsed = runCatching { KonbiniJson.decodeFromString<ErrorBody>(raw) }.getOrNull()
                val msg = parsed?.error ?: mapErrorCode(parsed?.errorCode) ?: "请求失败 (${resp.code})"
                throw ApiErrorException(msg)
            }
            raw
        }
    }

    private fun mapErrorCode(code: String?): String? = when (code) {
        "E_M_PAIR_CODE_INVALID" -> "配对码不正确，请核对后再试"
        "E_M_PAIR_CODE_EXPIRED" -> "配对码已过期，请在电脑端刷新"
        "E_M_PAIR_LOCKED" -> "错误次数过多，请 10 分钟后再试"
        "E_M_DEVICE_LIMIT" -> "电脑端已达 3 台设备上限，请先移除旧设备"
        "E_M_NOT_ENABLED" -> "电脑端尚未开启「手机互通」"
        "E_M_REVOKED" -> "该设备已被电脑端移除"
        else -> null
    }
}
