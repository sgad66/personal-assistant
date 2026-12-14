package com.personalassistant.mobile.net

import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets

sealed class MqttPacket {
    data class ConnAck(val sessionPresent: Boolean, val returnCode: Int) : MqttPacket()
    data class Publish(val qos: Int, val topic: String, val packetId: Int?, val payload: ByteArray) : MqttPacket()
    data class PubAck(val packetId: Int) : MqttPacket()
    data class SubAck(val packetId: Int, val grantedQos: List<Int>) : MqttPacket()
    data object PingResp : MqttPacket()
    data class Other(val packetType: Int) : MqttPacket()
}

object MqttWsCodec {
    fun encodeRemainingLength(length: Int): ByteArray {
        require(length in 0..268_435_455) { "MQTT Remaining Length 越界: $length" }
        val out = ByteArrayOutputStream(4)
        var x = length
        do {
            var encoded = x % 128
            x /= 128
            if (x > 0) encoded = encoded or 0x80
            out.write(encoded)
        } while (x > 0)
        return out.toByteArray()
    }

    fun decodeRemainingLength(buf: ByteArray, startOffset: Int = 1): Pair<Int, Int>? {
        var multiplier = 1
        var value = 0
        var offset = startOffset
        while (offset < buf.size) {
            val encodedByte = buf[offset].toInt() and 0xff
            value += (encodedByte and 0x7f) * multiplier
            offset += 1
            if ((encodedByte and 0x80) == 0) {
                return value to offset
            }
            multiplier *= 128
            if (multiplier > 128 * 128 * 128) return null
        }
        return null
    }

    private fun writeUtf8Field(out: ByteArrayOutputStream, text: String) {
        val bytes = text.toByteArray(StandardCharsets.UTF_8)
        out.write((bytes.size ushr 8) and 0xff)
        out.write(bytes.size and 0xff)
        out.write(bytes)
    }

    fun encodeConnect(clientId: String, keepAliveSec: Int = 25): ByteArray {
        val body = ByteArrayOutputStream()
        writeUtf8Field(body, "MQTT")
        body.write(0x04) // MQTT 3.1.1
        body.write(0x02) // Clean Session
        body.write((keepAliveSec ushr 8) and 0xff)
        body.write(keepAliveSec and 0xff)
        writeUtf8Field(body, clientId)

        val payload = body.toByteArray()
        val packet = ByteArrayOutputStream()
        packet.write(0x10)
        packet.write(encodeRemainingLength(payload.size))
        packet.write(payload)
        return packet.toByteArray()
    }

    fun encodeSubscribe(packetId: Int, topic: String, qos: Int = 0): ByteArray {
        val body = ByteArrayOutputStream()
        body.write((packetId ushr 8) and 0xff)
        body.write(packetId and 0xff)
        writeUtf8Field(body, topic)
        body.write(qos and 0x03)

        val payload = body.toByteArray()
        val packet = ByteArrayOutputStream()
        packet.write(0x82)
        packet.write(encodeRemainingLength(payload.size))
        packet.write(payload)
        return packet.toByteArray()
    }

    fun encodePublish(topic: String, payload: ByteArray, qos: Int = 0, packetId: Int = 1): ByteArray {
        val body = ByteArrayOutputStream()
        writeUtf8Field(body, topic)
        if (qos > 0) {
            body.write((packetId ushr 8) and 0xff)
            body.write(packetId and 0xff)
        }
        body.write(payload)

        val variableAndPayload = body.toByteArray()
        val packet = ByteArrayOutputStream()
        packet.write(0x30 or ((qos and 0x03) shl 1))
        packet.write(encodeRemainingLength(variableAndPayload.size))
        packet.write(variableAndPayload)
        return packet.toByteArray()
    }

    fun encodePingReq(): ByteArray = byteArrayOf(0xc0.toByte(), 0x00)

    fun decodePackets(buf: ByteArray): List<MqttPacket> {
        val packets = mutableListOf<MqttPacket>()
        var cursor = 0

        while (cursor + 2 <= buf.size) {
            val firstByte = buf[cursor].toInt() and 0xff
            val packetType = (firstByte ushr 4) and 0x0f
            val rem = decodeRemainingLength(buf, cursor + 1) ?: break
            val remLen = rem.first
            var offset = rem.second
            val packetEnd = offset + remLen
            if (packetEnd > buf.size) break

            when {
                packetType == 2 && remLen >= 2 -> {
                    val flags = buf[offset].toInt() and 0xff
                    val returnCode = buf[offset + 1].toInt() and 0xff
                    packets.add(MqttPacket.ConnAck((flags and 0x01) == 1, returnCode))
                }
                packetType == 3 && remLen >= 2 -> {
                    val qos = (firstByte ushr 1) and 0x03
                    val topicLen = ((buf[offset].toInt() and 0xff) shl 8) or (buf[offset + 1].toInt() and 0xff)
                    offset += 2
                    if (offset + topicLen <= packetEnd) {
                        val topic = String(buf, offset, topicLen, StandardCharsets.UTF_8)
                        offset += topicLen
                        var packetId: Int? = null
                        if (qos > 0 && offset + 2 <= packetEnd) {
                            packetId = ((buf[offset].toInt() and 0xff) shl 8) or (buf[offset + 1].toInt() and 0xff)
                            offset += 2
                        }
                        val payload = buf.copyOfRange(offset, packetEnd)
                        packets.add(MqttPacket.Publish(qos, topic, packetId, payload))
                    }
                }
                packetType == 4 && remLen >= 2 -> {
                    val packetId = ((buf[offset].toInt() and 0xff) shl 8) or (buf[offset + 1].toInt() and 0xff)
                    packets.add(MqttPacket.PubAck(packetId))
                }
                packetType == 9 && remLen >= 2 -> {
                    val packetId = ((buf[offset].toInt() and 0xff) shl 8) or (buf[offset + 1].toInt() and 0xff)
                    offset += 2
                    val granted = (offset until packetEnd).map { buf[it].toInt() and 0xff }
                    packets.add(MqttPacket.SubAck(packetId, granted))
                }
                packetType == 13 -> packets.add(MqttPacket.PingResp)
                else -> packets.add(MqttPacket.Other(packetType))
            }

            cursor = packetEnd
        }

        return packets
    }
}
