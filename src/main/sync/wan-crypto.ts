import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  isValidWanPairCode,
  normalizeWanPairCode,
  wanEnvelopeSchema,
  wanFrameSchema,
  type WanEnvelope,
  type WanFrame
} from '@shared/sync/wan-protocol'

export interface WanKeys {
  readonly code: string
  readonly topic: string
  readonly encKey: Buffer
  readonly macKey: Buffer
}

function sha256Bytes(input: string | Buffer): Buffer {
  return createHash('sha256').update(input).digest()
}

export function deriveWanKeys(rawPairCode: string): WanKeys {
  if (!isValidWanPairCode(rawPairCode)) {
    throw new Error('无效的跨网配对码')
  }
  const code = normalizeWanPairCode(rawPairCode)
  const topicDigest = sha256Bytes(`pa-wan-v1-topic:${code}`).toString('hex').slice(0, 24)
  return {
    code,
    topic: `pa_wan_v1_${topicDigest}`,
    encKey: sha256Bytes(`pa-wan-v1-enc:${code}`),
    macKey: sha256Bytes(`pa-wan-v1-mac:${code}`)
  }
}

function ctrTransform(encKey: Buffer, nonce: Buffer, input: Buffer): Buffer {
  const out = Buffer.allocUnsafe(input.length)
  const counterBuf = Buffer.allocUnsafe(4)
  let offset = 0
  let counter = 0
  while (offset < input.length) {
    counterBuf.writeUInt32BE(counter, 0)
    const keystream = createHmac('sha256', encKey).update(nonce).update(counterBuf).digest()
    const chunkLen = Math.min(32, input.length - offset)
    for (let i = 0; i < chunkLen; i += 1) {
      out[offset + i] = input[offset + i]! ^ keystream[i]!
    }
    offset += chunkLen
    counter += 1
  }
  return out
}

export function encryptWanEnvelope(
  frame: WanFrame | Record<string, unknown>,
  keys: WanKeys,
  options?: { msgId?: string; nonce?: Buffer }
): WanEnvelope {
  const nonce = options?.nonce ? Buffer.from(options.nonce) : randomBytes(12)
  if (nonce.length !== 12) {
    throw new Error('nonce 必须为 12 字节')
  }
  const plaintext = Buffer.from(JSON.stringify(frame), 'utf-8')
  const ciphertext = ctrTransform(keys.encKey, nonce, plaintext)
  const mac = createHmac('sha256', keys.macKey).update(nonce).update(ciphertext).digest('hex')
  return {
    v: 1,
    id: options?.msgId ?? randomUUID(),
    n: nonce.toString('hex'),
    c: ciphertext.toString('base64'),
    m: mac
  }
}

export function decryptWanEnvelope(rawOrEnvelope: unknown, keys: WanKeys): { envelope: WanEnvelope; frame: WanFrame } | undefined {
  let candidate: unknown = rawOrEnvelope
  if (typeof rawOrEnvelope === 'string') {
    try {
      candidate = JSON.parse(rawOrEnvelope)
    } catch {
      return undefined
    }
  } else if (Buffer.isBuffer(rawOrEnvelope)) {
    try {
      candidate = JSON.parse(rawOrEnvelope.toString('utf-8'))
    } catch {
      return undefined
    }
  }

  const parsedEnv = wanEnvelopeSchema.safeParse(candidate)
  if (!parsedEnv.success) return undefined

  const env = parsedEnv.data
  const nonce = Buffer.from(env.n, 'hex')
  const ciphertext = Buffer.from(env.c, 'base64')
  const expectedMac = createHmac('sha256', keys.macKey).update(nonce).update(ciphertext).digest()
  const actualMac = Buffer.from(env.m, 'hex')
  if (expectedMac.length !== actualMac.length || !timingSafeEqual(expectedMac, actualMac)) {
    return undefined
  }

  const plaintext = ctrTransform(keys.encKey, nonce, ciphertext)
  let decodedJson: unknown
  try {
    decodedJson = JSON.parse(plaintext.toString('utf-8'))
  } catch {
    return undefined
  }

  const parsedFrame = wanFrameSchema.safeParse(decodedJson)
  if (!parsedFrame.success) return undefined
  return { envelope: env, frame: parsedFrame.data }
}
