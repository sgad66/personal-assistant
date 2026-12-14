package com.personalassistant.mobile.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Base64
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class AiSettings(
    val endpoint: String = "", val model: String = "", val vision: String = "",
    val speech: String = "", val enabled: Boolean = false
) {
    fun checked(): AiSettings {
        val url = endpoint.toHttpUrlOrNull()
        require(url != null && url.isHttps && url.username.isEmpty() && url.password.isEmpty() &&
            url.query == null && url.fragment == null) { "请输入 HTTPS 接口根地址，例如 https://example.com/v1" }
        require(model.isNotBlank()) { "请填写模型名称" }
        return copy(endpoint = url.toString().trimEnd('/'))
    }
}

@Serializable
data class EventProposal(val title: String, val start: String, val end: String, val location: String? = null) {
    fun event(): ScheduleEvent {
        fun time(value: String) = LocalDateTime.parse(value).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        return ScheduleEvent(title = title.trim(), startAt = time(start), endAt = time(end), location = location)
            .also { require(it.title.length in 1..120 && it.endAt > it.startAt) }
    }
}

fun parseAiReply(raw: String): Pair<String, ScheduleEvent?> {
    val suffix = raw.substringAfterLast("【日程】", "").trim()
    val event = runCatching { AppJson.decodeFromString<EventProposal>(suffix).event() }.getOrNull()
    return if (event == null) raw to null else raw.substringBeforeLast("【日程】").trim().ifEmpty { "请确认日程" } to event
}

class PhoneAi(context: Context) {
    private val prefs = context.getSharedPreferences("phone_ai", Context.MODE_PRIVATE)
    private val alias = "pa.mobile.provider"
    val settings = MutableStateFlow(runCatching {
        AppJson.decodeFromString<AiSettings>(prefs.getString("settings", null)!!).checked()
    }.getOrDefault(AiSettings()))
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .callTimeout(100, TimeUnit.SECONDS).build()

    private fun secret(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
            generateKey()
        }
    }

    fun save(input: AiSettings, key: String) {
        val value = input.checked()
        val edit = prefs.edit()
        if (key.isNotBlank()) {
            val aes = Cipher.getInstance("AES/GCM/NoPadding")
            aes.init(Cipher.ENCRYPT_MODE, secret())
            aes.updateAAD(value.endpoint.toByteArray())
            edit.putString("key", Base64.getEncoder().encodeToString(aes.iv + aes.doFinal(key.trim().toByteArray())))
        } else require(settings.value.endpoint == value.endpoint && prefs.contains("key")) { "请为此地址填写密钥" }
        check(edit.putString("settings", AppJson.encodeToString(value)).commit()) { "无法保存设置" }
        settings.value = value
    }

    fun clear() {
        prefs.edit().clear().apply()
        settings.value = AiSettings()
        runCatching { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(alias) }
    }

    private fun request(config: AiSettings, path: String, body: RequestBody): JsonObject {
        val token = runCatching {
            val data = Base64.getDecoder().decode(prefs.getString("key", null))
            val aes = Cipher.getInstance("AES/GCM/NoPadding")
            aes.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, data, 0, 12))
            aes.updateAAD(config.endpoint.toByteArray())
            String(aes.doFinal(data, 12, data.size - 12))
        }.getOrElse { error("请重新保存手机 AI 密钥") }
        val call = Request.Builder().url(config.endpoint + path).post(body).header("Authorization", "Bearer $token").build()
        http.newCall(call).execute().use { response ->
            check(response.isSuccessful) { "模型服务返回 HTTP ${response.code}，请检查地址、密钥与模型权限" }
            val source = response.body?.source() ?: error("模型未返回内容")
            check(!source.request(2_000_001)) { "模型返回的内容过长" }
            return AppJson.parseToJsonElement(source.readUtf8()).jsonObject
        }
    }

    suspend fun ask(prompt: String, system: String, attachment: MobileAttachmentPayload? = null,
                    history: List<ConversationMessageDto> = emptyList()): String = withContext(Dispatchers.IO) {
        val config = settings.value
        check(config.enabled) { "请在「我的」配置并开启手机 AI" }
        val image = attachment?.takeIf { it.kind == "image" }
        val question = if (attachment?.kind == "voice") {
            check(config.speech.isNotBlank()) { "请先配置语音转写模型" }
            val audio = Base64.getDecoder().decode(attachment.base64).toRequestBody("audio/mp4".toMediaType())
            val form = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("model", config.speech)
                .addFormDataPart("file", "voice.m4a", audio).build()
            request(config, "/audio/transcriptions", form)["text"]?.jsonPrimitive?.contentOrNull ?: error("未识别到语音")
        } else prompt.ifBlank { "请识别图中内容，提取明确的日程。" }
        val json = buildJsonObject {
            put("model", if (image != null) config.vision.ifBlank { config.model } else config.model)
            putJsonArray("messages") {
                addJsonObject { put("role", "system"); put("content", system) }
                history.takeLast(6).forEach { m -> addJsonObject { put("role", m.role); put("content", m.content.take(2000)) } }
                addJsonObject {
                    put("role", "user")
                    if (image == null) put("content", question) else putJsonArray("content") {
                        addJsonObject { put("type", "text"); put("text", question) }
                        addJsonObject {
                            put("type", "image_url")
                            putJsonObject("image_url") { put("url", "data:image/jpeg;base64," + image.base64) }
                        }
                    }
                }
            }
        }
        val result = request(config, "/chat/completions", json.toString().toRequestBody("application/json".toMediaType()))
        result["choices"]?.jsonArray?.firstOrNull()?.jsonObject?.get("message")?.jsonObject
            ?.get("content")?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() } ?: error("模型未返回文字")
    }
}
