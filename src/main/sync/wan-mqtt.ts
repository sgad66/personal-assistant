export type MqttPacket =
  | { readonly type: 'CONNACK'; readonly sessionPresent: boolean; readonly returnCode: number }
  | { readonly type: 'PUBLISH'; readonly qos: number; readonly topic: string; readonly packetId?: number; readonly payload: Buffer }
  | { readonly type: 'PUBACK'; readonly packetId: number }
  | { readonly type: 'SUBACK'; readonly packetId: number; readonly grantedQos: number[] }
  | { readonly type: 'PINGRESP' }
  | { readonly type: 'OTHER'; readonly packetType: number }

export function encodeRemainingLength(length: number): Buffer {
  if (!Number.isInteger(length) || length < 0 || length > 268_435_455) {
    throw new Error(`MQTT Remaining Length 越界: ${length}`)
  }
  const bytes: number[] = []
  let x = length
  do {
    let encoded = x % 128
    x = Math.floor(x / 128)
    if (x > 0) encoded |= 0x80
    bytes.push(encoded)
  } while (x > 0)
  return Buffer.from(bytes)
}

export function decodeRemainingLength(buf: Buffer, startOffset = 1): { length: number; nextOffset: number } | undefined {
  let multiplier = 1
  let value = 0
  let offset = startOffset
  while (offset < buf.length) {
    const encodedByte = buf[offset]!
    value += (encodedByte & 0x7f) * multiplier
    offset += 1
    if ((encodedByte & 0x80) === 0) {
      return { length: value, nextOffset: offset }
    }
    multiplier *= 128
    if (multiplier > 128 * 128 * 128) return undefined
  }
  return undefined
}

function encodeUtf8Field(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf-8')
  const header = Buffer.allocUnsafe(2)
  header.writeUInt16BE(bytes.length, 0)
  return Buffer.concat([header, bytes])
}

export function encodeConnect(clientId: string, keepAliveSec = 25): Buffer {
  const protocolName = encodeUtf8Field('MQTT')
  const fixedMeta = Buffer.from([
    0x04, // MQTT 3.1.1
    0x02, // Clean Session
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff
  ])
  const clientField = encodeUtf8Field(clientId)
  const variableAndPayload = Buffer.concat([protocolName, fixedMeta, clientField])
  return Buffer.concat([Buffer.from([0x10]), encodeRemainingLength(variableAndPayload.length), variableAndPayload])
}

export function encodeSubscribe(packetId: number, topic: string, qos: 0 | 1 = 0): Buffer {
  const idBuf = Buffer.allocUnsafe(2)
  idBuf.writeUInt16BE(packetId & 0xffff, 0)
  const topicField = encodeUtf8Field(topic)
  const payload = Buffer.concat([idBuf, topicField, Buffer.from([qos])])
  return Buffer.concat([Buffer.from([0x82]), encodeRemainingLength(payload.length), payload])
}

export function encodePublish(topic: string, payload: Buffer | string, qos: 0 | 1 = 0, packetId = 1): Buffer {
  const topicField = encodeUtf8Field(topic)
  const body = typeof payload === 'string' ? Buffer.from(payload, 'utf-8') : payload
  const parts: Buffer[] = [topicField]
  if (qos > 0) {
    const idBuf = Buffer.allocUnsafe(2)
    idBuf.writeUInt16BE(packetId & 0xffff, 0)
    parts.push(idBuf)
  }
  parts.push(body)
  const variableAndPayload = Buffer.concat(parts)
  const headerByte = 0x30 | ((qos & 0x03) << 1)
  return Buffer.concat([Buffer.from([headerByte]), encodeRemainingLength(variableAndPayload.length), variableAndPayload])
}

export function encodePingReq(): Buffer {
  return Buffer.from([0xc0, 0x00])
}

export function decodeMqttPackets(buf: Buffer): MqttPacket[] {
  const packets: MqttPacket[] = []
  let cursor = 0

  while (cursor < buf.length) {
    if (cursor + 2 > buf.length) break
    const firstByte = buf[cursor]!
    const packetType = (firstByte >> 4) & 0x0f
    const rem = decodeRemainingLength(buf, cursor + 1)
    if (!rem) break
    const packetEnd = rem.nextOffset + rem.length
    if (packetEnd > buf.length) break

    let offset = rem.nextOffset
    if (packetType === 2 && rem.length >= 2) {
      packets.push({
        type: 'CONNACK',
        sessionPresent: (buf[offset]! & 0x01) === 1,
        returnCode: buf[offset + 1]!
      })
    } else if (packetType === 3 && rem.length >= 2) {
      const qos = (firstByte >> 1) & 0x03
      const topicLen = buf.readUInt16BE(offset)
      offset += 2
      if (offset + topicLen <= packetEnd) {
        const topic = buf.subarray(offset, offset + topicLen).toString('utf-8')
        offset += topicLen
        let packetId: number | undefined
        if (qos > 0 && offset + 2 <= packetEnd) {
          packetId = buf.readUInt16BE(offset)
          offset += 2
        }
        const payload = Buffer.from(buf.subarray(offset, packetEnd))
        packets.push({ type: 'PUBLISH', qos, topic, ...(packetId !== undefined ? { packetId } : {}), payload })
      }
    } else if (packetType === 4 && rem.length >= 2) {
      packets.push({ type: 'PUBACK', packetId: buf.readUInt16BE(offset) })
    } else if (packetType === 9 && rem.length >= 2) {
      const packetId = buf.readUInt16BE(offset)
      offset += 2
      const grantedQos = Array.from(buf.subarray(offset, packetEnd))
      packets.push({ type: 'SUBACK', packetId, grantedQos })
    } else if (packetType === 13) {
      packets.push({ type: 'PINGRESP' })
    } else {
      packets.push({ type: 'OTHER', packetType })
    }

    cursor = packetEnd
  }

  return packets
}
