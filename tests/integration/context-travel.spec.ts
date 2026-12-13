import { beforeEach, expect, it, vi } from 'vitest'
import { registerTravelHandlers } from '@main/ipc/travel'
import type { AppContext } from '@main/app-context'
import { IPC_CHANNELS as channels } from '@shared/ipc-contracts'
import { delayPlan } from '@shared/context/travel'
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

it('commits a domino batch in one write with new reminders and blocks replay', () => {
  const anchorId = create('课', 30, 60)
  create('A', 60, 90, true)
  create('B', 90, 100, true)
  const plan = delayPlan(h.store.snapshot().events, anchorId, 20, now)!
  const req = {anchorId, minutes:20, fingerprint:plan.fingerprint}
  const rev = h.store.revision
  expect(() => ipc.get(channels.travelDelay)!({}, req)).not.toThrow()
  const after = h.store.snapshot()
  expect(after.revision).toBe(rev+1)
  expect(after.events.map(e => (e.startAt-now)/m)).toEqual([30,80,110])
  expect(after.reminders.filter(r=>!r.handled).map(r=>(r.plannedAt-now)/m)).toEqual([20,70,100])
  expect(() => ipc.get(channels.travelDelay)!({}, req)).toThrow()
  expect(h.store.revision).toBe(rev+1)
})

it('rejects conflicting, stale and fixed moves without a partial save', () => {
  const anchorId = create('会', 30, 60)
  create('A', 60, 90, true)
  const id = create('B', 90, 100, true)
  const moves = delayPlan(h.store.snapshot().events, anchorId, 20, now)!.moves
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
