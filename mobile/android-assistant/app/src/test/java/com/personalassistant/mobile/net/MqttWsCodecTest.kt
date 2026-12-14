package com.personalassistant.mobile.net

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class MqttWsCodecTest {

    @Test
    fun encodesAndDecodesVariableLengthIntegers() {
        for (len in listOf(0, 40, 127, 128, 4096, 20_000)) {
            val encoded = MqttWsCodec.encodeRemainingLength(len)
            val decoded = MqttWsCodec.decodeRemainingLength(encoded, 0)
            assertEquals(len to encoded.size, decoded)
        }
    }

    @Test
    fun roundTripsConnectSubscribeSmallAndLargePublishPackets() {
        val connect = MqttWsCodec.encodeConnect("android-1", 25)
        assertEquals(0x10, connect[0].toInt() and 0xff)

        val sub = MqttWsCodec.encodeSubscribe(12, "pa_wan_v1_abc", 0)
        assertEquals(0x82, sub[0].toInt() and 0xff)

        assertArrayEquals(byteArrayOf(0xc0.toByte(), 0x00), MqttWsCodec.encodePingReq())

        val largeBytes = "B".repeat(4096).toByteArray(StandardCharsets.UTF_8)
        val pubSmall = MqttWsCodec.encodePublish("t/small", "hi".toByteArray(StandardCharsets.UTF_8))
        val pubLarge = MqttWsCodec.encodePublish("t/large", largeBytes)
        val connAck = byteArrayOf(0x20, 0x02, 0x00, 0x00)
        val pingResp = byteArrayOf(0xd0.toByte(), 0x00)

        val packets = MqttWsCodec.decodePackets(connAck + pubSmall + pubLarge + pingResp)
        assertEquals(4, packets.size)
        assertTrue(packets[0] is MqttPacket.ConnAck)
        assertEquals("hi", String((packets[1] as MqttPacket.Publish).payload, StandardCharsets.UTF_8))
        assertEquals(4096, (packets[2] as MqttPacket.Publish).payload.size)
        assertTrue(packets[3] is MqttPacket.PingResp)
    }
}
