import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registerFocusTimer } from '@main/focus-timer'
import type { AppContext } from '@main/app-context'
import { focusProgress, focusTimeLeft, type FocusTimer } from '@shared/focus-timer'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { MINUTE_MS, startOfDay } from '@shared/time-kit'

const { register, floating } = vi.hoisted(() => ({
  register: vi.fn(),
  floating: { isDestroyed: () => false, send: vi.fn(), on: vi.fn(), once: vi.fn(), setWindowOpenHandler: vi.fn() }
}))
vi.mock('electron', () => ({
  ipcMain: { handle: register },
  screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 900, height: 700 } }) },
  BrowserWindow: class {
    webContents = floating
    once = vi.fn()
    isDestroyed = () => false
    loadFile = vi.fn().mockResolvedValue(undefined)
    loadURL = vi.fn().mockResolvedValue(undefined)
  }
}))

const main = { isDestroyed: () => false, send: vi.fn() }
const owner = { webContents: main, isDestroyed: () => false, getBounds: vi.fn() } as unknown as BrowserWindow
const getWeek = vi.fn()
const handler = (channel: string) => register.mock.calls.find(([name]) => name === channel)![1]
const read = (sender = main): FocusTimer => handler(IPC_CHANNELS.focusRead)({ sender })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 13, 14))
  vi.clearAllMocks()
  registerFocusTimer({
    clock: Date.now,
    scheduleService: { getWeek } as unknown as AppContext['scheduleService']
  }, () => owner)
})

afterEach(() => { vi.useRealTimers() })

it('shares elapsed focus time across both windows, excluding pauses through completion', () => {
  const act = handler(IPC_CHANNELS.focusAction)
  const durationMs = 60 * MINUTE_MS
  handler(IPC_CHANNELS.focusStart)({ sender: main }, { task: '学习高等数学', minutes: 60 })
  const session = read().session
  expect(session?.id).toBeTruthy()
  expect(focusProgress(read(), Date.now() - 1000)).toBe(0)
  vi.advanceTimersByTime(20 * MINUTE_MS)
  act({ sender: main }, 'float')
  expect(focusProgress(read(floating), Date.now())).toBeCloseTo(1 / 3)
  act({ sender: floating }, 'pause')
  vi.advanceTimersByTime(durationMs)
  expect(read()).toEqual({ phase: 'paused', session, task: '学习高等数学', durationMs, remainingMs: 40 * MINUTE_MS })
  expect(focusProgress(read(), Date.now())).toBeCloseTo(1 / 3)
  act({ sender: floating }, 'resume')
  vi.advanceTimersByTime(20 * MINUTE_MS)
  expect(focusTimeLeft(read(), Date.now())).toBe('00:20:00')
  expect(focusProgress(read(), Date.now())).toBeCloseTo(2 / 3)
  vi.advanceTimersByTime(20 * MINUTE_MS)
  const complete = { session, phase: 'complete', task: '学习高等数学', durationMs }
  for (const sender of [main, floating]) {
    expect(sender.send).toHaveBeenLastCalledWith(IPC_CHANNELS.focusChanged, complete)
    expect(focusProgress(read(sender), Date.now())).toBe(1)
  }
})

it('measures an ongoing event from the click, preserving sub-second precision and expiry on read', () => {
  const now = Date.now()
  const item = { eventId: 'event', title: '读书', timeLabel: 'timed', startAt: now - MINUTE_MS, endAt: now + 1500 }
  getWeek.mockReturnValue({ ok: true, data: { days: [{ date: startOfDay(now), items: [item] }] } })
  handler(IPC_CHANNELS.focusStart)({ sender: main }, { eventId: item.eventId })
  const timer = read()
  expect(timer.durationMs).toBe(1500)
  expect(focusProgress(timer, now)).toBe(0)
  expect(focusProgress(timer, now + 750)).toBe(0.5)
  expect(focusTimeLeft(timer, now + 750)).toBe('00:00:01')
  vi.setSystemTime(item.endAt + 1000)
  expect(focusProgress(timer, Date.now())).toBe(1)
  expect(read()).toEqual({ phase: 'complete', session: timer.session, task: '读书', durationMs: 1500 })
})
