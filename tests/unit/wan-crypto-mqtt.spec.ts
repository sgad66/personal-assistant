import { describe, expect, it } from 'vitest'
import {
  buildWanPairingUri,
  normalizeWanPairCode,
  parseWanPairingUri
} from '@shared/sync/wan-protocol'
import { decryptWanEnvelope, deriveWanKeys, encryptWanEnvelope } from '../../src/main/sync/wan-crypto'
import {
  decodeMqttPackets,
  decodeRemainingLength,
  encodeConnect,
  encodePingReq,
  encodePublish,
  encodeRemainingLength,
  encodeSubscribe
} from '../../src/main/sync/wan-mqtt'

describe('WAN 端到端加密与 MQTT 编解码', () => {
  const fixedNonce = Buffer.from('000102030405060708090a0b', 'hex')

  it('派生固定跨语言测试向量与加解密一致', () => {
    expect(normalizeWanPairCode('pa-7829ab')).toBe('PA7829AB')
    const keys = deriveWanKeys('PA-7829AB')
    expect(keys.topic).toBe('pa_wan_v1_9094abf8b9ae1080fd768a96')

    const minimalEnv = encryptWanEnvelope(
      { kind: 'chat', text: '你好电脑' },
      keys,
      { msgId: 'vec-min', nonce: fixedNonce }
    )
    expect(minimalEnv).toEqual({
      v: 1,
      id: 'vec-min',
      n: '000102030405060708090a0b',
      c: '+ZP+ZVolhW7rHOhLPSaS977K69kzCe8ZBl11Gazj9EgQZ2nFiA==',
      m: '9e0095cf0bc839390830ecce0de1a1ad061ceae5ff392ec923eda93d2414cff0'
    })

    const frameEnv = encryptWanEnvelope(
      {
        kind: 'chat',
        msgId: 'm1',
        fromId: 'p1',
        fromName: 'Pixel',
        fromRole: 'android',
        text: '你好电脑',
        sentAt: 1700000000000
      },
      keys,
      { msgId: 'vec-full', nonce: fixedNonce }
    )
    expect(frameEnv.c).toBe(
      '+ZP+ZVolhW7rHOhLPSaS96fc9OR1Efff1syykDNiEpKVqpzFz08vMgqxs2HQp4Nb7hjBs6mUJDCKYSfwPv1m9xe5Tgk+8DnPYBfZmWFfAZ/2agvrF1IhGvz9PlygKCvpaDHyzxPHT0Mt7j5pWiuGD+0XVcoAf8zFwQpz/XaivA=='
    )
    expect(frameEnv.m).toBe('9f17c309e906c071e469246f9e57a6f8ea3aec50d680ea0b70439e3ba9b2e250')

    const decoded = decryptWanEnvelope(JSON.stringify(frameEnv), keys)
    expect(decoded?.frame).toEqual({
      kind: 'chat',
      msgId: 'm1',
      fromId: 'p1',
      fromName: 'Pixel',
      fromRole: 'android',
      text: '你好电脑',
      sentAt: 1700000000000
    })
  })

  it('拒绝密文篡改与错误配对码', () => {
    const keys = deriveWanKeys('PA-7829AB')
    const wrongKeys = deriveWanKeys('WRONG99')
    const env = encryptWanEnvelope(
      {
        kind: 'chat',
        msgId: 'm2',
        fromId: 'p1',
        fromName: 'Pixel',
        fromRole: 'android',
        text: '测试密文认证',
        sentAt: 1700000001000
      },
      keys
    )

    expect(decryptWanEnvelope(env, wrongKeys)).toBeUndefined()

    const tamperedCt = Buffer.from(env.c, 'base64')
    tamperedCt[0] = (tamperedCt[0]! ^ 0xff) & 0xff
    expect(decryptWanEnvelope({ ...env, c: tamperedCt.toString('base64') }, keys)).toBeUndefined()
    expect(decryptWanEnvelope({ ...env, m: '0'.repeat(64) }, keys)).toBeUndefined()
  })

  it('正确编解码 MQTT 变长长度与大小包往返', () => {
    for (const len of [0, 40, 127, 128, 4096, 20_000]) {
      const enc = encodeRemainingLength(len)
      const dec = decodeRemainingLength(enc, 0)
      expect(dec).toEqual({ length: len, nextOffset: enc.length })
    }

    const connectPkt = encodeConnect('client-1', 25)
    expect(connectPkt[0]).toBe(0x10)

    const subPkt = encodeSubscribe(7, 'pa_wan_v1_abc', 0)
    expect(subPkt[0]).toBe(0x82)

    expect(encodePingReq()).toEqual(Buffer.from([0xc0, 0x00]))

    const largeBody = Buffer.from('A'.repeat(4096), 'utf-8')
    const pubSmall = encodePublish('t/small', Buffer.from('hello', 'utf-8'))
    const pubLarge = encodePublish('t/large', largeBody)
    const connAck = Buffer.from([0x20, 0x02, 0x00, 0x00])
    const pingResp = Buffer.from([0xd0, 0x00])

    const packets = decodeMqttPackets(Buffer.concat([connAck, pubSmall, pubLarge, pingResp]))
    expect(packets).toHaveLength(4)
    expect(packets[0]).toEqual({ type: 'CONNACK', sessionPresent: false, returnCode: 0 })
    expect(packets[1]).toMatchObject({ type: 'PUBLISH', topic: 't/small' })
    if (packets[1]?.type === 'PUBLISH') {
      expect(packets[1].payload.toString('utf-8')).toBe('hello')
    }
    expect(packets[2]).toMatchObject({ type: 'PUBLISH', topic: 't/large' })
    if (packets[2]?.type === 'PUBLISH') {
      expect(packets[2].payload.length).toBe(4096)
    }
    expect(packets[3]).toEqual({ type: 'PINGRESP' })
  })

  it('正确构建与解析跨网配对 URI', () => {
    const uri = buildWanPairingUri('pa-7829ab', 'My Desktop')
    expect(uri).toBe('pa-sync://wan?c=PA7829AB&n=My%20Desktop')
    expect(parseWanPairingUri(uri)).toEqual({ code: 'PA7829AB', name: 'My Desktop' })
    expect(parseWanPairingUri('7829ab')).toEqual({ code: '7829AB' })
    expect(parseWanPairingUri('123')).toBeUndefined()
  })
})
