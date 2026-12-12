// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FocusReply } from '@shared/focus'
import Sidebar from '@renderer/components/Sidebar'
import FocusPage from '@renderer/pages/FocusPage'
import { usePreferencesStore } from '@renderer/stores/preferences-store'

let root: Root
let host: HTMLDivElement
const ask = vi.fn<typeof window.pa.focus.ask>()
const cancel = vi.fn<typeof window.pa.focus.cancel>()
const openExternal = vi.fn<typeof window.pa.desktop.openExternal>()
const onExit = vi.fn()

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('pa', { focus: { ask, cancel }, desktop: { openExternal } })
  cancel.mockResolvedValue(undefined)
  openExternal.mockResolvedValue({ opened: true })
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
})

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find(item =>
    item.getAttribute('aria-label') === label || item.textContent?.trim() === label
  )
  if (!found) throw new Error('Missing button: ' + label)
  return found
}

function change(value: string): void {
  const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(label: string): Promise<void> {
  await act(async () => button(label).click())
}

async function start(task: string): Promise<void> {
  act(() => root.render(createElement(FocusPage, { onExit })))
  change(task)
  await click('开始专注')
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

it('requires a task, keeps questions in context, opens research sources and summarizes the session', async () => {
  const task = '复习天文学'
  const question = '什么是日食？'
  const answer = '月球遮挡了太阳。'
  const source = { title: '日食资料', url: 'https://example.org/eclipse' }
  ask.mockResolvedValueOnce({ content: answer })
    .mockResolvedValueOnce({ content: '日食可分为三类。', sources: [source] })
    .mockResolvedValueOnce({ content: '小结：日食的形成与分类。' })

  await start('   ')
  expect(button('开始专注').disabled).toBe(true)
  change(' ' + task + ' ')
  await click('开始专注')
  expect(host.textContent).toContain(task)
  expect(button('发送').disabled).toBe(true)
  expect(ask).not.toHaveBeenCalled()
  change(question)
  await click('发送')
  expect(ask).toHaveBeenCalledWith({ task, text: question, mode: 'ask', history: [] })
  expect(host.textContent).toContain(answer)

  await click('查资料')
  await click('发送')
  expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({
    task, mode: 'research',
    history: [{ role: 'user', content: question }, { role: 'assistant', content: answer }]
  }))
  const citation = host.querySelector<HTMLButtonElement>(`button[title="${source.url}"]`)!
  expect(citation.textContent).toContain(source.title)
  await act(async () => citation.click())
  expect(openExternal).toHaveBeenCalledWith(source.url)

  await click('总结')
  await click('发送')
  expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({
    task, mode: 'summarize', text: '',
    history: expect.arrayContaining([{ role: 'assistant', content: '日食可分为三类。' }])
  }))
  expect(host.textContent).toContain('小结：日食的形成与分类。')
})

it('keeps oversized pasted material intact rather than sending only part of it', async () => {
  await start('阅读')
  await click('总结')
  const material = '文'.repeat(12001)
  change(material)
  expect(host.querySelector('textarea')?.value).toBe(material)
  expect(button('发送').disabled).toBe(true)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('分段')
  expect(ask).not.toHaveBeenCalled()
})

it('retries a pasted summary without adding a failed exchange to the history', async () => {
  ask.mockRejectedValueOnce(new Error('连接失败')).mockResolvedValueOnce({ content: '初稿截止日为明天。' })
  await start('整理纪要')
  await click('总结')
  change('会上讨论了进度。明天交初稿。')
  await click('发送')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('连接失败')
  expect(host.querySelector('textarea')?.value).toBe('会上讨论了进度。明天交初稿。')
  await click('重试')
  const request = { task: '整理纪要', text: '会上讨论了进度。明天交初稿。', mode: 'summarize', history: [] }
  expect(ask.mock.calls).toEqual([[request], [request]])
  expect(host.textContent).toContain('初稿截止日为明天。')
})

it('honors the send shortcut, ignores IME confirmations and cancels on unmount', async () => {
  usePreferencesStore.setState({ sendKeyMode: 'shift_enter' })
  ask.mockReturnValueOnce(new Promise(() => {}))
  await start('读书')
  change('如何整理笔记？')
  const input = host.querySelector('textarea')!
  const enter = (options: KeyboardEventInit): void => {
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...options })))
  }
  enter({ shiftKey: true, isComposing: true })
  enter({ shiftKey: false })
  expect(ask).not.toHaveBeenCalled()
  enter({ shiftKey: true })
  expect(ask).toHaveBeenCalledOnce()
  act(() => root.render(null))
  expect(cancel).toHaveBeenCalledOnce()
})

it('ignores late results after stopping and keeps new sessions separate after confirmed exit', async () => {
  let finish!: (reply: FocusReply) => void
  ask.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ content: '本次回复' }).mockResolvedValueOnce({ content: '新任务回复' })
  await start('任务一')
  change('第一次提问')
  await click('发送')
  await click('停止生成')
  expect(cancel).toHaveBeenCalledOnce()
  change('第二次提问')
  await click('发送')
  await act(async () => finish({ content: '过期回复' }))
  expect(host.textContent).not.toContain('过期回复')
  const dialog = host.querySelector('dialog')!
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => { dialog.open = false }
  await click('结束专注')
  expect(dialog.open).toBe(true)
  await click('继续专注')
  expect(dialog.open).toBe(false)
  expect(onExit).not.toHaveBeenCalled()
  expect(host.textContent).toContain('本次回复')
  await click('结束专注')
  await click('结束并退出')
  expect(onExit).toHaveBeenCalledOnce()

  act(() => root.render(null))
  await start('任务二')
  change('新问题')
  await click('发送')
  expect(ask).toHaveBeenLastCalledWith({ task: '任务二', mode: 'ask', text: '新问题', history: [] })
  expect(host.textContent).not.toContain('本次回复')
})
