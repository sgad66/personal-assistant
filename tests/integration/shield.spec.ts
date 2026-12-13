import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { silentLogger } from '@main/observability/logger'
import { Shield } from '@main/reminder/shield'
import { ScheduleService } from '@main/services/schedule-service'
import { DataStore } from '@main/storage/data-store'
import type { ScheduleEvent } from '@shared/domain/types'
import { MINUTE_MS, REMINDER_LEAD_MS } from '@shared/time-kit'

let dir: string
let now: number
let store: DataStore
let service: ScheduleService
const changed = vi.fn()
const deliver = vi.fn()
const at = (day: number, hour: number) => new Date(2026, 11, 14 + day, hour).getTime()

function shield(): Shield {
  return new Shield({
    userDataDir: dir, clock: () => now,
    events: () => store.snapshot().events,
    commit: moves => service.rescheduleBatch(moves).ok,
    changed, deliver
  })
}

function add(title: string, day: number, start: number, end: number, fields: Partial<ScheduleEvent> = {}): string {
  const eventId = 'item-' + store.revision
  store.write(db => db.events.push({
    eventId, title, startAt: at(day, start), endAt: at(day, end),
    sourceModality: 'text', status: 'active', createdAt: now, updatedAt: now,
    hasConflict: false, snoozeCount: 0, reminderStatus: 'not_reminded', ...fields
  }))
  return eventId
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pa-shield-'))
  now = at(0, 12)
  store = new DataStore({ clock: () => now })
  service = new ScheduleService(store, silentLogger)
  vi.clearAllMocks()
})
afterEach(() => rmSync(dir, { force: true, recursive: true }))

it('protects timed sessions and restores only counts across restart, releasing one digest after the last active session', () => {
  add('赶 DDL · 仅在本机可见', 0, 12, 13)
  add('午休', 0, 12, 14)
  add('周会', 0, 12, 17, { status: 'cancelled' })
  add('上课', 0, 12, 17, { isDeadlineOnly: true })
  const original = shield()
  expect(original.collect('care')).toBe(false)
  expect(original.act({ kind: 'enabled', value: true }).reason).toContain('赶 DDL')
  expect(original.collect('friends', true)).toBe(false)
  for (const source of ['friends', 'concierge', 'goal', 'monitor', 'care', 'mind'] as const) {
    expect(original.collect(source)).toBe(true)
  }
  expect(readFileSync(join(dir, 'focus-shield.json'), 'utf8')).not.toContain('仅在本机可见')
  now = at(0, 13)
  const restored = shield()
  expect(restored.refresh()).toMatchObject({ active: true, pending: 6 })
  expect(deliver).not.toHaveBeenCalled()
  now = at(0, 14)
  const view = restored.refresh()
  expect(view.active).toBe(false)
  expect(view.pending).toBe(0)
  expect(view.digest?.count).toBe(6)
  expect(view.digest?.lines.map(line => line.target)).toEqual(['friends', 'agent', 'home'])
  expect(shield().refresh().digest).toEqual(view.digest)
  expect(deliver).toHaveBeenCalledOnce()
  restored.act({ kind: 'clear' })
  expect(shield().refresh().digest).toBeUndefined()
})

it('handles focus timer, pause timeout, manual stop, reset and invalid settings without losing urgent notifications', () => {
  const s = shield()
  expect(() => s.act({ kind: 'enabled', value: 'yes' })).toThrow()
  s.act({ kind: 'enabled', value: true })
  s.focusChanged({ task: '读书', durationMs: 60 * MINUTE_MS, phase: 'running', endsAt: at(0, 13) })
  expect(s.collect('goal')).toBe(true)
  expect(s.act({ kind: 'pause' }).active).toBe(false)
  expect(s.collect('goal')).toBe(false)
  expect(shield().refresh().pausedUntil).toBe(now + 30 * MINUTE_MS)
  now += 30 * MINUTE_MS
  expect(s.collect('goal')).toBe(true)
  s.focusChanged({ task: '读书', phase: 'paused', durationMs: 60 * MINUTE_MS, remainingMs: 30 * MINUTE_MS })
  expect(s.refresh().active).toBe(false)
  expect(deliver).toHaveBeenCalledTimes(2)
  expect(s.act({ kind: 'start' }).active).toBe(true)
  expect(s.act({ kind: 'stop' }).active).toBe(false)
  s.act({ kind: 'start' })
  s.collect('care')
  s.clearRecords()
  expect(shield().refresh()).toMatchObject({ active: false, pending: 0, enabled: true, digest: undefined })
  expect(deliver).toHaveBeenCalledTimes(2)
})

it('measures merged busy time and only moves low-priority work on explicit confirmation, with new reminders', () => {
  add('昨天课程', -1, 8, 16)
  add('跨日工作', -1, 23, 25)
  add('早课', 0, 8, 12)
  add('实验', 0, 10, 14)
  add('休息', 0, 14, 16)
  add('取消', 0, 14, 16, { status: 'cancelled' })
  const a = add('整理资料', 1, 9, 10, { mobility: 'low' })
  const b = add('复印', 1, 10, 11, { mobility: 'low' })
  add('固定事项', 1, 11, 12)
  add('普通弹性', 1, 12, 13, { mobility: 'flexible' })
  add('截止提醒', 1, 13, 14, { isDeadlineOnly: true, mobility: 'low' })
  const anchor = add('已有出发安排', 1, 15, 16, { mobility: 'low' })
  add('通勤', 1, 14, 15, { tripFor: anchor })
  add('后天会议', 2, 9, 11)
  const s = shield()
  const view = s.act({ kind: 'buffer', value: true })
  expect(view.loadMinutes).toEqual([540, 420])
  expect(view.proposal).toBeUndefined()
  add('多一小时', 0, 16, 17)
  const proposal = s.refresh().proposal!
  expect(proposal.moves.map(move => [move.eventId, move.to])).toEqual([[a, at(2, 11)], [b, at(2, 12)]])
  expect(service.findEvent(a)?.startAt).toBe(at(1, 9))
  add('新安排', 2, 11, 12)
  expect(() => s.act({ kind: 'confirm', id: proposal.id })).toThrow(/变化/)
  expect(service.findEvent(a)?.startAt).toBe(at(1, 9))
  const updated = s.refresh().proposal!
  expect(s.act({ kind: 'confirm', id: updated.id }).proposal).toBeUndefined()
  expect(service.findEvent(a)?.startAt).toBe(at(2, 12))
  expect(service.findEvent(b)?.startAt).toBe(at(2, 13))
  expect(store.snapshot().reminders.map(r => r.plannedAt)).toEqual([at(2, 12) - REMINDER_LEAD_MS, at(2, 13) - REMINDER_LEAD_MS])
  expect(() => s.act({ kind: 'confirm', id: updated.id })).toThrow()
})

it('requires distinct late-night bursts and respects dismissal across reloads', () => {
  const id = add('洗衣', 1, 10, 11, { mobility: 'low' })
  const s = shield()
  s.act({ kind: 'buffer', value: true })
  for (let i = 0; i < 12; i++) { now += MINUTE_MS; s.recordActivity() }
  expect(s.refresh().proposal).toBeUndefined()
  now = at(0, 23)
  for (let i = 0; i < 90; i++) s.recordActivity()
  expect(s.refresh().proposal).toBeUndefined()
  for (let i = 0; i < 11; i++) { now += MINUTE_MS; s.recordActivity() }
  const proposal = s.refresh().proposal!
  expect(proposal.reason).toContain('深夜')
  expect(s.act({ kind: 'dismiss', id: proposal.id }).proposal).toBeUndefined()
  expect(shield().refresh().proposal).toBeUndefined()
  expect(service.findEvent(id)?.startAt).toBe(at(1, 10))
})

it('leaves an already full destination alone and never schedules work overnight', () => {
  add('昨天满', -1, 9, 17)
  add('今天满', 0, 9, 17)
  add('弹性事项', 1, 22, 23, { mobility: 'low' })
  add('后天忙碌', 2, 9, 16)
  expect(shield().act({ kind: 'buffer', value: true }).proposal).toBeUndefined()
})
