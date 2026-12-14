import { beforeEach, expect, it, vi } from 'vitest'
import { registerTravelHandlers } from '@main/ipc/travel'
import type { AppContext } from '@main/app-context'
import { IPC_CHANNELS as channels } from '@shared/ipc-contracts'
import type { Move } from '@shared/context/travel'
import { assembleWeekView } from '@main/services/week-view-assembler'
import { MINUTE_MS as m } from '@shared/time-kit'
import { at, createHarness } from '../helpers/harness'

const ipc = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('electron', () => ({ipcMain: { handle: (channel: string, cb: (...args: unknown[]) => unknown) => ipc.set(channel, cb) }}))
const now = at(2026, 12, 14, 8)
let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness(now)
  registerTravelHandlers({ clock: () => now, store: h.store, scheduleService: h.schedule } as unknown as AppContext)
})
function create(title: string, from: number, to: number, flexible = false) {
  const result = h.schedule.createEvent({title, startAt: now + from*m, endAt: now + to*m, location:'教三楼', sourceModality:'text'})
  if (!result.ok) throw new Error(result.error.code)
  if (flexible) h.schedule.updateEvent(result.data.eventId, {mobility:'flexible'})
  return result.data.eventId
}

function movesForPair(): Move[] {
  create('课', 30, 60)
  return [[60, 90], [90, 100]].map(([from, to], i) => ({
    eventId: create('复习' + i, from, to, true), from: now + from*m, endAt: now + to*m,
    to: now + (from + 20)*m, mobility: 'flexible'
  }))
}

it('updates a batch and reminders in one write and blocks replay', () => {
  const moves = movesForPair()
  const rev = h.store.revision
  expect(h.schedule.rescheduleBatch(moves).ok).toBe(true)
  const after = h.store.snapshot()
  expect(after.revision).toBe(rev+1)
  expect(after.events.map(e => (e.startAt-now)/m)).toEqual([30,80,110])
  expect(after.reminders.filter(r=>!r.handled).map(r=>(r.plannedAt-now)/m)).toEqual([20,70,100])
  expect(h.schedule.rescheduleBatch(moves).ok).toBe(false)
  expect(h.store.revision).toBe(rev+1)
})

it('rejects conflicting, stale and fixed moves without a partial save', () => {
  const moves = movesForPair()
  const id = moves[1].eventId
  create('锁定', 115, 130)
  const before = h.store.snapshot()
  expect(h.schedule.rescheduleBatch(moves).ok).toBe(false)
  expect(h.store.snapshot()).toEqual(before)
  h.schedule.updateEvent(id, {mobility:'fixed'})
  expect(h.schedule.rescheduleBatch([{...moves[1],to:now+150*m}]).ok).toBe(false)
  expect(h.schedule.rescheduleBatch([{...moves[0],endAt:0}]).ok).toBe(false)
})

it('books one linked trip, does not silently move the parent, rejects stale requests', () => {
  const eventId = create('课', 60, 90)
  const anchor = {eventId, title:'课', location:'教三楼', startAt:now+60*m}
  const req = {anchor, depart:now+40*m, origin:'宿舍', errands:[{id:'a', title:'取快递',location:'南门驿站'}]}
  const invoke = (data:unknown) => ipc.get(channels.travelCreate)!({},data)
  expect(() => invoke({...req, anchor:{...anchor,title:'旧'}})).toThrow()
  expect(invoke(req)).toMatchObject({event:{tripFor:eventId, errandIds:['a'], endAt:anchor.startAt}})
  expect(() => invoke(req)).toThrow()
  expect(h.store.snapshot().events).toHaveLength(2)
})

it('checks free time again and keeps standalone errand links in the week view', () => {
  const input = { id: 'todo-1', title: '取快递', location: '驿站', startAt: now + 30*m, endAt: now + 35*m, due: '' }
  const invoke = (data: unknown) => ipc.get(channels.bookErrand)!({}, data)
  create('课', 10, 25)
  expect(() => invoke({ ...input, startAt: now + 20*m })).toThrow()
  expect(() => invoke({ ...input, due: new Date(now + 32*m).toISOString() })).toThrow()
  expect(invoke(input)).toMatchObject({ event: { title: input.title, errandIds: ['todo-1'] } })
  expect(() => invoke({ ...input, startAt: now + 40*m, endAt: now + 45*m })).toThrow()
  const events = h.store.snapshot().events
  const week = assembleWeekView({ events, weekStart: now, now, revision: 1 })
  expect(week.days[0].items[1].errandIds).toEqual(['todo-1'])
  expect(events).toHaveLength(2)
})

it('keeps place extraction local and rejects places that do not occur in the source', async () => {
  const generateReview = vi.fn().mockResolvedValueOnce({ok:true, data:'蓝桥服务台'})
    .mockResolvedValueOnce({ok:true, data:'不存在的门店'})
  const cloud = vi.fn()
  const access = {
    privateText: { kind:'ready', actualPresetId:'local', provider:{generateReview} },
    text: {kind:'ready', actualPresetId:'custom', provider:{generateReview:cloud}}
  }
  registerTravelHandlers({aiRegistry:{current:() => access}} as unknown as AppContext)
  const suggest = () => ipc.get(channels.travelPlace)!({},'去蓝桥服务台取件，取件码123456')
  await expect(suggest()).resolves.toBe('蓝桥服务台')
  expect(generateReview.mock.calls[0][1]).not.toContain('123456')
  await expect(suggest()).rejects.toThrow('原文')
  expect(cloud).not.toHaveBeenCalled()
})
