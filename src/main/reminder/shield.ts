import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { ScheduleEvent } from '@shared/domain/types'
import type { FocusTimer } from '@shared/focus-timer'
import type { BufferMove, ShieldAction, ShieldDigest, ShieldView } from '@shared/shield'
import { formatTime, MINUTE_MS, startOfDay } from '@shared/time-kit'
import { assessRhythm, protectedEvent } from './rhythm'

const actionSchema = z.union([
  z.object({ kind: z.enum(['enabled', 'buffer']), value: z.boolean() }),
  z.object({ kind: z.enum(['pause', 'resume', 'start', 'stop', 'clear']) }),
  z.object({ kind: z.enum(['dismiss', 'confirm']), id: z.string().regex(/^[a-f0-9]{64}$/) })
])

const count = z.number().int().nonnegative().default(0)
const counts = z.object({
  goal: count, care: count, monitor: count, concierge: count, friends: count, mind: count
})
const stateSchema = z.object({
  enabled: z.boolean().default(false),
  buffer: z.boolean().default(false),
  pausedUntil: count,
  manualUntil: count,
  dismissedDay: count,
  lateDay: count,
  queue: counts.default({}),
  digest: z.object({ at: z.number(), counts }).optional()
})
type Counts = z.infer<typeof counts>

function countAll(items: Counts): number {
  return Object.values(items).reduce((total, value) => total + value, 0)
}

// Retain source counts only. Neither the notification body nor the original input is copied.
function summarize(at: number, items: Counts): ShieldDigest {
  const lines: ShieldDigest['lines'][number][] = []
  if (items.friends) lines.push({ text: `好友发来 ${items.friends} 条消息或邀请`, target: 'friends' })
  const updates = [
    items.goal && `${items.goal} 条目标跟进`,
    items.care && `${items.care} 份计划或回顾`,
    items.monitor && `${items.monitor} 条桌面助手提示`,
    items.concierge && `${items.concierge} 条管家消息`
  ].filter(Boolean)
  if (updates.length) lines.push({ text: updates.join('、'), target: 'agent' })
  if (items.mind) lines.push({ text: `首页有 ${items.mind} 条灵感更新`, target: 'home' })
  return { at, count: countAll(items), lines }
}

interface Options {
  readonly userDataDir: string
  readonly clock: () => number
  readonly events: () => readonly ScheduleEvent[]
  readonly commit: (moves: readonly BufferMove[]) => boolean
  readonly changed: (view: ShieldView) => void
  readonly deliver: (digest: ShieldDigest) => void
}

export class Shield {
  private readonly path: string
  private state = stateSchema.parse({})
  private focus?: FocusTimer | null
  private bursts: number[] = []
  private previous = ''
  private saveFailed = false

  constructor(private readonly options: Options) {
    this.path = join(options.userDataDir, 'focus-shield.json')
    try {
      if (existsSync(this.path)) this.state = stateSchema.parse(JSON.parse(readFileSync(this.path, 'utf8')))
    } catch {
      this.saveFailed = true
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = this.path + '.tmp'
      writeFileSync(tmp, JSON.stringify(this.state), 'utf8')
      renameSync(tmp, this.path)
      this.saveFailed = false
    } catch {
      this.saveFailed = true
    }
  }

  get enabled(): boolean { return this.state.enabled }

  focusChanged(timer: FocusTimer | null): void {
    this.focus = timer
    if (this.state.enabled) this.refresh()
  }

  recordActivity(): void {
    if (!this.state.buffer) return
    const now = this.options.clock()
    const hour = new Date(now).getHours()
    if ((hour >= 5 && hour < 23) || this.state.lateDay === startOfDay(now)) return
    if (now - (this.bursts.at(-1) ?? 0) < 5_000) return
    this.bursts = this.bursts.filter(time => now - time <= 15 * MINUTE_MS)
    this.bursts.push(now)
    if (this.bursts.length >= 12) {
      this.state.lateDay = startOfDay(now)
      this.bursts = []
      this.refresh(true)
    }
  }

  clearRecords(): void {
    const { enabled, buffer } = this.state
    this.bursts = []
    this.state = stateSchema.parse({ enabled, buffer })
    this.refresh(true)
  }

  private reason(now: number, events: readonly ScheduleEvent[]): string | undefined {
    if (!this.enabled || this.state.pausedUntil > now) return
    const event = protectedEvent(events, now)
    if (event) return `${event.title} · ${formatTime(event.endAt)} 结束`
    if (this.focus?.phase === 'running' && this.focus.endsAt > now) {
      return `专注计时 · ${formatTime(this.focus.endsAt)} 结束`
    }
    if (this.state.manualUntil > now) return `手动开启 · ${formatTime(this.state.manualUntil)} 结束`
    return undefined
  }

  collect(source: keyof Counts, urgent = false): boolean {
    if (!this.enabled || urgent || !this.reason(this.options.clock(), this.options.events())) return false
    this.state.queue[source] += 1
    this.refresh(true)
    return true
  }

  refresh(dirty = false): ShieldView {
    const now = this.options.clock()
    const { enabled, buffer, pausedUntil, manualUntil, lateDay, dismissedDay } = this.state
    const events = enabled || buffer ? this.options.events() : []
    const reason = this.reason(now, events)
    const finished = !reason && countAll(this.state.queue) > 0
    if (finished) {
      this.state.digest = { at: now, counts: this.state.queue }
      this.state.queue = counts.parse({})
    }
    if (dirty || finished) this.persist()
    const { digest } = this.state
    const day = startOfDay(now)
    const view: ShieldView = {
      enabled, buffer, reason, active: !!reason,
      pausedUntil: pausedUntil > now ? pausedUntil : undefined,
      manualUntil: manualUntil > now ? manualUntil : undefined,
      pending: countAll(this.state.queue),
      digest: digest && summarize(digest.at, digest.counts),
      saveFailed: this.saveFailed,
      ...(buffer ? assessRhythm(events, now, lateDay === day, dismissedDay === day) : {})
    }
    const key = JSON.stringify(view)
    if (key !== this.previous) {
      this.previous = key
      this.options.changed(view)
    }
    if (finished && view.digest) this.options.deliver(view.digest)
    return view
  }

  act(raw: unknown): ShieldView {
    const parsed = actionSchema.safeParse(raw)
    if (!parsed.success) throw new Error('无效的护盾操作。')
    const action: ShieldAction = parsed.data
    const now = this.options.clock()
    switch (action.kind) {
      case 'enabled':
        this.state.enabled = action.value
        this.state.pausedUntil = this.state.manualUntil = 0
        break
      case 'buffer':
        this.state.buffer = action.value
        if (!action.value) {
          this.bursts = []
          this.state.lateDay = 0
        }
        break
      case 'start':
      case 'stop':
      case 'pause':
      case 'resume':
        if (!this.enabled) throw new Error('请先启用专注护盾。')
        if (action.kind === 'start') this.state.manualUntil = now + 25 * MINUTE_MS
        if (action.kind === 'stop') this.state.manualUntil = 0
        this.state.pausedUntil = action.kind === 'pause' ? now + 30 * MINUTE_MS : 0
        break
      case 'clear':
        this.state.digest = undefined
        break
      case 'dismiss':
      case 'confirm': {
        const plan = this.refresh().proposal
        if (!plan || plan.id !== action.id) throw new Error('安排已变化，请重新核对。')
        if (action.kind === 'confirm' && !this.options.commit(plan.moves)) {
          throw new Error('未能改期，请核对时间和冲突后重试。')
        }
        this.state.dismissedDay = startOfDay(now)
        break
      }
    }
    return this.refresh(true)
  }
}
