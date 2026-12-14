import { randomUUID } from 'node:crypto'
import {
  WAN_RELAYS,
  type WanChatMessage,
  type WanConnectionStatus,
  type WanFrame,
  type WanPeerView
} from '@shared/sync/wan-protocol'
import { decryptWanEnvelope, deriveWanKeys, encryptWanEnvelope, type WanKeys } from './wan-crypto'
import { decodeMqttPackets, encodeConnect, encodePingReq, encodePublish, encodeSubscribe } from './wan-mqtt'

export interface WanSocketLike {
  binaryType: string
  readyState: number
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onerror: ((ev: unknown) => void) | null
  onclose: ((ev: unknown) => void) | null
  send(data: string | Uint8Array): void
  close(): void
}

export interface WanRpcResponse {
  readonly status: number
  readonly body: unknown
}

export interface WanRelayClientOptions {
  readonly deviceId: string
  readonly deviceName: string
  readonly getRevision: () => number
  readonly handleRpc: (req: {
    method: 'GET' | 'POST'
    path: string
    body?: string
    fromId: string
  }) => Promise<WanRpcResponse>
  readonly initialMessages?: readonly WanChatMessage[]
  readonly onMessagesChanged?: (messages: readonly WanChatMessage[]) => void
  readonly onStateChanged?: () => void
  readonly clock?: () => number
  readonly webSocketFactory?: (url: string, protocols?: string | string[]) => WanSocketLike
  readonly fetchImpl?: typeof fetch
  readonly reconnectDelayMs?: number
  readonly connectTimeoutMs?: number
}

const PEER_TTL_MS = 45_000
const SEEN_ID_LIMIT = 300
const MAX_MESSAGES = 100

function toBuffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data))
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (typeof data === 'string') return Buffer.from(data, 'utf-8')
  return Buffer.alloc(0)
}

export class WanRelayClient {
  private enabled = false
  private keys: WanKeys | undefined
  private status: WanConnectionStatus = 'disabled'
  private activeRelayLabel: string | undefined
  private lastError: string | undefined
  private relayIndex = 0
  private socket: WanSocketLike | undefined
  private pingTimer: NodeJS.Timeout | undefined
  private presenceTimer: NodeJS.Timeout | undefined
  private reconnectTimer: NodeJS.Timeout | undefined
  private connectTimer: NodeJS.Timeout | undefined
  private readonly peers = new Map<string, WanPeerView>()
  private readonly seenIds: string[] = []
  private readonly seenSet = new Set<string>()
  private messages: WanChatMessage[]
  private nextPacketId = 1
  private generation = 0

  private readonly clock: () => number
  private readonly wsFactory: (url: string, protocols?: string | string[]) => WanSocketLike
  private readonly fetchImpl: typeof fetch
  private readonly reconnectDelayMs: number
  private readonly connectTimeoutMs: number

  constructor(private readonly options: WanRelayClientOptions) {
    this.clock = options.clock ?? (() => Date.now())
    this.wsFactory =
      options.webSocketFactory ??
      ((url, protocols) =>
        protocols ? (new WebSocket(url, protocols) as unknown as WanSocketLike) : (new WebSocket(url) as unknown as WanSocketLike))
    this.fetchImpl = options.fetchImpl ?? fetch
    this.reconnectDelayMs = options.reconnectDelayMs ?? 2500
    this.connectTimeoutMs = options.connectTimeoutMs ?? 7000
    this.messages = [...(options.initialMessages ?? [])].slice(-MAX_MESSAGES)
  }

  get pairCode(): string {
    return this.keys?.code ?? ''
  }

  get connectionStatus(): WanConnectionStatus {
    return this.status
  }

  get activeRelay(): string | undefined {
    return this.activeRelayLabel
  }

  get error(): string | undefined {
    return this.lastError
  }

  getPeers(): readonly WanPeerView[] {
    this.prunePeers()
    return Array.from(this.peers.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt)
  }

  getMessages(): readonly WanChatMessage[] {
    return this.messages
  }

  start(pairCode: string): void {
    this.keys = deriveWanKeys(pairCode)
    this.enabled = true
    this.lastError = undefined
    this.relayIndex = 0
    this.peers.clear()
    this.teardownSocket()
    this.connectCurrentRelay()
  }

  stop(): void {
    this.enabled = false
    this.generation += 1
    this.teardownSocket()
    this.peers.clear()
    this.status = 'disabled'
    this.activeRelayLabel = undefined
    this.lastError = undefined
    this.options.onStateChanged?.()
  }

  updateCode(pairCode: string): void {
    const nextKeys = deriveWanKeys(pairCode)
    this.keys = nextKeys
    if (!this.enabled) {
      this.options.onStateChanged?.()
      return
    }
    this.relayIndex = 0
    this.peers.clear()
    this.lastError = undefined
    this.teardownSocket()
    this.connectCurrentRelay()
  }

  async sendChat(text: string): Promise<WanChatMessage> {
    const trimmed = text.trim()
    if (!trimmed) throw new Error('消息不能为空')
    if (!this.enabled || !this.keys) throw new Error('请先开启「跨网互联」')

    const msgId = randomUUID()
    const sentAt = this.clock()
    const message: WanChatMessage = {
      msgId,
      fromId: this.options.deviceId,
      fromName: this.options.deviceName,
      fromRole: 'desktop',
      text: trimmed,
      sentAt,
      delivered: false
    }
    this.appendMessage(message)
    await this.publishFrame({
      kind: 'chat',
      msgId,
      fromId: this.options.deviceId,
      fromName: this.options.deviceName,
      fromRole: 'desktop',
      text: trimmed,
      sentAt
    })
    this.options.onStateChanged?.()
    return message
  }

  async broadcastStatePush(revision: number, reason: string): Promise<void> {
    if (!this.enabled || !this.keys || this.status !== 'connected') return
    await this.publishFrame({
      kind: 'state_push',
      fromId: this.options.deviceId,
      revision,
      reason
    })
  }

  private appendMessage(msg: WanChatMessage): void {
    if (this.messages.some((m) => m.msgId === msg.msgId)) return
    this.messages = [...this.messages, msg].slice(-MAX_MESSAGES)
    this.options.onMessagesChanged?.(this.messages)
  }

  private markMessageDelivered(msgId: string): boolean {
    let changed = false
    this.messages = this.messages.map((item) => {
      if (item.msgId !== msgId || item.delivered) return item
      changed = true
      return { ...item, delivered: true }
    })
    if (changed) {
      this.options.onMessagesChanged?.(this.messages)
    }
    return changed
  }

  private prunePeers(): void {
    const now = this.clock()
    let removed = false
    for (const [id, peer] of this.peers) {
      if (now - peer.lastSeenAt > PEER_TTL_MS) {
        this.peers.delete(id)
        removed = true
      }
    }
    if (removed) this.options.onStateChanged?.()
  }

  private rememberSeen(id: string): boolean {
    if (this.seenSet.has(id)) return false
    this.seenSet.add(id)
    this.seenIds.push(id)
    if (this.seenIds.length > SEEN_ID_LIMIT) {
      const oldest = this.seenIds.shift()
      if (oldest) this.seenSet.delete(oldest)
    }
    return true
  }

  private teardownSocket(): void {
    clearInterval(this.pingTimer)
    clearInterval(this.presenceTimer)
    clearTimeout(this.reconnectTimer)
    clearTimeout(this.connectTimer)
    this.pingTimer = undefined
    this.presenceTimer = undefined
    this.reconnectTimer = undefined
    this.connectTimer = undefined
    const sock = this.socket
    this.socket = undefined
    if (sock) {
      sock.onopen = null
      sock.onmessage = null
      sock.onerror = null
      sock.onclose = null
      try {
        sock.close()
      } catch {
        // 忽略关闭异常
      }
    }
  }

  private connectCurrentRelay(): void {
    if (!this.enabled || !this.keys) return
    const gen = ++this.generation
    const relay = WAN_RELAYS[this.relayIndex % WAN_RELAYS.length]!
    this.status = this.status === 'connected' || this.status === 'reconnecting' ? 'reconnecting' : 'connecting'
    this.activeRelayLabel = relay.label
    this.options.onStateChanged?.()

    const keys = this.keys
    const wsUrl = relay.kind === 'ntfy' ? `wss://ntfy.sh/${keys.topic}/ws` : relay.url
    let sock: WanSocketLike
    try {
      sock = relay.kind === 'mqtt' ? this.wsFactory(wsUrl, 'mqtt') : this.wsFactory(wsUrl)
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : '无法建立跨网连接'
      this.scheduleFailover(gen)
      return
    }
    this.socket = sock
    sock.binaryType = 'arraybuffer'

    this.connectTimer = setTimeout(() => {
      if (gen !== this.generation || this.status === 'connected') return
      this.lastError = `${relay.label} 握手超时，正在切换线路`
      this.scheduleFailover(gen)
    }, this.connectTimeoutMs)

    sock.onopen = () => {
      if (gen !== this.generation) return
      if (relay.kind === 'mqtt') {
        const clientId = `pad_${this.options.deviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)}_${randomUUID().slice(0, 6)}`
        sock.send(encodeConnect(clientId, 25))
      } else {
        this.onConnected(gen, relay.label, 'ntfy')
      }
    }

    sock.onmessage = (ev) => {
      if (gen !== this.generation) return
      if (relay.kind === 'ntfy') {
        this.handleNtfyMessage(ev.data)
        return
      }
      const packets = decodeMqttPackets(toBuffer(ev.data))
      for (const pkt of packets) {
        if (pkt.type === 'CONNACK') {
          if (pkt.returnCode === 0) {
            const subId = (this.nextPacketId = (this.nextPacketId % 65534) + 1)
            sock.send(encodeSubscribe(subId, keys.topic, 0))
            this.onConnected(gen, relay.label, 'mqtt')
          } else {
            this.lastError = `中继拒绝连接 (${pkt.returnCode})`
            this.scheduleFailover(gen)
          }
        } else if (pkt.type === 'PUBLISH') {
          this.handleIncomingRaw(pkt.payload)
        }
      }
    }

    sock.onerror = () => {
      if (gen !== this.generation) return
      this.lastError = `${relay.label} 连接异常`
    }

    sock.onclose = () => {
      if (gen !== this.generation || !this.enabled) return
      this.scheduleFailover(gen)
    }
  }

  private onConnected(gen: number, label: string, kind: 'mqtt' | 'ntfy'): void {
    if (gen !== this.generation) return
    clearTimeout(this.connectTimer)
    this.connectTimer = undefined
    this.status = 'connected'
    this.activeRelayLabel = label
    this.lastError = undefined
    this.options.onStateChanged?.()

    if (kind === 'mqtt') {
      clearInterval(this.pingTimer)
      this.pingTimer = setInterval(() => {
        if (gen !== this.generation || this.status !== 'connected') return
        try {
          this.socket?.send(encodePingReq())
        } catch {
          // 忽略心跳发送异常，等待 onclose 触发重连
        }
      }, 25_000)
      this.pingTimer.unref?.()
    }

    clearInterval(this.presenceTimer)
    this.presenceTimer = setInterval(() => {
      if (gen !== this.generation || this.status !== 'connected') return
      this.prunePeers()
      void this.sendPresence()
    }, 15_000)
    this.presenceTimer.unref?.()

    void this.sendPresence()
  }

  private scheduleFailover(gen: number): void {
    if (gen !== this.generation || !this.enabled) return
    this.teardownSocket()
    this.status = 'reconnecting'
    this.relayIndex = (this.relayIndex + 1) % WAN_RELAYS.length
    this.options.onStateChanged?.()
    this.reconnectTimer = setTimeout(() => {
      if (!this.enabled) return
      this.connectCurrentRelay()
    }, this.reconnectDelayMs)
    this.reconnectTimer.unref?.()
  }

  private handleNtfyMessage(raw: unknown): void {
    const text = typeof raw === 'string' ? raw : toBuffer(raw).toString('utf-8')
    try {
      const parsed = JSON.parse(text) as { event?: string; message?: string }
      if (parsed.event === 'message' && typeof parsed.message === 'string') {
        this.handleIncomingRaw(parsed.message)
      }
    } catch {
      // 忽略心跳或非 JSON 控制帧
    }
  }

  private handleIncomingRaw(raw: Buffer | string): void {
    if (!this.keys) return
    const decrypted = decryptWanEnvelope(raw, this.keys)
    if (!decrypted) return
    if (!this.rememberSeen(decrypted.envelope.id)) return
    const frame = decrypted.frame
    if ('fromId' in frame && frame.fromId === this.options.deviceId) return

    void this.handleFrame(frame)
  }

  private async handleFrame(frame: WanFrame): Promise<void> {
    if (frame.kind === 'presence') {
      this.peers.set(frame.fromId, {
        deviceId: frame.fromId,
        name: frame.fromName,
        role: frame.role,
        lastSeenAt: this.clock()
      })
      this.options.onStateChanged?.()
      return
    }

    if (frame.kind === 'chat') {
      this.peers.set(frame.fromId, {
        deviceId: frame.fromId,
        name: frame.fromName,
        role: frame.fromRole,
        lastSeenAt: this.clock()
      })
      this.appendMessage({
        msgId: frame.msgId,
        fromId: frame.fromId,
        fromName: frame.fromName,
        fromRole: frame.fromRole,
        text: frame.text,
        sentAt: frame.sentAt,
        delivered: true
      })
      await this.publishFrame({
        kind: 'chat_ack',
        msgId: frame.msgId,
        fromId: this.options.deviceId,
        ackAt: this.clock()
      })
      this.options.onStateChanged?.()
      return
    }

    if (frame.kind === 'chat_ack') {
      if (this.markMessageDelivered(frame.msgId)) {
        this.options.onStateChanged?.()
      }
      return
    }

    if (frame.kind === 'rpc_req') {
      try {
        const res = await this.options.handleRpc({
          method: frame.method,
          path: frame.path,
          ...(frame.body !== undefined ? { body: frame.body } : {}),
          fromId: frame.fromId
        })
        await this.publishFrame({
          kind: 'rpc_res',
          reqId: frame.reqId,
          status: res.status,
          body: JSON.stringify(res.body)
        })
      } catch (error) {
        await this.publishFrame({
          kind: 'rpc_res',
          reqId: frame.reqId,
          status: 500,
          body: JSON.stringify({ error: error instanceof Error ? error.message : '跨网请求执行失败' })
        })
      }
    }
  }

  private async sendPresence(): Promise<void> {
    await this.publishFrame({
      kind: 'presence',
      fromId: this.options.deviceId,
      fromName: this.options.deviceName,
      role: 'desktop',
      revision: this.options.getRevision(),
      sentAt: this.clock()
    })
  }

  private async publishFrame(frame: WanFrame): Promise<void> {
    if (!this.keys) return
    const env = encryptWanEnvelope(frame, this.keys)
    this.rememberSeen(env.id)
    const serialized = JSON.stringify(env)
    const relay = WAN_RELAYS[this.relayIndex % WAN_RELAYS.length]!

    if (relay.kind === 'ntfy') {
      try {
        await this.fetchImpl(`https://ntfy.sh/${this.keys.topic}`, {
          method: 'POST',
          body: serialized,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        })
      } catch {
        // 忽略瞬时发送错误
      }
      return
    }

    if (this.socket && this.socket.readyState === 1) {
      this.socket.send(encodePublish(this.keys.topic, serialized, 0))
    }
  }
}
