import Foundation

public enum MqttPacket: Equatable {
    case connAck(sessionPresent: Bool, returnCode: Int)
    case publish(qos: Int, topic: String, packetId: Int?, payload: Data)
    case pubAck(packetId: Int)
    case subAck(packetId: Int, grantedQos: [Int])
    case pingResp
    case other(packetType: Int)
}

public enum MqttWsCodec {
    public static func encodeRemainingLength(_ length: Int) -> Data {
        var x = max(0, min(268_435_455, length))
        var out = Data()
        repeat {
            var encoded = UInt8(x % 128)
            x /= 128
            if x > 0 { encoded |= 0x80 }
            out.append(encoded)
        } while x > 0
        return out
    }

    public static func decodeRemainingLength(_ buf: Data, startOffset: Int = 1) -> (Int, Int)? {
        var multiplier = 1
        var value = 0
        var offset = startOffset
        while offset < buf.count {
            let encodedByte = Int(buf[offset])
            value += (encodedByte & 0x7F) * multiplier
            offset += 1
            if (encodedByte & 0x80) == 0 {
                return (value, offset)
            }
            multiplier *= 128
            if multiplier > 128 * 128 * 128 { return nil }
        }
        return nil
    }

    private static func writeUtf8Field(_ out: inout Data, _ text: String) {
        let bytes = Data(text.utf8)
        out.append(UInt8((bytes.count >> 8) & 0xFF))
        out.append(UInt8(bytes.count & 0xFF))
        out.append(bytes)
    }

    public static func encodeConnect(clientId: String, keepAliveSec: Int = 25) -> Data {
        var body = Data()
        writeUtf8Field(&body, "MQTT")
        body.append(0x04) // MQTT 3.1.1
        body.append(0x02) // Clean Session
        body.append(UInt8((keepAliveSec >> 8) & 0xFF))
        body.append(UInt8(keepAliveSec & 0xFF))
        writeUtf8Field(&body, clientId)

        var packet = Data([0x10])
        packet.append(encodeRemainingLength(body.count))
        packet.append(body)
        return packet
    }

    public static func encodeSubscribe(packetId: Int, topic: String, qos: Int = 0) -> Data {
        var body = Data()
        body.append(UInt8((packetId >> 8) & 0xFF))
        body.append(UInt8(packetId & 0xFF))
        writeUtf8Field(&body, topic)
        body.append(UInt8(qos & 0x03))

        var packet = Data([0x82])
        packet.append(encodeRemainingLength(body.count))
        packet.append(body)
        return packet
    }

    public static func encodePublish(topic: String, payload: Data, qos: Int = 0, packetId: Int = 1) -> Data {
        var body = Data()
        writeUtf8Field(&body, topic)
        if qos > 0 {
            body.append(UInt8((packetId >> 8) & 0xFF))
            body.append(UInt8(packetId & 0xFF))
        }
        body.append(payload)

        var packet = Data([UInt8(0x30 | ((qos & 0x03) << 1))])
        packet.append(encodeRemainingLength(body.count))
        packet.append(body)
        return packet
    }

    public static func encodePingReq() -> Data {
        Data([0xC0, 0x00])
    }

    public static func decodePackets(_ buf: Data) -> [MqttPacket] {
        var packets: [MqttPacket] = []
        var cursor = 0
        while cursor + 2 <= buf.count {
            let firstByte = Int(buf[cursor])
            let packetType = (firstByte >> 4) & 0x0F
            guard let (remLen, nextOffset) = decodeRemainingLength(buf, startOffset: cursor + 1) else { break }
            var offset = nextOffset
            let packetEnd = offset + remLen
            if packetEnd > buf.count { break }

            if packetType == 2 && remLen >= 2 {
                let flags = Int(buf[offset])
                let code = Int(buf[offset + 1])
                packets.append(.connAck(sessionPresent: (flags & 0x01) == 1, returnCode: code))
            } else if packetType == 3 && remLen >= 2 {
                let qos = (firstByte >> 1) & 0x03
                let topicLen = (Int(buf[offset]) << 8) | Int(buf[offset + 1])
                offset += 2
                if offset + topicLen <= packetEnd {
                    let topic = String(decoding: buf[offset..<(offset + topicLen)], as: UTF8.self)
                    offset += topicLen
                    var pid: Int? = nil
                    if qos > 0 && offset + 2 <= packetEnd {
                        pid = (Int(buf[offset]) << 8) | Int(buf[offset + 1])
                        offset += 2
                    }
                    let payload = Data(buf[offset..<packetEnd])
                    packets.append(.publish(qos: qos, topic: topic, packetId: pid, payload: payload))
                }
            } else if packetType == 4 && remLen >= 2 {
                let pid = (Int(buf[offset]) << 8) | Int(buf[offset + 1])
                packets.append(.pubAck(packetId: pid))
            } else if packetType == 9 && remLen >= 2 {
                let pid = (Int(buf[offset]) << 8) | Int(buf[offset + 1])
                offset += 2
                let granted = (offset..<packetEnd).map { Int(buf[$0]) }
                packets.append(.subAck(packetId: pid, grantedQos: granted))
            } else if packetType == 13 {
                packets.append(.pingResp)
            } else {
                packets.append(.other(packetType: packetType))
            }
            cursor = packetEnd
        }
        return packets
    }
}
