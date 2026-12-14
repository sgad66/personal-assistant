package com.personalassistant.mobile.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class WanCryptoTest {
    private val fixedNonce = byteArrayOf(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11)

    @Test
    fun matchesDesktopGoldenVectorAndRoundTrips() {
        assertEquals("PA7829AB", WanCrypto.normalizeWanPairCode("pa-7829ab"))
        val keys = WanCrypto.deriveWanKeys("PA-7829AB")
        assertEquals("pa_wan_v1_9094abf8b9ae1080fd768a96", keys.topic)

        val plaintext = """{"kind":"chat","msgId":"m1","fromId":"p1","fromName":"Pixel","fromRole":"android","text":"你好电脑","sentAt":1700000000000}"""
        val env = WanCrypto.encryptEnvelope(plaintext, keys, msgId = "vec-full", fixedNonce = fixedNonce)

        assertEquals(
            "+ZP+ZVolhW7rHOhLPSaS96fc9OR1Efff1syykDNiEpKVqpzFz08vMgqxs2HQp4Nb7hjBs6mUJDCKYSfwPv1m9xe5Tgk+8DnPYBfZmWFfAZ/2agvrF1IhGvz9PlygKCvpaDHyzxPHT0Mt7j5pWiuGD+0XVcoAf8zFwQpz/XaivA==",
            env.c
        )
        assertEquals("9f17c309e906c071e469246f9e57a6f8ea3aec50d680ea0b70439e3ba9b2e250", env.m)

        val decoded = WanCrypto.decryptEnvelope(WanCrypto.encodeEnvelopeJson(env), keys)
        assertNotNull(decoded)
        assertEquals(plaintext, decoded!!.second)
    }

    @Test
    fun rejectsTamperedCiphertextAndWrongCode() {
        val keys = WanCrypto.deriveWanKeys("PA-7829AB")
        val wrongKeys = WanCrypto.deriveWanKeys("WRONG99")
        val env = WanCrypto.encryptEnvelope("""{"kind":"chat","text":"hello"}""", keys, msgId = "t1")

        assertNull(WanCrypto.decryptEnvelope(WanCrypto.encodeEnvelopeJson(env), wrongKeys))

        val tampered = env.copy(m = "0".repeat(64))
        assertNull(WanCrypto.decryptEnvelope(WanCrypto.encodeEnvelopeJson(tampered), keys))
    }

    @Test
    fun parsesPairingUriAndDirectCode() {
        assertEquals("PA7829AB", WanCrypto.parsePairingInput("pa-sync://wan?c=PA7829AB&n=Desktop"))
        assertEquals("7829AB", WanCrypto.parsePairingInput("7829-ab"))
        assertNull(WanCrypto.parsePairingInput("123"))
    }
}
