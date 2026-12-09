package com.personalassistant.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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
data class MobileAttachmentPayload(
    val kind: String,
    val mimeType: String,
    val fileName: String,
    val base64: String,
    val durationMs: Int? = null
)

@Serializable
private data class ErrorBody(
    val error: String? = null,
    val errorCode: String? = null
)

class ApiClient {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val shortClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val agentClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var preferredHost: String? = null

    private fun orderedHosts(hosts: List<String>): List<String> {
        val current = preferredHost
        if (current == null || !hosts.contains(current)) return hosts
        return listOf(current) + hosts.filter { it != current }
    }

    suspend fun checkHealth(hosts: List<String>, port: Int): Pair<String, HealthResponse> {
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
                return host to AppJson.decodeFromString(raw)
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
    ): PairCompleteResponse {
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
        return AppJson.decodeFromString(raw)
    }

    suspend fun fetchRevision(config: PairingConfig): RevisionResponse {
        val raw = authedRequest(config, "GET", "/api/v1/revision", null, shortClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun fetchSnapshot(config: PairingConfig): Snapshot {
        val raw = authedRequest(config, "GET", "/api/v1/snapshot", null, shortClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun submitAgent(
        config: PairingConfig,
        clientMessageId: String,
        text: String?,
        attachments: List<MobileAttachmentPayload> = emptyList()
    ): ConversationTurn {
        val body = buildJsonObject {
            put("clientMessageId", clientMessageId)
            if (!text.isNullOrBlank()) put("text", text)
            if (attachments.isNotEmpty()) {
                put("attachments", AppJson.encodeToJsonElement(
                    kotlinx.serialization.builtins.ListSerializer(MobileAttachmentPayload.serializer()),
                    attachments
                ))
            }
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/agent/submit", body, agentClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun resolveAgent(config: PairingConfig, command: JsonObject): ConversationTurn {
        val raw = authedRequest(config, "POST", "/api/v1/agent/resolve", command.toString(), agentClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun deleteMessage(config: PairingConfig, messageId: String) {
        val body = buildJsonObject { put("messageId", messageId) }.toString()
        authedRequest(config, "POST", "/api/v1/agent/delete", body, shortClient)
    }

    suspend fun createEvent(
        config: PairingConfig,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String?,
        note: String?,
        isDeadlineOnly: Boolean = false,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null
    ): EventMutationOutcome {
        val body = buildJsonObject {
            put("title", title)
            put("startAt", startAt)
            put("endAt", endAt)
            if (!location.isNullOrBlank()) put("location", location)
            if (!note.isNullOrBlank()) put("note", note)
            if (isDeadlineOnly) {
                put("isDeadlineOnly", true)
                put("deadlineAt", deadlineAt ?: endAt)
            }
            if (deadlineReminderIntervalHours != null) {
                put("deadlineReminderIntervalHours", deadlineReminderIntervalHours)
            }
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/events/create", body, shortClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun updateEvent(
        config: PairingConfig,
        eventId: String,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String,
        note: String,
        isDeadlineOnly: Boolean? = null,
        deadlineAt: Long? = null,
        deadlineReminderIntervalHours: Int? = null,
        includeDeadlineInterval: Boolean = false
    ): EventMutationOutcome {
        val body = buildJsonObject {
            put("eventId", eventId)
            put("title", title)
            put("startAt", startAt)
            put("endAt", endAt)
            put("location", location)
            put("note", note)
            if (isDeadlineOnly != null) put("isDeadlineOnly", isDeadlineOnly)
            if (deadlineAt != null) put("deadlineAt", deadlineAt)
            if (includeDeadlineInterval) {
                put("deadlineReminderIntervalHours", deadlineReminderIntervalHours)
            }
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/events/update", body, shortClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun updateProactiveSettings(
        config: PairingConfig,
        intervalHours: Int,
        dailyTime: String
    ) {
        val body = buildJsonObject {
            put("deadlineReminderIntervalHours", intervalHours)
            put("deadlineReminderTime", dailyTime)
        }.toString()
        authedRequest(config, "POST", "/api/v1/proactive/update", body, shortClient)
    }

    suspend fun cancelEvent(config: PairingConfig, eventId: String) {
        val body = buildJsonObject { put("eventId", eventId) }.toString()
        authedRequest(config, "POST", "/api/v1/events/cancel", body, shortClient)
    }

    suspend fun createGoal(
        config: PairingConfig,
        title: String,
        instruction: String,
        cadence: String,
        hour: Int,
        minute: Int,
        weekday: Int,
        intervalMinutes: Int
    ): GoalView {
        val body = buildJsonObject {
            put("title", title)
            put("instruction", instruction)
            put("cadence", cadence)
            if (cadence == "interval") {
                put("intervalMinutes", intervalMinutes)
            } else {
                put("hour", hour)
                put("minute", minute)
            }
            if (cadence == "weekly") put("weekday", weekday)
        }.toString()
        val raw = authedRequest(config, "POST", "/api/v1/goals/create", body, shortClient)
        return AppJson.decodeFromString(raw)
    }

    suspend fun setGoalStatus(config: PairingConfig, goalId: String, action: String) {
        val body = buildJsonObject {
            put("goalId", goalId)
            put("action", action)
        }.toString()
        authedRequest(config, "POST", "/api/v1/goals/status", body, shortClient)
    }

    suspend fun deleteGoal(config: PairingConfig, goalId: String) {
        val body = buildJsonObject { put("goalId", goalId) }.toString()
        authedRequest(config, "POST", "/api/v1/goals/delete", body, shortClient)
    }

    suspend fun runGoal(config: PairingConfig, goalId: String) {
        val body = buildJsonObject { put("goalId", goalId) }.toString()
        authedRequest(config, "POST", "/api/v1/goals/run", body, agentClient)
    }

    suspend fun createMemory(config: PairingConfig, content: String, kind: String) {
        val body = buildJsonObject {
            put("content", content)
            put("kind", kind)
        }.toString()
        authedRequest(config, "POST", "/api/v1/memories/create", body, shortClient)
    }

    suspend fun updateMemory(config: PairingConfig, memoryId: String, pinned: Boolean) {
        val body = buildJsonObject {
            put("memoryId", memoryId)
            put("pinned", pinned)
        }.toString()
        authedRequest(config, "POST", "/api/v1/memories/update", body, shortClient)
    }

    suspend fun deleteMemory(config: PairingConfig, memoryId: String) {
        val body = buildJsonObject { put("memoryId", memoryId) }.toString()
        authedRequest(config, "POST", "/api/v1/memories/delete", body, shortClient)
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
        throw lastIo ?: IOException("连不上电脑端，请确认处于同一 Wi-Fi")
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
        if (!deviceId.isNullOrBlank()) {
            builder.header("x-pa-device", deviceId)
        }
        if (!secret.isNullOrBlank()) {
            builder.header("authorization", "Bearer $secret")
        }
        if (method == "POST") {
            val payload = (bodyJson ?: "{}").toRequestBody(jsonMediaType)
            builder.post(payload)
        } else {
            builder.get()
        }
        client.newCall(builder.build()).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (resp.code == 401) {
                throw ApiUnauthorizedException()
            }
            if (!resp.isSuccessful) {
                val parsed = try {
                    AppJson.decodeFromString<ErrorBody>(raw)
                } catch (_: Exception) {
                    null
                }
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
