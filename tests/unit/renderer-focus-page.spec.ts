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
import { catalog, type FocusScene } from '@renderer/focus/scenes'
import { sceneVideos } from '@renderer/focus/scene-videos'
import * as pixelScene from '@renderer/focus/pixel-scene'
import { usePreferencesStore } from '@renderer/stores/preferences-store'
import { readProgress } from '@renderer/focus-progress'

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
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }))
  // jsdom exposes the media API but has no playback engine. Track each
  // element independently so a stale loop cannot pass a scene switch check.
  const playing = new WeakSet<HTMLMediaElement>()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    playing.add(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    playing.delete(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
    return !playing.has(this)
  })
  localStorage.removeItem('pa-focus-scenes-v1')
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
  localStorage.clear()
  act(() => root.unmount())
  host.remove()
  localStorage.removeItem('pa-focus-scenes-v1')
  usePreferencesStore.setState(usePreferencesStore.getInitialState(), true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label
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

function currentLoop(): HTMLVideoElement {
  const video = host.querySelector<HTMLVideoElement>('.focus-landscape > video.focus-loop')
  if (!video) throw new Error('Missing focus loop')
  return video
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
  act(() => button('自定义').click())
  change('input[type=number]', '0')
  expect(button('开始专注').disabled).toBe(true)
  change('input[type=number]', '12')
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '整理资料', minutes: 12 })
})

it('opens the task picker, returns to the input and can unlink without losing the task', async () => {
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([{ id: 'a', title: '读书', due: '', done: false }]))
  await render()
  const dialog = host.querySelector<HTMLDialogElement>('dialog[aria-label="关联待办"]')!
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => { dialog.open = false }
  act(() => button('选待办').click())
  expect(dialog.open).toBe(true)
  act(() => button('读书').click())
  expect(dialog.open).toBe(false)
  expect(document.activeElement).toBe(host.querySelector('input[aria-label="专注事项"]'))
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '读书', minutes: 25, assignmentId: 'a' })
  act(() => button('已关联待办').click())
  act(() => button('读书取消关联').click())
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenLastCalledWith({ task: '读书', minutes: 25 })
})

it('updates the preview and validates preset and custom durations', async () => {
  await render()
  const preview = host.querySelector('.focus-timer-digits')!
  expect(preview.textContent).toBe('25:00')
  act(() => button('45 分钟').click())
  expect(preview.textContent).toBe('45:00')
  expect(button('45 分钟').getAttribute('aria-pressed')).toBe('true')
  change('input[maxlength]', '读书')
  expect(host.querySelector('input[type=number]')).toBeNull()
  act(() => button('自定义').click())
  expect(document.activeElement).toBe(host.querySelector('input[type=number]'))
  change('input[type=number]', '1441')
  expect(button('开始专注').disabled).toBe(true)
  expect(host.querySelector('#focus-duration-error')).not.toBeNull()
  act(() => button('减少一分钟').click())
  expect(preview.textContent).toBe('24:00:00')
  expect(button('增加一分钟').disabled).toBe(true)
  change('input[type=number]', '1')
  expect(button('减少一分钟').disabled).toBe(true)
  act(() => button('增加一分钟').click())
  expect(preview.textContent).toBe('02:00')
  change('input[type=number]', '90')
  expect(host.querySelector('#focus-duration-error')).toBeNull()
  expect(button('45 分钟').getAttribute('aria-pressed')).toBe('false')
  expect(preview.textContent).toBe('01:30:00')
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '读书', minutes: 90 })
})

it('adds a step on demand and keeps the task when switching back to a preset', async () => {
  await render()
  change('input[aria-label="专注事项"]', '复习')
  expect(host.querySelector('input[aria-label="估时步骤"]')).toBeNull()
  act(() => button('添加步骤').click())
  change('input[aria-label="估时步骤"]', '整理笔记')
  act(() => button('自定义').click())
  change('input[type=number]', '32')
  act(() => button('15 分钟').click())
  expect(host.querySelector('input[type=number]')).toBeNull()
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenCalledWith({ task: '复习', step: '整理笔记', minutes: 15 })
  act(() => button('移除步骤').click())
  expect(document.activeElement).toBe(host.querySelector('input[aria-label="专注事项"]'))
  await act(async () => button('开始专注').click())
  expect(start).toHaveBeenLastCalledWith({ task: '复习', minutes: 15 })
})

it('tracks server timer updates and exits after confirmation', async () => {
  await render()
  act(() => updateTimer({ task: '整理资料', phase: 'running', endsAt: now + MINUTE_MS, durationMs: MINUTE_MS }))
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

it('saves a paused checkpoint and restores its exact timer after reopening focus', async () => {
  await render()
  const session = { id: crypto.randomUUID(), durationMs: 30 * MINUTE_MS, step: '调试' }
  act(() => updateTimer({ task: '实验', session, durationMs: session.durationMs, phase: 'running', endsAt: now + MINUTE_MS }))
  const dialog = host.querySelector('dialog')!
  dialog.showModal = () => { dialog.open = true }
  act(() => updateTimer({ task: '实验', session, durationMs: session.durationMs, phase: 'paused', reviewRequest: 1, remainingMs: 45212 }))
  expect(dialog.open).toBe(true)
  const text = host.querySelector('textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(text, '第三组参数还没核对')
    text.dispatchEvent(new Event('input', { bubbles: true }))
  })
  change('input[placeholder*="指导书"]', '指导书第 4 页')
  await act(async () => button('保存并退出').click())
  expect(action).toHaveBeenCalledWith('end')
  expect(readProgress()[0]).toMatchObject({ next: '核对第三组参数', remainingMs: 45212 })
  act(() => root.render(null))
  await render()
  expect(host.textContent).toContain('指导书第 4 页')
  await act(async () => button('继续').click())
  expect(start).toHaveBeenCalledWith(expect.objectContaining({ resumeId: session.id, remainingMs: 45212 }))
  act(() => updateTimer({ task: '实验', session, durationMs: 45212, phase: 'running', endsAt: now + 45212 }))
  expect(host.querySelector('.focus-schedule h2')?.textContent).toBe('调试')
})

it('keeps the note visible without repeating the task as the default step', async () => {
  const task = '检查实验报告'
  const session = { id: crypto.randomUUID(), durationMs: MINUTE_MS, step: task }
  localStorage.setItem('pa-focus-progress-v1', JSON.stringify([{
    id: session.id, task, step: task, note: '已核对数据', resource: '', next: '', planned: 1,
    spentMs: 10000, remainingMs: 50000, savedAt: now
  }]))
  read.mockResolvedValue({ task, session, durationMs: 50000, phase: 'running', endsAt: now + 50000 })
  await render()
  expect(host.querySelector('.focus-schedule')?.textContent).toBe('已核对数据')
})

it('renders an already paused timer in the floating window and offers restore', async () => {
  read.mockResolvedValue({ task: '复习', phase: 'paused', remainingMs: 35_000, durationMs: MINUTE_MS })
  await act(async () => root.render(createElement(FloatingFocusTimer)))
  expect(host.querySelector('[role=timer]')?.textContent).toBe('00:00:35')
  await act(async () => button('继续计时').click())
  expect(action).toHaveBeenLastCalledWith('resume')
  await act(async () => button('恢复专注界面').click())
  expect(action).toHaveBeenLastCalledWith('restore')
})

it.each(['classic', 'pixel16', 'nebula'] as const)('shows the selected %s scene in the floating timer', async uiStyle => {
  usePreferencesStore.setState({ uiStyle })
  localStorage.setItem('pa-focus-scenes-v1', JSON.stringify({ activeScene: 'studio', brightness: 66 }))
  read.mockResolvedValue({ task: '复习', phase: 'paused', remainingMs: 35_000, durationMs: MINUTE_MS })
  await act(async () => root.render(createElement(FloatingFocusTimer)))
  const plate = host.querySelector<HTMLImageElement>('.focus-float-art')!
  expect(plate.getAttribute('src')).toBe(catalog[uiStyle].studio.image)
  expect(plate.style.opacity).toBe('0.66')
})

it('preserves the plain view in the floating timer', async () => {
  localStorage.setItem('pa-focus-scenes-v1', JSON.stringify({ activeScene: 'studio', plain: true }))
  read.mockResolvedValue({ task: '读书', phase: 'paused', remainingMs: 25_000, durationMs: MINUTE_MS })
  await act(async () => root.render(createElement(FloatingFocusTimer)))
  expect(host.querySelector('.focus-float-art')).toBeNull()
  expect(host.querySelector('[role=timer]')?.textContent).toBe('00:00:25')
})

it.each([
  ['背英语单词', 'library'], ['写代码', 'code'], ['准备考研', 'study'],
  ['翻书', 'library'], ['打字', 'code'], ['写字', 'study'], ['休息', 'trail'], ['喝茶', 'cafe'],
  ['学习高等数学', 'study'], ['健身', 'trail'], ['树下休息', 'trail'], ['写小说', 'cafe'], ['画画', 'studio'],
  ['读小说', 'library'], ['学习 Python', 'code'], ['整理资料', 'library']
])('previews %s using the local %s illustration', async (task, scene) => {
  await render()
  change('input[maxlength]', task)
  expect(host.querySelector('.focus-backdrop')?.getAttribute('data-scene')).toBe(scene)
  expect(host.querySelector('.focus-art')?.getAttribute('src')).toContain(scene + '.webp')
})

it('keeps pixel workstations indoors and chooses the selected activity for unrecognized titles', async () => {
  usePreferencesStore.setState({ uiStyle: 'pixel16' })
  await render()
  const backdrop = host.querySelector<HTMLElement>('.focus-backdrop')!
  change('input[maxlength]', '写代码')
  act(() => button('场景设置，霓虹阁楼').click())
  act(() => button('霞光树荫').click())
  expect(backdrop.dataset.activity).toBe('trail')
  change('input[maxlength]', '慢跑')
  act(() => button('海风画室').click())
  expect(backdrop.dataset.activity).toBe('studio')
  change('input[maxlength]', '整理资料')
  expect(backdrop.dataset.activity).toBe('studio')
})

it('keeps the pixel companion on task through scene changes and handles Escape locally', async () => {
  usePreferencesStore.setState({ uiStyle: 'pixel16' })
  await render()
  change('input[maxlength]', '写代码')
  const backdrop = host.querySelector<HTMLElement>('.focus-backdrop')!
  expect(backdrop.dataset.companion).toBe('true')
  expect(backdrop.querySelectorAll('canvas')).toHaveLength(1)
  const layer = backdrop.querySelector<HTMLCanvasElement>('.focus-landscape canvas.focus-effects')!
  expect([layer.width, layer.height]).toEqual([418, 235])
  expect(backdrop.querySelector('img')?.src).toContain('/pixel/code.webp')
  expect(host.querySelector('.focus-bitmap')).not.toBeNull()
  act(() => button('场景设置，霓虹阁楼').click())
  act(() => button('港湾咖啡馆').click())
  expect(backdrop.dataset.scene).toBe('cafe')
  expect(backdrop.dataset.activity).toBe('code')
  change('input[aria-label="动态强度"]', '0')
  change('input[aria-label="背景亮度"]', '66')
  expect(backdrop.style.opacity).toBe('0.66')
  act(() => button('极简纯色').click())
  expect(host.querySelector('canvas')).toBeNull()
  expect(button('人物陪伴').disabled).toBe(true)
  expect(JSON.parse(localStorage.getItem('pa-focus-scenes-v1')!)).toEqual({ brightness: 66, motion: 0, plain: true, companion: true })
  act(() => button('自动匹配').click())
  expect(backdrop.dataset.scene).toBe('code')
  act(() => button('自动匹配').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(host.querySelector('.focus-scene-menu')).toBeNull()
  expect(onExit).not.toHaveBeenCalled()
})

it('lowers both hands and stops drawing after a stretch even when frames arrive late', async () => {
  usePreferencesStore.setState({ uiStyle: 'pixel16' })
  read.mockResolvedValue({ task: '自习', phase: 'complete', durationMs: MINUTE_MS })
  const draw = vi.spyOn(pixelScene, 'drawPixelScene').mockImplementation(() => {})
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
  await render()
  const layer = host.querySelector('canvas')!
  Object.defineProperty(layer, 'getContext', { value: () => ({}) })
  act(() => host.querySelector('.focus-art')!.dispatchEvent(new Event('load')))

  // Simulate a busy renderer delivering just one of its requested frames
  // per 400 ms. The end pose must follow visible time, not frame count.
  const frame = (ms: number) => {
    clock.mockReturnValue(ms)
    act(() => vi.advanceTimersByTime(84))
    return draw.mock.lastCall?.[6]
  }
  for (let ms = 400; ms < 2800; ms += 400) frame(ms)
  expect(frame(2800)?.stretch).toBe(1)
  for (let ms = 3200; ms < 5200; ms += 400) frame(ms)
  expect(frame(5200)).toMatchObject({ stretch: 0, settle: 1, write: 0 })
  const count = draw.mock.calls.length
  frame(5600)
  expect(draw).toHaveBeenCalledTimes(count)
})

it('recovers from invalid preferences and uses the active event, not an unsent draft', async () => {
  localStorage.setItem('pa-focus-scenes-v1', 'invalid')
  usePreferencesStore.setState({ uiStyle: 'nebula' })
  await render()
  expect(host.querySelector('.focus-orbit')).not.toBeNull()
  expect(currentLoop().getAttribute('src')).toBe(sceneVideos.nebula.library?.src)
  change('input[maxlength]', '画画')
  act(() => vi.advanceTimersByTime(150))
  const task = '学习高等数学'
  const durationMs = 60 * MINUTE_MS
  act(() => updateTimer({ task, phase: 'running', endsAt: Date.now() + durationMs, durationMs }))
  expect(host.querySelector('[role=timer]')?.textContent).toBe('01:00:00')
  expect(host.querySelector('.focus-backdrop')?.getAttribute('data-scene')).toBe('study')
  const study = currentLoop()
  expect(study.getAttribute('src')).toBe(sceneVideos.nebula.study?.src)
  expect(study.paused).toBe(false)
  study.currentTime = 2
  const progress = host.querySelector('progress')!
  act(() => updateTimer({ task, phase: 'paused', remainingMs: 40 * MINUTE_MS, durationMs }))
  act(() => vi.advanceTimersByTime(5000))
  expect(study.paused).toBe(true)
  expect(progress.value).toBeCloseTo(1 / 3)
  const arc = host.querySelector('.focus-orbit [stroke-dasharray][pathLength]')!
  expect(parseFloat(arc.getAttribute('stroke-dasharray')!)).toBeCloseTo(1 / 3)
  act(() => updateTimer({ task, phase: 'running', endsAt: Date.now() + 40 * MINUTE_MS, durationMs }))
  expect(currentLoop()).toBe(study)
  expect(study.currentTime).toBe(2)
  expect(study.paused).toBe(false)
  act(() => updateTimer({ task, phase: 'complete', durationMs }))
  expect(study.paused).toBe(true)
  expect(progress.value).toBe(1)
  expect(host.querySelector('[role=status]')?.textContent).toBe('辛苦了，休息一下吧')
  await act(async () => button('结束专注').click())
  expect(action).toHaveBeenCalledWith('end')
})

it.each(['classic', 'pixel16', 'nebula'] as const)('uses six local %s thumbnails, activities and a stable open menu', async uiStyle => {
  usePreferencesStore.setState({ uiStyle })
  await render()
  const scenes = catalog[uiStyle]
  const backdrop = host.querySelector<HTMLElement>('.focus-backdrop')!
  const tools = host.querySelector<HTMLElement>('.focus-tools')!
  act(() => button('场景设置，' + scenes.library.title).click())
  expect(host.querySelectorAll('.focus-scene-grid img')).toHaveLength(6)
  for (const id of Object.keys(scenes) as FocusScene[]) {
    const scene = scenes[id]
    const option = button(scene.title)
    act(() => option.click())
    expect(option.getAttribute('aria-pressed')).toBe('true')
    expect(option.querySelector('img')?.getAttribute('src')).toBe(scene.image)
    if (uiStyle === 'pixel16') {
      expect(backdrop.querySelector('img')?.getAttribute('src')).toBe(scene.image)
      expect(backdrop.querySelector('video')).toBeNull()
    } else {
      const video = currentLoop()
      const clip = sceneVideos[uiStyle][id]
      expect(video.getAttribute('src')).toBe(clip?.src)
      expect(video.getAttribute('poster')).toBe(clip?.poster)
      expect(video.src).toContain(`/loops/${uiStyle}/${id}.webm`)
      expect(video.poster).toContain(`/loops/${uiStyle}/${id}.webp`)
      expect(video).toMatchObject({ muted: true, loop: true, playsInline: true, preload: 'none', paused: false })
      expect(backdrop.querySelectorAll('video')).toHaveLength(1)
      expect(backdrop.querySelector('canvas')).toBeNull()
    }
    expect(backdrop.dataset.scene).toBe(id)
    expect(backdrop.dataset.activity).toBe(id)
    if (uiStyle === 'nebula' && (id === 'code' || id === 'cafe')) {
      expect(backdrop.dataset.side).toBe('left')
    }
    expect(tools.dataset.side).toBe('right')
  }
  act(() => button(scenes.trail.title).click())
  act(() => button('场景设置，' + scenes.trail.title).click())
  expect(tools.dataset.side).toBe('left')
})

it('has different art and names for all 18 environments', () => {
  const items = Object.values(catalog).flatMap(scenes => Object.values(scenes))
  expect(new Set(items.map(item => item.image)).size).toBe(18)
  expect(new Set(items.map(item => item.title)).size).toBe(18)
})

it.each([
  ['classic', 'studio'], ['nebula', 'study'], ['nebula', 'studio'], ['nebula', 'cafe']
] as const)('keeps the %s %s film moving without its companion and uses the matching fallback', async (uiStyle, scene) => {
  usePreferencesStore.setState({ uiStyle })
  await render()
  act(() => button('场景设置，' + catalog[uiStyle].library.title).click())
  act(() => button(catalog[uiStyle][scene].title).click())
  const original = currentLoop()
  act(() => button('人物陪伴').click())
  expect(original.paused).toBe(true)
  const empty = currentLoop()
  expect(empty.src).toContain(`/loops/${uiStyle}/${scene}-empty.webm`)
  expect(empty.poster).toContain(`/loops/${uiStyle}/${scene}-empty.webp`)
  expect(empty).toMatchObject({ muted: true, loop: true, paused: false })
  expect(host.querySelector('.focus-landscape canvas')).toBeNull()
  act(() => empty.dispatchEvent(new Event('error')))
  expect(host.querySelector<HTMLImageElement>('.focus-loop-poster')?.src).toBe(empty.poster)
  act(() => button('人物陪伴').click())
  expect(currentLoop().src).toBe(original.src)
  expect(currentLoop().paused).toBe(false)
})

it.each(['classic', 'nebula'] as const)('keeps both %s studio clips smooth at low intensity without restarting', async uiStyle => {
  usePreferencesStore.setState({ uiStyle })
  await render()
  act(() => button('场景设置，' + catalog[uiStyle].library.title).click())
  act(() => button(catalog[uiStyle].studio.title).click())
  const setMotion = (value: number) => change('input[aria-label="动态强度"]', String(value))
  for (const companion of [true, false]) {
    if (!companion) act(() => button('人物陪伴').click())
    const video = currentLoop()
    video.currentTime = 3
    setMotion(0)
    expect(video.paused).toBe(true)
    let previous = 0
    for (const value of [1, 10, 35, 55, 85, 100]) {
      setMotion(value)
      expect(currentLoop()).toBe(video)
      expect(video.currentTime).toBe(3)
      expect(video.paused).toBe(false)
      expect(video.playbackRate).toBeGreaterThan(previous)
      expect(video.playbackRate * 48).toBeGreaterThanOrEqual(30)
      if (value === 55) expect(video.playbackRate).toBe(1)
      previous = video.playbackRate
    }
    expect(video.playbackRate * 48).toBe(60)
  }
})

it.each(['classic', 'nebula'] as const)('keeps %s café ambience near real time across the motion range', async uiStyle => {
  usePreferencesStore.setState({ uiStyle })
  await render()
  change('input[maxlength]', '喝茶')
  const film = currentLoop()
  expect(film.src).toContain('/cafe.webm')
  expect(film.playbackRate).toBe(1)
  act(() => button('场景设置，' + catalog[uiStyle].cafe.title).click())
  change('input[aria-label="动态强度"]', '1')
  expect(film.playbackRate).toBeGreaterThanOrEqual(.8)
  expect(film.playbackRate).toBeLessThan(1)
  change('input[aria-label="动态强度"]', '100')
  expect(currentLoop()).toBe(film)
  expect(film.playbackRate).toBe(1.2)
})

it('respects reduced motion, background visibility and motion controls on a single loop', async () => {
  const reduced = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => reduced)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  usePreferencesStore.setState({ uiStyle: 'classic' })
  await render()
  const video = currentLoop()
  expect(video.paused).toBe(true)
  expect(video.poster).toContain('/classic/library.webp')
  expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
  reduced.matches = false
  act(() => { reduced.dispatchEvent(new Event('change')) })
  expect(video.paused).toBe(false)
  expect(video.playbackRate).toBe(1)
  act(() => button('场景设置，日光图书馆').click())
  change('input[aria-label="动态强度"]', '0')
  expect(video.paused).toBe(true)
  change('input[aria-label="动态强度"]', '85')
  expect(video.paused).toBe(false)
  expect(video.playbackRate).toBeGreaterThan(1)
  hidden.mockReturnValue(true)
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(video.paused).toBe(true)
  hidden.mockReturnValue(false)
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(video.paused).toBe(false)
  expect(currentLoop()).toBe(video)
  act(() => button('极简纯色').click())
  expect(video.paused).toBe(true)
  expect(host.querySelector('.focus-landscape')).toBeNull()
})

it.each(['decode', 'play'] as const)('keeps the matching poster on a %s failure and retries on a new scene', async failure => {
  usePreferencesStore.setState({ uiStyle: 'nebula' })
  if (failure === 'play') {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Unsupported', 'NotSupportedError'))
  }
  await render()
  if (failure === 'decode') act(() => { currentLoop().dispatchEvent(new Event('error')) })
  const fallback = host.querySelector('img.focus-loop-poster')!
  expect(fallback.getAttribute('src')).toBe(sceneVideos.nebula.library?.poster)
  expect(host.querySelector('.focus-landscape video, .focus-landscape canvas')).toBeNull()
  change('input[maxlength]', '树下休息')
  expect(host.querySelector('img.focus-loop-poster')).toBeNull()
  expect(currentLoop().getAttribute('src')).toBe(sceneVideos.nebula.trail?.src)
  expect(currentLoop().paused).toBe(false)
})

it('upgrades old scene settings, persists a companion opt-out and leaves scenery enabled', async () => {
  const saved = { brightness: 72, motion: 31, plain: false }
  localStorage.setItem('pa-focus-scenes-v1', JSON.stringify(saved))
  usePreferencesStore.setState({ uiStyle: 'classic' })
  await render()
  act(() => button('场景设置，日光图书馆').click())
  expect(button('人物陪伴').getAttribute('aria-checked')).toBe('true')
  const original = currentLoop()
  act(() => button('人物陪伴').click())
  expect(original.paused).toBe(true)
  expect(host.querySelector('video')).toBeNull()
  expect(host.querySelector('img.focus-art')?.getAttribute('src')).toBe(catalog.classic.library.image)
  expect(JSON.parse(localStorage.getItem('pa-focus-scenes-v1')!)).toEqual({ ...saved, companion: false })
  expect(host.querySelector('.focus-backdrop[data-companion=false] canvas.focus-effects')).not.toBeNull()
  act(() => root.render(null))
  usePreferencesStore.setState({ uiStyle: 'nebula' })
  await render()
  act(() => button('场景设置，轨道书舱').click())
  expect(button('人物陪伴').getAttribute('aria-checked')).toBe('false')
  expect(host.querySelector('.focus-backdrop[data-companion=false] img')).not.toBeNull()
  expect(host.querySelector('video')).toBeNull()
  act(() => button('人物陪伴').click())
  expect(host.querySelector('.focus-backdrop')?.getAttribute('data-companion')).toBe('true')
  expect(currentLoop().getAttribute('src')).toBe(sceneVideos.nebula.library?.src)
  expect(host.querySelector('canvas.focus-effects')).toBeNull()
})
