import { z } from 'zod'

export const WAN_RELAYS = [
  { id: 'emqx', label: 'EMQX 跨网中继', kind: 'mqtt', url: 'wss://broker.emqx.io:8084/mqtt' },
  { id: 'hivemq', label: 'HiveMQ 备用中继', kind: 'mqtt', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { id: 'ntfy', label: 'Ntfy 443 穿透中继', kind: 'ntfy', url: 'https://ntfy.sh' }
] as const

export type WanRelayKind = (typeof WAN_RELAYS)[number]['kind']

const WAN_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export function normalizeWanPairCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase()
}

export function isValidWanPairCode(raw: string): boolean {
  const code = normalizeWanPairCode(raw)
  return /^[A-Z0-9]{6,32}$/.test(code)
}

export function generateWanPairCode(length = 6): string {
  const bytes = new Uint8Array(length)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += WAN_CODE_ALPHABET[bytes[i]! % WAN_CODE_ALPHABET.length]
  }
  return out
}

export function buildWanPairingUri(code: string, desktopName: string): string {
  const normalized = normalizeWanPairCode(code)
  return `pa-sync://wan?c=${encodeURIComponent(normalized)}&n=${encodeURIComponent(desktopName)}`
}

export function parseWanPairingUri(raw: string): { code: string; name?: string } | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('pa-sync://')) {
    try {
      const normalizedUrl = trimmed.replace('pa-sync://', 'https://local.invalid/')
      const url = new URL(normalizedUrl)
      const c = url.searchParams.get('c')
      if (!c || !isValidWanPairCode(c)) return undefined
      const name = url.searchParams.get('n')?.trim() || undefined
      return { code: normalizeWanPairCode(c), ...(name ? { name } : {}) }
    } catch {
      return undefined
    }
  }
  if (!isValidWanPairCode(trimmed)) return undefined
  return { code: normalizeWanPairCode(trimmed) }
}

export const wanEnvelopeSchema = z
  .object({
    v: z.literal(1),
    id: z.string().min(1).max(128),
    n: z.string().regex(/^[0-9a-f]{24}$/),
    c: z.string(),
    m: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()

export type WanEnvelope = z.infer<typeof wanEnvelopeSchema>

export const wanFrameSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('presence'),
      fromId: z.string().min(1).max(128),
      fromName: z.string().min(1).max(80),
      role: z.enum(['desktop', 'android']),
      revision: z.number().int().min(0),
      sentAt: z.number().int().min(0)
    })
    .strict(),
  z
    .object({
      kind: z.literal('chat'),
      msgId: z.string().min(1).max(128),
      fromId: z.string().min(1).max(128),
      fromName: z.string().min(1).max(80),
      fromRole: z.enum(['desktop', 'android']),
      text: z.string().min(1).max(4000),
      sentAt: z.number().int().min(0)
    })
    .strict(),
  z
    .object({
      kind: z.literal('chat_ack'),
      msgId: z.string().min(1).max(128),
      fromId: z.string().min(1).max(128),
      ackAt: z.number().int().min(0)
    })
    .strict(),
  z
    .object({
      kind: z.literal('rpc_req'),
      reqId: z.string().min(1).max(128),
      fromId: z.string().min(1).max(128),
      method: z.enum(['GET', 'POST']),
      path: z.string().min(1).max(200),
      body: z.string().max(1_000_000).optional()
    })
    .strict(),
  z
    .object({
      kind: z.literal('rpc_res'),
      reqId: z.string().min(1).max(128),
      status: z.number().int().min(100).max(599),
      body: z.string().max(4_000_000)
    })
    .strict(),
  z
    .object({
      kind: z.literal('state_push'),
      fromId: z.string().min(1).max(128),
      revision: z.number().int().min(0),
      reason: z.string().min(1).max(120)
    })
    .strict()
])

export type WanFrame = z.infer<typeof wanFrameSchema>

export type WanConnectionStatus = 'disabled' | 'connecting' | 'connected' | 'reconnecting' | 'error'

export interface WanPeerView {
  readonly deviceId: string
  readonly name: string
  readonly role: 'desktop' | 'android'
  readonly lastSeenAt: number
}

export interface WanChatMessage {
  readonly msgId: string
  readonly fromId: string
  readonly fromName: string
  readonly fromRole: 'desktop' | 'android'
  readonly text: string
  readonly sentAt: number
  readonly delivered?: boolean
}

export interface WanSyncStateView {
  readonly enabled: boolean
  readonly pairCode: string
  readonly pairingUri: string
  readonly qrDataUrl?: string
  readonly status: WanConnectionStatus
  readonly activeRelay?: string
  readonly lastError?: string
  readonly peers: readonly WanPeerView[]
  readonly messages: readonly WanChatMessage[]
}
