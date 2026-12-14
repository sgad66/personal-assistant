package com.personalassistant.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class QrPayloadTest {
    @Test
    fun parsesValidPairingQrUri() {
        val uri = "pa-sync://pair?h=192.168.1.10%2C10.0.0.5&p=38517&c=482910&n=My%20Desktop"
        val parsed = QrPayload.parse(uri)
        assertNotNull(parsed)
        assertEquals(listOf("192.168.1.10", "10.0.0.5"), parsed!!.hosts)
        assertEquals(38517, parsed.port)
        assertEquals("482910", parsed.code)
        assertEquals("My Desktop", parsed.desktopName)
    }

    @Test
    fun rejectsMalformedOrNonSixDigitCode() {
        assertNull(QrPayload.parse("https://example.com"))
        assertNull(QrPayload.parse("pa-sync://pair?h=192.168.1.1&p=38517&c=12345"))
        assertNull(QrPayload.parse("pa-sync://pair?h=&p=38517&c=123456"))
        assertNull(QrPayload.parse("pa-sync://pair?h=192.168.1.1&p=99999&c=123456"))
    }
}
