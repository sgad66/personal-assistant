package com.personalassistant.mobile.net

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.net.URLDecoder
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

@Serializable
data class WanEnvelope(
    val v: Int,
    val id: String,
    val n: String,
    val c: String,
    val m: String
)

data class WanKeys(
    val code: String,
    val topic: String,
    val encKey: ByteArray,
    val macKey: ByteArray
)

object WanCrypto {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val random = SecureRandom()
    private val validCodeRegex = Regex("^[A-Z0-9]{6,32}$")
    private val hex24Regex = Regex("^[0-9a-f]{24}$")
    private val hex64Regex = Regex("^[0-9a-f]{64}$")

    fun normalizeWanPairCode(raw: String): String =
        raw.replace(Regex("[\\s-]+"), "").uppercase()

    fun isValidWanPairCode(raw: String): Boolean =
        validCodeRegex.matches(normalizeWanPairCode(raw))

    fun parsePairingInput(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("pa-sync://", ignoreCase = true)) {
            val queryPart = trimmed.substringAfter('?', "")
            for (pair in queryPart.split('&')) {
                val eqIdx = pair.indexOf('=')
                if (eqIdx <= 0) continue
                val key = pair.substring(0, eqIdx)
                if (key == "c") {
                    val value = URLDecoder.decode(pair.substring(eqIdx + 1), StandardCharsets.UTF_8.name())
                    val norm = normalizeWanPairCode(value)
                    return if (validCodeRegex.matches(norm)) norm else null
                }
            }
            return null
        }
        val norm = normalizeWanPairCode(trimmed)
        return if (validCodeRegex.matches(norm)) norm else null
    }

    fun deriveWanKeys(rawPairCode: String): WanKeys {
        require(isValidWanPairCode(rawPairCode)) { "无效的跨网配对码" }
        val code = normalizeWanPairCode(rawPairCode)
        val topicDigest = sha256("pa-wan-v1-topic:$code".toByteArray(StandardCharsets.UTF_8))
        val topicHex = toHexLower(topicDigest).substring(0, 24)
        return WanKeys(
            code = code,
            topic = "pa_wan_v1_$topicHex",
            encKey = sha256("pa-wan-v1-enc:$code".toByteArray(StandardCharsets.UTF_8)),
            macKey = sha256("pa-wan-v1-mac:$code".toByteArray(StandardCharsets.UTF_8))
        )
    }

    fun encryptEnvelope(
        plaintextJson: String,
        keys: WanKeys,
        msgId: String = UUID.randomUUID().toString(),
        fixedNonce: ByteArray? = null
    ): WanEnvelope {
        val nonce = fixedNonce?.copyOf() ?: ByteArray(12).also { random.nextBytes(it) }
        require(nonce.size == 12) { "nonce 必须为 12 字节" }

        val pt = plaintextJson.toByteArray(StandardCharsets.UTF_8)
        val ct = ctrTransform(keys.encKey, nonce, pt)
        val macInput = ByteArray(nonce.size + ct.size)
        System.arraycopy(nonce, 0, macInput, 0, nonce.size)
        System.arraycopy(ct, 0, macInput, nonce.size, ct.size)
        val macHex = toHexLower(hmacSha256(keys.macKey, macInput))

        return WanEnvelope(
            v = 1,
            id = msgId,
            n = toHexLower(nonce),
            c = Base64.getEncoder().encodeToString(ct),
            m = macHex
        )
    }

    fun encodeEnvelopeJson(envelope: WanEnvelope): String = json.encodeToString(envelope)

    fun decryptEnvelope(rawJson: String, keys: WanKeys): Pair<WanEnvelope, String>? {
        val env = try {
            json.decodeFromString<WanEnvelope>(rawJson)
        } catch (_: Exception) {
            return null
        }
        if (env.v != 1 || env.id.isEmpty() || !hex24Regex.matches(env.n) || !hex64Regex.matches(env.m)) {
            return null
        }
        val nonce = fromHex(env.n) ?: return null
        val ct = try {
            Base64.getDecoder().decode(env.c)
        } catch (_: Exception) {
            return null
        }
        val actualMac = fromHex(env.m) ?: return null
        val macInput = ByteArray(nonce.size + ct.size)
        System.arraycopy(nonce, 0, macInput, 0, nonce.size)
        System.arraycopy(ct, 0, macInput, nonce.size, ct.size)
        val expectedMac = hmacSha256(keys.macKey, macInput)

        if (!MessageDigest.isEqual(expectedMac, actualMac)) {
            return null
        }

        val pt = ctrTransform(keys.encKey, nonce, ct)
        return env to String(pt, StandardCharsets.UTF_8)
    }

    private fun ctrTransform(encKey: ByteArray, nonce: ByteArray, input: ByteArray): ByteArray {
        val out = ByteArray(input.size)
        val macInput = ByteArray(nonce.size + 4)
        System.arraycopy(nonce, 0, macInput, 0, nonce.size)
        val counterBuf = ByteBuffer.allocate(4)

        var offset = 0
        var counter = 0
        while (offset < input.size) {
            counterBuf.clear()
            counterBuf.putInt(counter)
            System.arraycopy(counterBuf.array(), 0, macInput, nonce.size, 4)
            val keystream = hmacSha256(encKey, macInput)
            val chunkLen = minOf(32, input.size - offset)
            for (i in 0 until chunkLen) {
                out[offset + i] = (input[offset + i].toInt() xor keystream[i].toInt()).toByte()
            }
            offset += chunkLen
            counter += 1
        }
        return out
    }

    private fun sha256(input: ByteArray): ByteArray =
        MessageDigest.getInstance("SHA-256").digest(input)

    private fun hmacSha256(key: ByteArray, input: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(input)
    }

    private fun toHexLower(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xff
            sb.append("0123456789abcdef"[v ushr 4])
            sb.append("0123456789abcdef"[v and 0x0f])
        }
        return sb.toString()
    }

    private fun fromHex(hex: String): ByteArray? {
        if (hex.length % 2 != 0) return null
        val out = ByteArray(hex.length / 2)
        for (i in out.indices) {
            val hi = hex[i * 2].digitToIntOrNull(16) ?: return null
            val lo = hex[i * 2 + 1].digitToIntOrNull(16) ?: return null
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }
}
