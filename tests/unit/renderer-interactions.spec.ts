// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBlankDraft } from '@shared/ai/draft'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import type { ClipboardSnapshotDto, ConversationMessageDto } from '@shared/ipc-contracts'
import EventForm from '@renderer/components/EventForm'
import ActionPanel from '@renderer/components/ActionPanel'
import InputBar from '@renderer/components/InputBar'
import { compressImageFile } from '@renderer/chat-attachment'
import AiSettingsDialog from '@renderer/components/ai-settings/AiSettingsDialog'
import QuickCapture from '@renderer/components/home/QuickCapture'
import WeekOverview from '@renderer/components/WeekOverview'
import MessageList from '@renderer/components/MessageList'
import ClipboardUfoRadar from '@renderer/components/radar/ClipboardUfoRadar'
import GoalsPage from '@renderer/pages/GoalsPage'
import { getLocalMediaPreview, registerLocalMediaPreview, releaseLocalMediaPreview } from '@renderer/media-preview-cache'
import { useAiSettingsStore } from '@renderer/stores/ai-settings-store'
import { useAgentStore } from '@renderer/stores/agent-store'
import { useGoalStore } from '@renderer/stores/goal-store'
import { useMindStore } from '@renderer/stores/mind-store'
import { usePreferencesStore } from '@renderer/stores/preferences-store'
import { useScheduleStore } from '@renderer/stores/schedule-store'
import { useMicrophoneRecording } from '@renderer/use-microphone-recording'

vi.mock('@renderer/components/radar/UfoDissolveCanvas', () => ({ default: () => null }))
vi.mock('@renderer/components/radar/ClassicExtractCanvas', () => ({ default: () => null }))

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useAiSettingsStore.setState(useAiSettingsStore.getInitialState(), true)
  useAgentStore.setState(useAgentStore.getInitialState(), true)
  useGoalStore.setState(useGoalStore.getInitialState(), true)
  useMindStore.setState(useMindStore.getInitialState(), true)
  usePreferencesStore.setState(usePreferencesStore.getInitialState(), true)
  useScheduleStore.setState(useScheduleStore.getInitialState(), true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function render(element: ReactElement): void {
  act(() => root.render(element))
}

function button(text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.trim() === text)
  if (!found) throw new Error('Missing button: ' + text)
  return found
}

function change(input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string): void {
  const prototype = Object.getPrototypeOf(input)
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function submit(form: HTMLFormElement): Promise<void> {
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

it('retains the original end date when editing a cross-midnight event', async () => {
  const startAt = new Date(2026, 11, 11, 23).getTime()
  const endAt = new Date(2026, 11, 12, 1).getTime()
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  render(createElement(EventForm, { initial: { title: '值班', startAt, endAt }, submitLabel: '保存', onSubmit, onCancel: vi.fn() }))
  const dates = container.querySelectorAll<HTMLInputElement>('input[type=date]')
  expect([dates[0]?.value, dates[1]?.value]).toEqual(['2026-12-11', '2026-12-12'])
  await submit(container.querySelector('form')!)
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ startAt, endAt }))
})

it('shows deadlines and overnight dates and keeps the selection when a submission fails', () => {
  const onResolve = vi.fn()
  const startAt = new Date(2026, 11, 15, 23, 30).getTime()
  const endAt = new Date(2026, 11, 16, 1).getTime()
  useAgentStore.setState({ candidates: [
    { title: '值班', startAt, endAt, missingFields: [] },
    { title: '提交报告', startAt, endAt, deadlineAt: startAt, isDeadlineOnly: true, missingFields: [] }
  ] })
  render(createElement(ActionPanel, { conversationState: 'candidate_select', onResolve, onReparse: vi.fn() }))
  const rows = container.querySelectorAll('.candidate-body em')
  expect(rows[0]?.textContent).toBe('12月15日 周二 23:30 至 12月16日 周三 01:00')
  expect(rows[1]?.textContent).toBe('截止 12月15日 周二 23:30')
  const first = container.querySelector<HTMLInputElement>('input[type=checkbox]')!
  act(() => first.click())
  act(() => button('写入 1 项').click())
  expect(onResolve).toHaveBeenCalledWith({ kind: 'confirm_candidates', selectedIndexes: [1] })
  act(() => { useAgentStore.setState({ busy: true }) })
  expect(button('写入 1 项').disabled).toBe(true)
  act(() => { useAgentStore.setState({ busy: false, error: '写入失败' }) })
  expect(first.checked).toBe(false)
  expect(button('写入 1 项').disabled).toBe(false)
})

it('requires a distinct decision for schedule changes and highlights only the verified source', async () => {
  const onResolve = vi.fn()
  useAgentStore.setState({
    parsePreview: {
      title: '开会', missingFields: [], change: { token: 'review', action: 'modify', before: '明天 14:00' },
      evidence: { label: '对话原文', excerpt: '改到明天下午三点', highlight: '明天下午三点' }
    }
  })
  render(createElement(ActionPanel, { conversationState: 'confirming', onResolve, onReparse: vi.fn() }))
  expect(container.textContent).toContain('原安排 · 明天 14:00')
  expect(container.querySelector('mark')).toBeNull()
  const details = container.querySelector('details')!
  act(() => {
    details.open = true
    details.dispatchEvent(new Event('toggle'))
  })
  expect(container.querySelector('mark')?.textContent).toBe('明天下午三点')
  expect(onResolve).not.toHaveBeenCalled()
  act(() => button('保留原安排').click())
  expect(onResolve).toHaveBeenCalledWith({ kind: 'review_change', token: 'review', choice: 'discard' })
  act(() => button('确认修改').click())
  expect(onResolve).toHaveBeenCalledWith({ kind: 'review_change', token: 'review', choice: 'apply' })
})

it('preserves duration across midnight until an end is explicitly set and validates it', async () => {
  const startAt = new Date(2026, 11, 31, 9).getTime()
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  render(createElement(EventForm, {
    initial: { title: '值班', startAt, endAt: startAt + 90 * 60_000 },
    submitLabel: '保存', onSubmit, onCancel: vi.fn()
  }))
  const dates = container.querySelectorAll<HTMLInputElement>('input[type=date]')
  const clocks = container.querySelectorAll<HTMLInputElement>('input[type=time]')
  change(clocks[0]!, '23:30')
  expect([dates[1]?.value, clocks[1]?.value]).toEqual(['2027-01-01', '01:00'])
  change(clocks[1]!, '02:00')
  change(clocks[0]!, '23:45')
  expect(clocks[1]?.value).toBe('02:00')
  change(dates[1]!, '2026-12-31')
  await submit(container.querySelector('form')!)
  expect(onSubmit).not.toHaveBeenCalled()
  expect(container.querySelector('[role=alert]')?.textContent).toContain('晚于开始时间')
  change(dates[1]!, '2027-01-01')
  expect(container.querySelector('[role=alert]')).toBeNull()
  await submit(container.querySelector('form')!)
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ endAt: new Date(2027, 0, 1, 2).getTime() }))
})

it('uses the selected date for a new deadline and blocks submits while busy', async () => {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const props = { initial: { title: '  交报告  ' }, submitLabel: '创建', onSubmit, onCancel: vi.fn() }
  render(createElement(EventForm, props))
  change(container.querySelector<HTMLInputElement>('input[type=date]')!, '2027-01-03')
  act(() => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  expect(container.querySelector<HTMLInputElement>('input[type=date]')?.value).toBe('2027-01-03')
  await submit(container.querySelector('form')!)
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    title: '交报告', isDeadlineOnly: true, deadlineAt: new Date(2027, 0, 3, 23, 59).getTime()
  }))
  render(createElement(EventForm, { ...props, busy: true }))
  await submit(container.querySelector('form')!)
  expect(onSubmit).toHaveBeenCalledTimes(1)
})

it('supports a one-hour interval and applies the bounds of the selected unit', async () => {
  const create = vi.fn().mockResolvedValue(true)
  const steps = ['整理数据', '写报告']
  const plan = vi.fn().mockResolvedValue({ source: 'ai', steps })
  vi.stubGlobal('pa', { goal: { plan } })
  useGoalStore.setState({ init: async () => {}, create })
  render(createElement(GoalsPage))
  act(() => button('新建目标').click())
  change(container.querySelector('.goal-composer input')!, '每小时检查')
  await submit(container.querySelector('form')!)
  expect(plan).toHaveBeenCalledWith({ title: '每小时检查', instruction: '每小时检查' })
  expect(create).not.toHaveBeenCalled()
  act(() => button('间隔').click())
  const interval = container.querySelector<HTMLInputElement>('input[type=number]')!
  expect([interval.min, interval.max]).toEqual(['15', '1440'])
  change(container.querySelector('select')!, '小时')
  expect([interval.min, interval.max]).toEqual(['1', '24'])
  change(interval, '1')
  expect(interval.checkValidity()).toBe(true)
  await submit(container.querySelector('form')!)
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cadence: 'interval', intervalMinutes: 60, steps }))
})

it('leaves the OpenSpeech backend when the other ASR option is picked', () => {
  const catalog = getPresetCatalog()
  const draft = createBlankDraft(catalog)
  useAiSettingsStore.setState({
    hydrate: async () => {}, catalog,
    draft: { ...draft, bindings: { ...draft.bindings, asr: {
      ...draft.bindings.asr, enabled: true, mode: 'ai', presetId: 'custom',
      source: 'custom_override', endpoint: 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash'
    } } }
  })
  render(createElement(AiSettingsDialog, { onClose: vi.fn() }))
  act(() => container.querySelector<HTMLButtonElement>('#api-tab-asr')!.click())
  const select = container.querySelector<HTMLSelectElement>('.api-form select')!
  expect(container.querySelector('.api-model label')?.textContent).toBe('资源 ID')
  act(() => {
    select.value = 'groq'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(select.value).toBe('groq')
  expect(container.querySelector('.api-model label')?.textContent).toBe('模型 ID')
  expect(useAiSettingsStore.getState().draft?.bindings.asr.presetId).toBe('groq')
})

it('lets the radar retry or close with Escape after a failed save and submits the edited deadline', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 11, 10))
  let capture!: (snapshot: ClipboardSnapshotDto) => void
  vi.stubGlobal('pa', { desktop: { onClipboardUfo: (listener: typeof capture) => { capture = listener; return () => {} } } })
  const createEvent = vi.fn().mockResolvedValue(undefined)
  useScheduleStore.setState({ createEvent })
  render(createElement(ClipboardUfoRadar))
  act(() => capture({ kind: 'text', text: '明晚8点截止提交评审报告' }))
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
  act(() => button('调整').click())
  const datetime = container.querySelector<HTMLInputElement>('input[type=datetime-local]')!
  expect(datetime.value).toBe('2026-12-12T20:00')
  change(datetime, '2026-12-12T21:15')
  act(() => button('确认 (Enter)').click())
  await act(async () => { await vi.advanceTimersByTimeAsync(350) })
  const deadline = new Date(2026, 11, 12, 21, 15).getTime()
  expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ isDeadlineOnly: true, deadlineAt: deadline, endAt: deadline }))
  expect(button('确认 (Enter)').disabled).toBe(false)
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(container.querySelector('[role=dialog]')).toBeNull()
})

it('waits for a staged image before sending text and attachments together', async () => {
  let staged!: (file: { tempFilePath: string }) => void
  const loading = new Promise(resolve => { staged = resolve })
  const stageTempFile = vi.fn(() => loading)
  vi.stubGlobal('pa', { agent: { stageTempFile } })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:queued' }
    static revokeObjectURL() {}
  })
  const onSend = vi.fn().mockResolvedValue(true)
  render(createElement(InputBar, {
    disabled: false, onSend, channelStates: { text: 'available', vision: 'available', asr: 'disabled' }
  }))
  const input = container.querySelector('textarea')!
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!
  const send = container.querySelector<HTMLButtonElement>('.send-button')!
  change(input, '看一下截图')
  const image = new File(['a'], 'a.png', { type: 'image/png' })
  Object.defineProperty(image, 'arrayBuffer', { value: async () => new ArrayBuffer(1) })
  Object.defineProperty(picker, 'files', { value: [image] })
  await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(stageTempFile).toHaveBeenCalledTimes(1)
  expect(send.disabled).toBe(true)
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(onSend).not.toHaveBeenCalled()
  await act(async () => staged({ tempFilePath: 'queued.png' }))
  expect(send.disabled).toBe(false)
  await act(async () => send.click())
  expect(onSend).toHaveBeenCalledWith([
    { kind: 'text', text: '看一下截图' }, expect.objectContaining({ kind: 'image', tempFilePath: 'queued.png' })
  ])
  releaseLocalMediaPreview('queued.png')
})

it.each(['change', 'drop', 'paste'])('stages all selected images in order on %s and reports oversized batches', async kind => {
  const stageTempFile = vi.fn(async (part: { fileName: string }) => ({ tempFilePath: part.fileName }))
  vi.stubGlobal('pa', { agent: { stageTempFile } })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:batch' }
    static revokeObjectURL() {}
  })
  const onSend = vi.fn().mockResolvedValue(true)
  render(createElement(InputBar, {
    disabled: false, onSend, channelStates: { text: 'available', vision: 'available', asr: 'disabled' }
  }))
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!
  const input = container.querySelector('textarea')!
  expect(picker.multiple).toBe(true)
  const select = (count: number) => {
    const files = Array.from({ length: count }, (_, i) => {
      const file = new File(['a'], 'shot' + i + '.png', { type: 'image/png' })
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(1) })
      return file
    })
    const event = new Event(kind, { bubbles: true, cancelable: true })
    if (kind === 'change') {
      Object.defineProperty(picker, 'files', { value: files, configurable: true })
      picker.dispatchEvent(event)
    } else {
      Object.defineProperty(event, kind === 'drop' ? 'dataTransfer' : 'clipboardData', { value: { files } })
      input.dispatchEvent(event)
    }
  }
  change(input, '提取图片里的文字')
  await act(async () => select(6))
  expect(stageTempFile).not.toHaveBeenCalled()
  expect(container.querySelector('[role=alert]')?.textContent).toContain('最多包含 6 项')
  await act(async () => select(2))
  expect(container.querySelectorAll('.attachment-chip')).toHaveLength(2)
  expect(container.querySelector('[role=alert]')).toBeNull()
  await act(async () => container.querySelector<HTMLButtonElement>('.send-button')!.click())
  expect(onSend).toHaveBeenCalledWith([
    { kind: 'text', text: '提取图片里的文字' },
    expect.objectContaining({ kind: 'image', tempFilePath: 'shot0.png' }),
    expect.objectContaining({ kind: 'image', tempFilePath: 'shot1.png' })
  ])
  for (const name of ['shot0.png', 'shot1.png']) releaseLocalMediaPreview(name)
})

it('keeps PNG screenshots and tall captures lossless at the OCR input resolution', async () => {
  const bytes = new ArrayBuffer(230_000)
  const file = new File([bytes], 'table.png', { type: 'image/png' })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes })
  for (const [width, height] of [[1920, 1080], [980, 5400]]) {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width, height, close }))
    const result = await compressImageFile(file)
    expect(result.bytes).toBe(bytes)
    expect(result.mimeType).toBe('image/png')
    expect(close).toHaveBeenCalledOnce()
  }
})

it('preserves new text typed while a previous submission is completing', async () => {
  let finish!: (ok: boolean) => void
  const onSend = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve }))
  render(createElement(InputBar, { disabled: false, onSend }))
  const input = container.querySelector('textarea')!
  change(input, '第一条')
  act(() => container.querySelector<HTMLButtonElement>('.send-button')!.click())
  change(input, '第二条')
  await act(async () => finish(true))
  expect(input.value).toBe('第二条')
  expect(onSend).toHaveBeenCalledTimes(1)
})

it('keeps the home draft and ignores repeated submits when a conversation is switching', async () => {
  const sendParts = vi.fn().mockResolvedValue(false)
  useAgentStore.setState({ init: vi.fn(), sendParts })
  render(createElement(QuickCapture, { onMore: vi.fn() }))
  const input = container.querySelector<HTMLInputElement>('[aria-label="快速记录一件事"]')!
  const form = container.querySelector('form')!
  change(input, '记得带文件')
  await act(async () => {
    for (let i = 0; i < 2; i++) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  expect(sendParts).toHaveBeenCalledTimes(1)
  expect(input.value).toBe('记得带文件')
  expect(container.querySelector('[role=status]')?.textContent).toContain('请稍后重试')
})

it('toggles the pixel quick actions with the plus button and revokes discarded chips', () => {
  let index = 0
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:chip-' + ++index }
    static revokeObjectURL = revoke
  })
  usePreferencesStore.setState({ uiStyle: 'pixel16' })
  render(createElement(QuickCapture, { onMore: vi.fn() }))
  const plus = container.querySelector<HTMLButtonElement>('#plus-btn')!
  act(() => plus.click())
  expect(container.querySelector('#quick-actions-popover')).not.toBeNull()
  act(() => {
    plus.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    plus.click()
  })
  expect(container.querySelector('#quick-actions-popover')).toBeNull()

  const picker = container.querySelector<HTMLInputElement>('input[accept*="image/"]')!
  const pick = (): void => {
    Object.defineProperty(picker, 'files', { value: [new File(['a'], 'a.png', { type: 'image/png' })], configurable: true })
    act(() => picker.dispatchEvent(new Event('change', { bubbles: true })))
  }
  pick()
  pick()
  expect(revoke).toHaveBeenCalledWith('blob:chip-1')
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="移除附件"]')!.click())
  expect(revoke).toHaveBeenCalledWith('blob:chip-2')
  pick()
  act(() => root.render(null))
  expect(revoke).toHaveBeenCalledWith('blob:chip-3')
  registerLocalMediaPreview('tmp/path', 'blob:old')
  registerLocalMediaPreview('tmp/path', 'blob:new')
  expect(revoke).toHaveBeenCalledWith('blob:old')
  releaseLocalMediaPreview('tmp/path')
  expect(revoke).toHaveBeenCalledWith('blob:new')
  expect(getLocalMediaPreview('tmp/path')).toBeUndefined()
})

it('expands the full day in the week overview without starting a new event', () => {
  const onCreate = vi.fn()
  const onSelect = vi.fn()
  const date = new Date(2026, 11, 11).getTime()
  const items = Array.from({ length: 4 }, (_, i) => ({
    eventId: String(i), title: '日程' + i, startAt: date, endAt: date + 3_600_000,
    timeLabel: 'timed' as const, hasConflict: false, continuation: 'none' as const
  }))
  render(createElement(WeekOverview, { days: [{ date, isToday: true, items }], onSelect, onCreate }))
  expect(container.querySelectorAll('.overview-event')).toHaveLength(3)
  act(() => button('还有 1 项').click())
  expect(container.querySelectorAll('.overview-event')).toHaveLength(4)
  expect(onCreate).not.toHaveBeenCalled()
})

it('does not quote a previous range after the selection collapses', () => {
  const message: ConversationMessageDto = {
    messageId: 'quote-id', role: 'user', content: '这是一条消息', modality: 'text', status: 'parsed', createdAt: 1
  }
  const onQuote = vi.fn()
  render(createElement(MessageList, { messages: [message], pending: [], busy: false, onRetry: vi.fn(), onQuote }))
  const selection = window.getSelection()!
  const range = document.createRange()
  range.selectNodeContents(container.querySelector('[data-message-id]')!)
  selection.addRange(range)
  document.dispatchEvent(new Event('selectionchange'))
  selection.collapseToStart()
  document.dispatchEvent(new Event('selectionchange'))
  act(() => button('引用').click())
  expect(onQuote).toHaveBeenCalledWith(message, undefined)
})

it('releases a late microphone stream when a pending request is cancelled or unmounted', async () => {
  let allow!: (stream: MediaStream) => void
  const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => { allow = resolve }))
  const recorder = vi.fn()
  vi.stubGlobal('MediaRecorder', recorder)
  const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] } as unknown as MediaStream
  function Harness({ blocked }: { blocked: boolean }) {
    const { start } = useMicrophoneRecording({ blocked, onRecorded: vi.fn(), onError: vi.fn() })
    return createElement('button', { onClick: () => void start() }, '录音')
  }
  try {
    render(createElement(Harness, { blocked: false }))
    act(() => { button('录音').click(); button('录音').click() })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    render(createElement(Harness, { blocked: true }))
    await act(async () => { allow(stream) })
    expect(track.stop).toHaveBeenCalledTimes(1)
    render(createElement(Harness, { blocked: false }))
    act(() => button('录音').click())
    act(() => root.render(null))
    await act(async () => { allow(stream) })
    expect(track.stop).toHaveBeenCalledTimes(2)
    expect(recorder).not.toHaveBeenCalled()
  } finally {
    if (original) Object.defineProperty(navigator, 'mediaDevices', original)
    else Reflect.deleteProperty(navigator, 'mediaDevices')
  }
})

