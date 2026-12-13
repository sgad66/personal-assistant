// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WeekItem } from '@shared/domain/types'
import type { FocusTimer } from '@shared/focus-timer'
import { getWeekStart, MINUTE_MS, startOfDay } from '@shared/time-kit'
import Sidebar from '@renderer/components/Sidebar'
import FocusPage, { FloatingFocusTimer } from '@renderer/pages/FocusPage'
import { usePreferencesStore } from '@renderer/stores/preferences-store'

let host: HTMLDivElement
let root: Root
let updateTimer: (value: FocusTimer | null) => void
const onExit = vi.fn()
const start = vi.fn<typeof window.pa.focus.start>()
const action = vi.fn<typeof window.pa.focus.act>()
const read = vi.fn<typeof window.pa.focus.read>()
const week = vi.fn<typeof window.pa.schedule.week>()
const now = new Date(2026, 11, 13, 14).getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('pa', {
    focus: {
      start, act: action, read,
      onChanged: (fn: typeof updateTimer) => { updateTimer = fn; return () => undefined }
    },
    schedule: { week, onChanged: () => () => undefined }
  })
  read.mockResolvedValue(null)
  setSchedule([])
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  usePreferencesStore.setState(usePreferencesStore.getInitialState(), true)
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  vi.useRealTimers()
})

function setSchedule(items: WeekItem[]): void {
  week.mockResolvedValue({
    weekStart: getWeekStart(now), weekEndExclusive: getWeekStart(now) + 7 * 24 * 60 * MINUTE_MS,
    days: [{ date: startOfDay(now), isToday: true, items }], totalCount: items.length, revision: 0
  })
}

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((item) =>
    item.getAttribute('aria-label') === label || item.textContent?.trim() === label
  )
  if (!found) throw new Error('Missing button: ' + label)
  return found
}

function change(selector: string, value: string): void {
  const field = host.querySelector<HTMLInputElement>(selector)!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function render(): Promise<void> {
  await act(async () => root.render(createElement(FocusPage, { onExit })))
}

it.each(['classic', 'pixel16', 'nebula'] as const)('offers focus in both %s navigation layouts', (uiStyle) => {
  const onEnterFocus = vi.fn()
  const onNavigate = vi.fn()
  for (const navPosition of ['left', 'center'] as const) {
    act(() => {
      usePreferencesStore.setState({ uiStyle, navPosition })
      root.render(createElement(Sidebar, {
        page: 'home', theme: 'light', aiStatus: 'local',
        onEnterFocus, onNavigate, onShowMini: vi.fn(), onToggleTheme: vi.fn()
      }))
    })
    act(() => button('专注').click())
  }
  expect(onEnterFocus).toHaveBeenCalledTimes(2)
  expect(onNavigate).not.toHaveBeenCalled()
})

it('offers a running event and still accepts a custom task and duration', async () => {
  const ongoing: WeekItem = {
    eventId: 'ongoing', title: '读书', startAt: now - MINUTE_MS, endAt: now + 15 * MINUTE_MS,
    timeLabel: 'timed', hasConflict: false, continuation: 'none'
  }
  setSchedule([ongoing, { ...ongoing, eventId: 'deadline', title: '作业截止', isDeadlineOnly: true }])
  await render()
  expect(host.textContent).toContain('剩余约 15 分钟')
  expect(host.textContent).not.toContain('作业截止')
  await act(async () => button('按日程开始：读书').click())
  expect(start).toHaveBeenCalledWith({ eventId: 'ongoing' })

  expect(button('开始专注').disabled).toBe(true)
  change('input[maxlength]', ' 整理资料 ')
  change('input[type=number]', '0')
  expect(button('开始专注').disabled).toBe(true)
  change('input[type=number]', '12')
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '整理资料', minutes: 12 })
})

it('updates the preview and validates preset and custom durations', async () => {
  await render()
  const preview = host.querySelector('.focus-timer-digits')!
  expect(preview.textContent).toBe('25:00')
  act(() => button('45 分钟').click())
  expect(preview.textContent).toBe('45:00')
  expect(button('45 分钟').getAttribute('aria-pressed')).toBe('true')
  change('input[maxlength]', '读书')
  change('input[type=number]', '1441')
  expect(button('开始专注').disabled).toBe(true)
  expect(host.querySelector('#focus-duration-error')).not.toBeNull()
  change('input[type=number]', '90')
  expect(host.querySelector('#focus-duration-error')).toBeNull()
  expect(button('45 分钟').getAttribute('aria-pressed')).toBe('false')
  expect(preview.textContent).toBe('01:30:00')
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '读书', minutes: 90 })
})

it('tracks server timer updates and exits after confirmation', async () => {
  await render()
  act(() => updateTimer({ task: '整理资料', phase: 'running', endsAt: now + MINUTE_MS }))
  const timer = host.querySelector('[role=timer]')!
  expect(timer.textContent).toBe('00:01:00')
  act(() => vi.advanceTimersByTime(2600))
  expect(timer.textContent).toBe('00:00:58')
  await act(async () => button('切换到置顶浮窗').click())
  expect(action).toHaveBeenLastCalledWith('float')
  const dialog = host.querySelector('dialog')!
  dialog.showModal = () => { dialog.open = true }
  act(() => button('结束专注').click())
  expect(dialog.open).toBe(true)
  await act(async () => button('结束并退出').click())
  expect(action).toHaveBeenLastCalledWith('end')
  await act(async () => updateTimer(null))
  expect(onExit).toHaveBeenCalledOnce()
})

it('renders an already paused timer in the floating window and offers restore', async () => {
  read.mockResolvedValue({ task: '复习', phase: 'paused', remainingMs: 35_000 })
  await act(async () => root.render(createElement(FloatingFocusTimer)))
  expect(host.querySelector('[role=timer]')?.textContent).toBe('00:00:35')
  await act(async () => button('继续计时').click())
  expect(action).toHaveBeenLastCalledWith('resume')
  await act(async () => button('恢复专注界面').click())
  expect(action).toHaveBeenLastCalledWith('restore')
})
