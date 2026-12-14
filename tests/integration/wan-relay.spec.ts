import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WanFrame } from '@shared/sync/wan-protocol'
import { createAppContext } from '../../src/main/app-context'
import { createSyncRuntime } from '../../src/main/sync/runtime'
import { decryptWanEnvelope, deriveWanKeys, encryptWanEnvelope } from '../../src/main/sync/wan-crypto'
import { decodeMqttPackets, encodePublish } from '../../src/main/sync/wan-mqtt'
import type { WanSocketLike } from '../../src/main/sync/wan-relay'

class MemoryMqttBroker {
  private readonly clients = new Set<MemorySocket>()
  private readonly subscriptions = new Map<MemorySocket, Set<string>>()

  createSocket = (url: string): WanSocketLike => {
    const socket = new MemorySocket(this, url)
    this.clients.add(socket)
    queueMicrotask(() => {
      if (socket.readyState === 1) socket.onopen?.({})
    })
    return socket
  }

  handleClientData(sender: MemorySocket, data: string | Uint8Array): void {
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf-8') : Buffer.from(data)
    let cursor = 0
    while (cursor < buf.length) {
      const first = buf[cursor]!
      const type = (first >> 4) & 0x0f
      // 解码剩余长度
      let mult = 1
      let remLen = 0
      let off = cursor + 1
      while (off < buf.length) {
        const b = buf[off++]!
        remLen += (b & 0x7f) * mult
        if ((b & 0x80) === 0) break
        mult *= 128
      }
      const end = off + remLen
      if (end > buf.length) break

      if (type === 1) {
        // CONNECT -> CONNACK
        sender.deliver(Buffer.from([0x20, 0x02, 0x00, 0x00]))
      } else if (type === 8) {
        // SUBSCRIBE
        const pktId = buf.readUInt16BE(off)
        const topicLen = buf.readUInt16BE(off + 2)
        const topic = buf.subarray(off + 4, off + 4 + topicLen).toString('utf-8')
        const subs = this.subscriptions.get(sender) ?? new Set<string>()
        subs.add(topic)
        this.subscriptions.set(sender, subs)
        sender.deliver(Buffer.from([0x90, 0x03, (pktId >> 8) & 0xff, pktId & 0xff, 0x00]))
      } else if (type === 3) {
        // PUBLISH -> 广播到已订阅同主题客户端
        const topicLen = buf.readUInt16BE(off)
        const topic = buf.subarray(off + 2, off + 2 + topicLen).toString('utf-8')
        const payload = buf.subarray(off + 2 + topicLen, end)
        const outPkt = encodePublish(topic, payload, 0)
        for (const client of this.clients) {
          if (client.readyState === 1 && this.subscriptions.get(client)?.has(topic)) {
            client.deliver(outPkt)
          }
        }
      } else if (type === 12) {
        // PINGREQ -> PINGRESP
        sender.deliver(Buffer.from([0xd0, 0x00]))
      }
      cursor = end
    }
  }

  remove(socket: MemorySocket): void {
    this.clients.delete(socket)
    this.subscriptions.delete(socket)
  }
}

class MemorySocket implements WanSocketLike {
  binaryType = 'arraybuffer'
  readyState = 1
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  onclose: ((ev: unknown) => void) | null = null

  constructor(private readonly broker: MemoryMqttBroker, readonly url: string) {}

  send(data: string | Uint8Array): void {
    if (this.readyState !== 1) return
    this.broker.handleClientData(this, data)
  }

  deliver(buf: Buffer): void {
    if (this.readyState !== 1) return
    this.onmessage?.({ data: buf })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.broker.remove(this)
    this.onclose?.({})
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('等待超时')
    await new Promise((r) => setTimeout(r, 15))
  }
}

describe('跨网加密中继与桌面运行时集成测试', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('完成配对码上线、双向加密消息回执以及跨网 RPC 日程和目标操作', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-wan-relay-'))
    tempDirs.push(dir)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
    const broker = new MemoryMqttBroker()
    const runtime = createSyncRuntime(ctx, dir, {
      webSocketFactory: (url) => broker.createSocket(url),
      reconnectDelayMs: 50,
      connectTimeoutMs: 500
    })

    try {
      await runtime.setWanCode('WAN8899')
      const enabledView = await runtime.setWanEnabled(true)
      expect(enabledView.wan?.enabled).toBe(true)
      expect(enabledView.wan?.qrDataUrl).toMatch(/^data:image\/png;base64,/)

      await waitFor(() => runtime.state().wan?.status === 'connected')

      // 模拟异网安卓端连接同一中继
      const keys = deriveWanKeys('WAN8899')
      const androidSock = broker.createSocket('wss://broker.emqx.io:8084/mqtt')
      const receivedFrames: WanFrame[] = []
      let subAcked = false
      androidSock.onmessage = (ev) => {
        const pkts = decodeMqttPackets(Buffer.from(ev.data as Buffer))
        for (const pkt of pkts) {
          if (pkt.type === 'SUBACK') subAcked = true
          if (pkt.type === 'PUBLISH') {
            const dec = decryptWanEnvelope(pkt.payload, keys)
            if (dec) receivedFrames.push(dec.frame)
          }
        }
      }
      await waitFor(() => androidSock.readyState === 1)
      // 发送 CONNECT & SUBSCRIBE
      const { encodeConnect, encodeSubscribe } = await import('../../src/main/sync/wan-mqtt')
      androidSock.send(encodeConnect('android-sim', 25))
      androidSock.send(encodeSubscribe(1, keys.topic, 0))
      await waitFor(() => subAcked)

      const publishFromAndroid = (frame: WanFrame): void => {
        const env = encryptWanEnvelope(frame, keys)
        androidSock.send(encodePublish(keys.topic, JSON.stringify(env), 0))
      }

      // 1. 手机上线 presence
      publishFromAndroid({
        kind: 'presence',
        fromId: 'android-1',
        fromName: '我的安卓手机',
        role: 'android',
        revision: 0,
        sentAt: Date.now()
      })
      await waitFor(() => (runtime.state().wan?.peers.length ?? 0) === 1)
      expect(runtime.state().wan?.peers[0]?.name).toBe('我的安卓手机')

      // 2. 手机发消息给电脑，电脑记录并回传 chat_ack
      publishFromAndroid({
        kind: 'chat',
        msgId: 'android-msg-1',
        fromId: 'android-1',
        fromName: '我的安卓手机',
        fromRole: 'android',
        text: '下午茶时间到啦',
        sentAt: Date.now()
      })
      await waitFor(() => runtime.state().wan?.messages.some((m) => m.msgId === 'android-msg-1') === true)
      await waitFor(() => receivedFrames.some((f) => f.kind === 'chat_ack' && f.msgId === 'android-msg-1'))

      // 3. 电脑发消息给手机
      await runtime.sendWanMessage('收到，马上休息十分钟')
      await waitFor(() =>
        receivedFrames.some((f) => f.kind === 'chat' && f.fromRole === 'desktop' && f.text === '收到，马上休息十分钟')
      )

      // 4. 手机经跨网加密 RPC 创建日程并操作目标步骤
      const startAt = Date.now() + 3600_000
      publishFromAndroid({
        kind: 'rpc_req',
        reqId: 'req-event-1',
        fromId: 'android-1',
        method: 'POST',
        path: '/api/v1/events/create',
        body: JSON.stringify({ title: '跨网创建日程', startAt, endAt: startAt + 1800_000 })
      })
      await waitFor(() => receivedFrames.some((f) => f.kind === 'rpc_res' && f.reqId === 'req-event-1'))
      const eventRes = receivedFrames.find((f) => f.kind === 'rpc_res' && f.reqId === 'req-event-1')
      expect(eventRes?.kind === 'rpc_res' && eventRes.status).toBe(200)
      expect(ctx.store.snapshot().events.some((e) => e.title === '跨网创建日程')).toBe(true)

      publishFromAndroid({
        kind: 'rpc_req',
        reqId: 'req-goal-1',
        fromId: 'android-1',
        method: 'POST',
        path: '/api/v1/goals/create',
        body: JSON.stringify({
          title: '跨网目标',
          instruction: '完成步骤',
          cadence: 'daily',
          steps: ['第一步', '第二步']
        })
      })
      await waitFor(() => receivedFrames.some((f) => f.kind === 'rpc_res' && f.reqId === 'req-goal-1'))
      const goalRes = receivedFrames.find((f) => f.kind === 'rpc_res' && f.reqId === 'req-goal-1')
      expect(goalRes?.kind === 'rpc_res' && goalRes.status).toBe(200)
      const createdGoal = ctx.goals.list().find((g) => g.title === '跨网目标')
      expect(createdGoal).toBeDefined()

      publishFromAndroid({
        kind: 'rpc_req',
        reqId: 'req-step-1',
        fromId: 'android-1',
        method: 'POST',
        path: '/api/v1/goals/step',
        body: JSON.stringify({ goalId: createdGoal!.goalId, stepIndex: 0, done: true })
      })
      await waitFor(() => receivedFrames.some((f) => f.kind === 'rpc_res' && f.reqId === 'req-step-1'))
      const updatedGoal = ctx.goals.list().find((g) => g.goalId === createdGoal!.goalId)
      expect(updatedGoal?.progress).toBe(50)

      publishFromAndroid({
        kind: 'rpc_req',
        reqId: 'req-snap-1',
        fromId: 'android-1',
        method: 'GET',
        path: '/api/v1/snapshot'
      })
      await waitFor(() => receivedFrames.some((f) => f.kind === 'rpc_res' && f.reqId === 'req-snap-1'))
      const snapRes = receivedFrames.find((f) => f.kind === 'rpc_res' && f.reqId === 'req-snap-1')
      expect(snapRes?.kind === 'rpc_res' && snapRes.status).toBe(200)
      if (snapRes?.kind === 'rpc_res') {
        const snap = JSON.parse(snapRes.body) as { events: Array<{ title: string }>; goals: Array<{ title: string }> }
        expect(snap.events.some((e) => e.title === '跨网创建日程')).toBe(true)
        expect(snap.goals.some((g) => g.title === '跨网目标')).toBe(true)
      }

      androidSock.close()
    } finally {
      await runtime.close()
      ctx.store.close()
    }
  })
})
