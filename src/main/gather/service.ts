import { randomBytes, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import QRCode from 'qrcode'
import {
  gatherActionSchema, gatherVoteSchema, type GatherDraft, type GatherPlan, type GatherView, type GatherVote
} from '@shared/gather'
import { errorText } from '@shared/message-catalog'
import type { AppContext } from '../app-context'
import { listLanAddresses } from '../sync/runtime'
import { gatheringCalendar } from './calendar'
import { guestPage, guestScript } from './guest'
import { matchGathering } from './match'

const LIFE = 24 * 60 * 60 * 1000
const MAX_BYTES = 4096

interface Invitation {
  sessionId: string
  draft: GatherDraft
  link: URL
  qr: string
  expiresAt: number
  revision: number
  votes: Map<string, GatherVote>
  confirmed?: GatherPlan
  confirmedAt?: number
}

function availableAddresses(): string[] {
  const lan = listLanAddresses().filter(ip => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip))
  return [...lan, '127.0.0.1']
}

function send(res: ServerResponse, status: number, data: unknown, type = 'application/json'): void {
  res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
  res.end(type === 'application/json' ? JSON.stringify(data) : data)
}

async function readVote(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BYTES) throw new Error('too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** One explicitly opened invitation. No access to other APIs on this listener. */
export class GatherService {
  private server?: Server
  private expiry?: NodeJS.Timeout
  private session?: Invitation
  private calendarRevision = -1
  private busy: Array<{ startAt: number; endAt: number }> = []

  constructor(private readonly ctx: Pick<AppContext, 'store' | 'scheduleService' | 'clock'>) {}

  close(): void {
    this.session = undefined
    this.busy = []
    this.calendarRevision = -1
    clearTimeout(this.expiry)
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = undefined
  }

  private match(s: Invitation) {
    if (s.confirmed) return { plans: [], reason: '已定稿' }
    if (this.calendarRevision !== this.ctx.store.revision) {
      this.busy = this.ctx.store.snapshot().events.filter(e => e.status === 'active')
        .map(({ startAt, endAt }) => ({ startAt, endAt }))
      this.calendarRevision = this.ctx.store.revision
    }
    return matchGathering(s.draft, [...s.votes.values()], this.ctx.clock(), this.busy)
  }

  private view(): GatherView {
    const s = this.session
    if (!s) return { addresses: availableAddresses() }
    return { addresses: [], session: {
      sessionId: s.sessionId, revision: s.revision, draft: s.draft, url: s.link.href, qr: s.qr,
      expiresAt: s.expiresAt, responses: [...s.votes.values()].map(v => v.alias), confirmed: s.confirmed,
      ...this.match(s)
    } }
  }

  async dispatch(raw: unknown): Promise<GatherView> {
    const parsed = gatherActionSchema.safeParse(raw)
    if (!parsed.success) throw new Error('请检查活动名称、候选时间、地点和费用。')
    const action = parsed.data
    if (this.session && this.ctx.clock() >= this.session.expiresAt) this.close()
    if (action.type === 'view') return this.view()
    if (action.type === 'start') {
      await this.start(action.address, action.draft)
      return this.view()
    }
    const s = this.session
    if (!s || action.sessionId !== s.sessionId) throw new Error('邀请已失效，请刷新。')
    if (action.type === 'stop') {
      this.close()
      return this.view()
    }
    if (s.confirmed) throw new Error('已定稿，请勿重复添加日程。')
    const plan = this.match(s).plans.find(p => p.slot === action.slot && p.venue === action.venue)
    if (s.revision !== action.revision || !plan) throw new Error('回复或可选方案有变化，请重新确认。')
    const startAt = s.draft.slots[plan.slot]
    const venue = s.draft.venues[plan.venue]
    const now = this.ctx.clock()
    const when = new Date(startAt).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
    const result = this.ctx.scheduleService.createEvent({
      title: s.draft.title, startAt, endAt: startAt + s.draft.duration * 60_000,
      location: venue.name, note: '预计人均 ' + venue.cost + ' 元',
      sourceModality: 'text', importSourceLabel: '多人邀约 · 发起人确认',
      evidence: {
        label: '多人邀约定稿',
        excerpt: [s.draft.title, when, s.draft.duration + ' 分钟', venue.name, '预计人均 ' + venue.cost + ' 元'].join(' · '),
        highlight: venue.name
      }
    }, { now })
    if (!result.ok) throw new Error(errorText(result.error.code, result.error.details))
    s.confirmed = plan
    s.confirmedAt = now
    return this.view()
  }

  private async start(address: string, draft: GatherDraft): Promise<void> {
    if (this.server) throw new Error('请先关闭当前邀请。')
    if (!availableAddresses().includes(address)) throw new Error('网络地址已变更，请重新选择。')
    if (draft.slots.some(t => t <= this.ctx.clock())) throw new Error('候选时间需要晚于现在。')
    if (new Set(draft.slots).size !== draft.slots.length) throw new Error('请去掉重复的候选时间。')
    if (new Set(draft.venues.map(v => v.name)).size !== draft.venues.length) throw new Error('请区分不同的地点。')
    const server = createServer({ requestTimeout: 12_000, headersTimeout: 8_000 }, (req, res) => {
      void this.serve(req, res).catch(() => {
        if (!res.headersSent) send(res, 400, { error: '请求无效，请检查填写内容。' })
      })
    })
    server.maxConnections = 64
    this.server = server
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, address, resolve)
      })
      const bound = server.address()
      if (!bound || typeof bound === 'string') throw new Error('invalid address')
      const link = new URL('http://' + address + ':' + bound.port + '/' + randomBytes(24).toString('hex') + '/')
      const qr = await QRCode.toDataURL(link.href, { margin: 3, width: 240 })
      if (this.server !== server) throw new Error('closed')
      this.session = {
        sessionId: randomUUID(), draft, link, qr, expiresAt: this.ctx.clock() + LIFE,
        revision: 0, votes: new Map()
      }
      this.expiry = setTimeout(() => this.close(), LIFE).unref()
    } catch {
      if (this.server === server) this.close()
      throw new Error('未能启动邀请，请检查网络或换一个地址。')
    }
  }

  private async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    const s = this.session
    if (!s || this.ctx.clock() >= s.expiresAt || req.headers.host !== s.link.host || !req.url?.startsWith(s.link.pathname)) {
      return send(res, 404, { error: '邀请不存在或已结束。' })
    }
    const path = req.url.slice(s.link.pathname.length).split('?')[0]
    const token = /(?:^|;\s*)gather=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1]
    const own = token ? s.votes.get(token) : undefined
    if (req.method === 'GET') {
      if (!path) return send(res, 200, guestPage, 'text/html')
      if (path === 'app.js') return send(res, 200, guestScript, 'text/javascript')
      if (path === 'card') {
        return send(res, 200, {
          draft: s.draft, expiresAt: s.expiresAt, own,
          final: s.confirmed ? { slot: s.confirmed.slot, venue: s.confirmed.venue } : undefined
        })
      }
      if (path === 'event.ics') {
        res.setHeader('Content-Disposition', 'attachment; filename="gather.ics"')
        return send(res, 200, gatheringCalendar(s), 'text/calendar')
      }
    }
    if (req.method !== 'POST' || path !== 'vote') return send(res, 404, { error: '无此页面。' })
    if (req.headers.origin !== s.link.origin || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return send(res, 403, { error: '请通过原邀请链接填写。' })
    }
    if (Number(req.headers['content-length']) > MAX_BYTES) return send(res, 413, { error: '填写内容过长。' })
    const parsed = gatherVoteSchema.safeParse(await readVote(req))
    if (s !== this.session || s.confirmed || this.ctx.clock() >= s.expiresAt) return send(res, 409, { error: '征集已结束。' })
    if (!parsed.success || parsed.data.choices.length !== s.draft.venues.length ||
      parsed.data.slots.some(i => !(s.draft.slots[i] > this.ctx.clock()))) {
      return send(res, 400, { error: '请检查昵称、时间、预算和通勤时长，去掉过期时间。' })
    }
    const vote = parsed.data
    if ([...s.votes].some(([id, v]) => id !== token && v.alias === vote.alias)) {
      return send(res, 409, { error: '昵称已被使用，请换一个。' })
    }
    if (!own && s.votes.size >= 50) return send(res, 409, { error: '参加人数已满。' })
    const id = own && token ? token : randomBytes(24).toString('hex')
    s.votes.set(id, vote)
    s.revision++
    res.setHeader('Set-Cookie', 'gather=' + id + '; HttpOnly; SameSite=Strict; Path=' + s.link.pathname + '; Max-Age=86400')
    send(res, 200, { ok: true })
  }
}
