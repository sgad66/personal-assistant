import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SocialNode } from '@main/social/node'
import { decodeCard, validSignature } from '@main/social/identity'
import type { Transport } from '@main/social/transport'
import { envelopeSchema, type Ack, type Envelope, type Packet } from '@shared/social'

const routes = new Map<string, (packet: Packet) => Ack>()
const delivered: Packet[] = []
const notified: Envelope[] = []
const accepted = vi.fn()
let now: number
let dropAck: boolean
let a: SocialNode
let b: SocialNode

async function open(port: number) {
  const address = 'http://127.0.0.1:' + port
  const anchor = now
  const transport: Transport = {
    async start(url, receive) { routes.set(url, receive) },
    async send(url, packet) {
      const receive = routes.get(url)
      if (!receive) throw new Error('offline')
      const ack = receive(JSON.parse(JSON.stringify(packet)))
      if (packet.type !== 'ping') {
        delivered.push(packet)
        if (dropAck) return { ...ack, signature: 'a'.repeat(86) }
      }
      return ack
    },
    async stop() { routes.delete(address) }
  }
  const node = await SocialNode.open({
    nickname: String(port), address, transport, tickMs: 100, now: () => now,
    calendar: {
      accept: accepted,
      busy: () => [
        { start: anchor+40, end: anchor+70, title: 'private' },
        { start: anchor-10, end: anchor+10, note: 'private' },
        { start: anchor+30, end: anchor+60, location: 'private' }
      ]
    },
    onMessage(m) { notified.push(m) }
  })
  await node.start()
  return node
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval','clearInterval'] })
  now = 1800000000000
  dropAck = false
  delivered.length = 0
  notified.length = 0
  accepted.mockClear()
  a = await open(4101)
  b = await open(4102)
  a.addFriend(b.card)
  b.addFriend(a.card)
})

afterEach(async () => {
  await Promise.all([a.close(), b.close()])
  vi.useRealTimers()
})

async function tick(ms = 100) {
  now += ms
  await vi.advanceTimersByTimeAsync(ms)
}

it('requires a signed card, trusted sender and matching recipient, and rejects extra fields', async () => {
  const fake = { ...decodeCard(a.card), nickname: 'fake' }
  expect(() => b.addFriend(Buffer.from(JSON.stringify(fake)).toString('base64url'))).toThrow()
  const msg = a.send(b.pubkey, { type: 'chat', payload: { text: 'hi' } })
  expect(() => b.receive({ ...msg, payload: { text: 'changed' } })).toThrow()
  expect(() => a.receive(msg)).toThrow()
  expect(envelopeSchema.safeParse({ ...msg, payload: { text: 'hi', extra: true } }).success).toBe(false)
  b.removeFriend(a.pubkey)
  expect(() => b.receive(msg)).toThrow()
  expect(b.view().history).toHaveLength(0)
  b.addFriend(a.card)
  expect(validSignature(b.pubkey, b.receive(msg))).toBe(true)
  await tick(300)
  expect(b.view().history).toHaveLength(1)
})

it('retries a lost or invalid receipt without repeating the archive, hook or later message', async () => {
  dropAck = true
  const m = a.send(b.pubkey, { type: 'knowledge_capsule', payload: {
    title: '离线', summary: '内容', points: [], tags: ['local'], source: '笔记'
  } })
  a.send(b.pubkey, { type: 'chat', payload: { text: '📖', reply_to: m.msg_id } })
  await tick()
  expect(a.view().history.every(e => e.pending)).toBe(true)
  expect(b.view().history).toHaveLength(1)
  dropAck = false
  await tick(200)
  expect(delivered.map(x => x.type)).toEqual(['knowledge_capsule','knowledge_capsule','chat'])
  expect(a.view().history.some(e => e.pending)).toBe(false)
  expect(b.search('local')).toHaveLength(1)
  expect(notified.filter(x => x.msg_id === m.msg_id)).toHaveLength(1)
})

it('merges busy ranges, never sends event data, and correlates an explicit decision', async () => {
  const start = now
  const query = a.send(b.pubkey, { type: 'availability_query', payload: { start, end: start + 100 } })
  const invite = a.send(b.pubkey, { type: 'schedule_invite', payload: { title: '开会', start, end: start+60000 } })
  await tick(200)
  const response = a.view().history.find(x => x.message.type === 'availability_response')!
  expect(response.message.payload).toEqual({ query_id: query.msg_id, windows: [
    { start: start+10, end: start+30 }, { start: start+70, end: start+100 }
  ] })
  expect(b.view().history.find(e => e.message.msg_id === invite.msg_id)).toMatchObject({ conflict: true, status: 'pending' })
  expect(accepted).not.toHaveBeenCalled()
  expect(() => a.decide(invite.msg_id, true)).toThrow()
  b.decide(invite.msg_id, false)
  expect(() => b.decide(invite.msg_id, true)).toThrow()
  await tick()
  expect(a.view().history[1].status).toBe('declined')
  expect(accepted).not.toHaveBeenCalled()
})

it('delays normal traffic during focus, permits urgent messages, resumes FIFO automatically', async () => {
  b.broadcastFocus({ status: 'dnd', until: now+500 })
  await tick()
  a.send(b.pubkey, { type: 'chat', payload: { text: 'one' } })
  a.send(b.pubkey, { type: 'chat', payload: { text: 'two' } })
  a.send(b.pubkey, { type: 'chat', payload: { text: 'urgent', urgent: true } })
  await tick()
  expect(b.view().history.filter(x => x.incoming).map(x => x.message.payload)).toEqual([{ text: 'urgent', urgent: true }])
  await tick(400)
  expect(b.view().history.slice(-2).map(x => x.message.payload)).toEqual([{ text: 'one' }, { text: 'two' }])
})

it('converges on simultaneous edits and retains a deletion tombstone against stale updates', async () => {
  const item = { list_id: randomUUID(), item_id: randomUUID(), updated_at: now, action: 'upsert' as const,
    checked: true, text: 'first' }
  a.send(b.pubkey, { type: 'checklist_sync', payload: item })
  b.send(a.pubkey, { type: 'checklist_sync', payload: { ...item, text: 'second' } })
  await tick()
  expect(a.checklist(b.pubkey, item.list_id)).toEqual(b.checklist(a.pubkey, item.list_id))
  a.send(b.pubkey, { type: 'checklist_sync', payload: {
    list_id: item.list_id, item_id: item.item_id, updated_at: now, action: 'delete'
  } })
  b.send(a.pubkey, { type: 'checklist_sync', payload: item })
  await tick()
  expect(a.checklist(b.pubkey, item.list_id)).toEqual([])
  expect(b.checklist(a.pubkey, item.list_id)).toEqual([])
})

it('shares a countdown and check-in, imports only by request, and expires both sides of a meetup', async () => {
  const timer = { session_id: randomUUID(), started_at: now, duration_sec: 120 }
  a.send(b.pubkey, { type: 'pomodoro_sync', payload: { ...timer, action: 'start' } })
  const card = a.send(b.pubkey, { type: 'meetup_card', payload: { action: 'create', location: '门口', expires_at: now+500 } })
  const skill = a.send(b.pubkey, { type: 'skill_config', payload: { kind: 'parser', name: 'demo', language: 'js', script: 'throw Error()' } })
  await tick()
  expect(b.view().history[2].imported).toBe(false)
  expect(b.importSkill(skill.msg_id)).toEqual(skill.payload)
  expect(b.importedSkills()).toEqual([skill.payload])
  expect(b.view().history[2].imported).toBe(true)
  b.send(a.pubkey, { type: 'meetup_card', payload: { action: 'on_way', card_id: card.msg_id } })
  b.send(a.pubkey, { type: 'pomodoro_sync', payload: { ...timer, action: 'join' } })
  await tick()
  expect(a.view().history[1].onWay).toBe(true)
  expect(a.pomodoro(b.pubkey, timer.session_id)).toMatchObject({ state: 'join', remainingMs: 119800 })
  a.send(b.pubkey, { type: 'pomodoro_sync', payload: { ...timer, action: 'end', checkin: '完成' } })
  await tick(400)
  expect(b.pomodoro(a.pubkey, timer.session_id)).toMatchObject({ state: 'end', checkin: '完成', remainingMs: 0 })
  for (const n of [a,b]) expect(n.view().history.some(x => x.message.type === 'meetup_card')).toBe(false)
  expect(() => b.send(a.pubkey, { type: 'meetup_card', payload: { action: 'on_way', card_id: card.msg_id } })).toThrow()
})

it('drops references to expired cards without blocking the next queued chat', async () => {
  await b.stop()
  const card = a.send(b.pubkey, { type: 'meetup_card', payload: {
    action: 'create', location: '门口', expires_at: now+200
  } })
  a.send(b.pubkey, { type: 'reaction', payload: { target_id: card.msg_id, emoji: '👌' } })
  a.send(b.pubkey, { type: 'chat', payload: { text: 'reschedule' } })
  await tick(300)
  await b.start()
  await tick(500)
  expect(b.view().history.map(e => e.message.type)).toEqual(['chat'])
  expect(a.view().history.some(e => e.pending)).toBe(false)
})

it('shows authenticated presence without a chat, expires stale status and keeps notes private', async () => {
  b.setStatus('away', '在路上')
  a.preferences(b.pubkey, { pinned: true, muted: true, remark: '小明', tags: ['同学'] })
  await tick()
  expect(a.view().friends[0]).toMatchObject({ state: 'away', bio: '在路上', pinned: true, remark: '小明' })
  expect(b.view().friends[0]).toMatchObject({ state: 'online', remark: '', tags: [] })
  expect(a.view().history).toEqual([])
  b.setStatus('online', '回来啦')
  b.typing(a.pubkey, true)
  await tick(3000)
  expect(a.view().friends[0]).toMatchObject({ state: 'online', typing: true })
  await b.stop()
  await tick(9500)
  expect(a.view().friends[0]).toMatchObject({ state: 'offline', typing: false })
})

it('suppresses notifications but retains unread counts, signed read receipts and searchable pages', async () => {
  b.preferences(a.pubkey, { pinned: false, muted: true, remark: '', tags: [] })
  for (let i = 0; i < 43; i++) a.send(b.pubkey, { type: 'chat', payload: { text: '记录 ' + i } })
  await tick(200)
  const thread = b.view({ peer: a.pubkey })
  expect(thread.friends[0].unread).toBe(43)
  expect(notified).toHaveLength(0)
  expect(thread.history).toHaveLength(40)
  expect(thread.more).toBe(true)
  const older = b.view({ peer: a.pubkey, before: thread.history[0].seq })
  expect(older.history.map(e => e.message.payload)).toEqual([{ text: '记录 0' }, { text: '记录 1' }, { text: '记录 2' }])
  expect(b.view({ peer: a.pubkey, query: '记录 0' }).history).toHaveLength(1)
  expect(b.view({ peer: b.pubkey, query: '记录' }).history).toHaveLength(0)
  b.seen(a.pubkey, thread.history[39].seq)
  await tick(3000)
  expect(b.view().friends[0].unread).toBe(0)
  expect(a.view().friends[0].readThrough).toBe(a.view().history[42].seq)
})

it('scopes file history to the conversation and validates attachment bytes', async () => {
  const file = { name: '会议纪要.md', data: Buffer.from('会议').toString('base64') }
  expect(() => a.send(b.pubkey, { type: 'chat', payload: { text: '测试', file: { ...file, data: '??' } } })).toThrow()
  a.send(b.pubkey, { type: 'chat', payload: { text: '文件', file } })
  a.send(b.pubkey, { type: 'chat', payload: { text: '消息' } })
  await tick()
  const files = b.view({ peer: a.pubkey, shared: true })
  expect(files.history.map(e => e.message.payload)).toEqual([{ text: '文件', file }])
})
