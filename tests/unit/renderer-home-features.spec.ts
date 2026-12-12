// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import FocusCloud from '@renderer/components/home/FocusCloud'
import AssignmentTodos from '@renderer/components/home/AssignmentTodos'
import HomeLayoutEditor from '@renderer/components/home/HomeLayoutEditor'
import { HOME_LAYOUT_KEY, readHomeLayout } from '@renderer/components/home/home-layout'
import { cleanThoughtHtml, readThoughts, THOUGHTS_STORAGE_KEY } from '@renderer/components/home/thoughts'
import { FOCUS_GRAPH_KEY } from '@renderer/components/home/focus-graph-storage'
import { focusGraphSchema } from '@shared/focus-graph'
import { usePreferencesStore } from '@renderer/stores/preferences-store'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
  usePreferencesStore.setState(usePreferencesStore.getInitialState(), true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)
  if (!found) throw new Error('Missing button: ' + text)
  return found
}
function change(input: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function submit(selector = 'form'): Promise<void> {
  await act(async () => { host.querySelector(selector)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

it('saves keyboard-reordered home panels and compact clock preferences', async () => {
  const onSave = vi.fn()
  act(() => root.render(createElement(HomeLayoutEditor, { layout: readHomeLayout(), onSave, pixel: false })))
  act(() => button('编辑').click())
  const week = host.querySelector('[aria-label="周日程"]')!
  act(() => week.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
  act(() => host.querySelectorAll<HTMLInputElement>('input[name=compactClock]')[1]!.click())
  await submit()
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ compactClock: true, order: ['week', 'focus', 'assignments', 'thoughts'] }))
  expect(JSON.parse(localStorage.getItem(HOME_LAYOUT_KEY)!)).toEqual(onSave.mock.calls[0]![0])
})

it('preserves safe thought formatting and removes active content when loading saved notes', () => {
  const html = '<b onclick="alert(1)">重点</b><script>alert(1)</script><img src=x onerror="alert(1)"><ul><li>下一步</li></ul>'
  expect(cleanThoughtHtml(html)).toBe('<b>重点</b><ul><li>下一步</li></ul>')
  localStorage.setItem(THOUGHTS_STORAGE_KEY, JSON.stringify([
    { id: 'valid', text: '重点', html, updatedAt: Date.now() },
    { id: 'invalid', text: ' ', updatedAt: Date.now() }
  ]))
  expect(readThoughts()).toEqual([expect.objectContaining({ id: 'valid', html: '<b>重点</b><ul><li>下一步</li></ul>' })])
})

it('edits an existing assignment without duplicating it and persists completion', async () => {
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([{ id: 'a', title: '作业', due: '2026-12-20T18:00', done: false }]))
  act(() => root.render(createElement(AssignmentTodos, { now: new Date(2026, 11, 12).getTime() })))
  act(() => button('编辑').click())
  change(host.querySelector('input[maxlength="120"]')!, '修改后的作业')
  await submit()
  act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  expect(JSON.parse(localStorage.getItem('pa-home-assignments-v1')!)).toEqual([
    expect.objectContaining({ id: 'a', title: '修改后的作业', done: true })
  ])
})

it.each(['classic', 'pixel16'] as const)('generates and edits AI focus nodes in %s mode, preserving the graph on failure', async (uiStyle) => {
  usePreferencesStore.setState({ uiStyle })
  const graph = { nodes: [{ id: 1, title: '毕业设计', detail: '整理实验结果' }], links: [] }
  const generateFocusGraph = vi.fn().mockResolvedValueOnce(graph).mockRejectedValueOnce(new Error('AI 暂不可用'))
  vi.stubGlobal('pa', { agent: { generateFocusGraph } })
  // The Electron bridge is exposed on window, which is separate from globalThis in jsdom.
  Object.defineProperty(window, 'pa', { configurable: true, value: { agent: { generateFocusGraph } } })
  const now = Date.now()
  act(() => root.render(createElement(FocusCloud, {
    layout: readHomeLayout(), onSaveLayout: vi.fn(), now,
    thoughts: [{ id: 'n', text: '做实验', updatedAt: now }], onThoughtsChange: vi.fn(), onPick: vi.fn()
  })))
  await act(async () => button('生成导图').click())
  expect(generateFocusGraph).toHaveBeenCalledWith([{ text: '做实验', updatedAt: now }])
  expect(JSON.parse(localStorage.getItem(FOCUS_GRAPH_KEY)!)).toEqual(graph)
  act(() => button('毕业设计').click())
  const title = host.querySelector<HTMLInputElement>('input[maxlength="24"]')!
  change(title, '毕业论文')
  await submit('.focus-node-editor form')
  expect(JSON.parse(localStorage.getItem(FOCUS_GRAPH_KEY)!).nodes[0].title).toBe('毕业论文')
  await act(async () => button('更新').click())
  expect(host.querySelector('[role=alert]')?.textContent).toContain('AI 暂不可用')
  expect(button('毕业论文')).toBeTruthy()
})

it('rejects duplicate node IDs and dangling focus-map links from AI output', () => {
  const node = { id: 1, title: '论文', detail: '修改' }
  expect(focusGraphSchema.safeParse({ nodes: [node, node], links: [] }).success).toBe(false)
  expect(focusGraphSchema.safeParse({ nodes: [node], links: [[1, 2]] }).success).toBe(false)
})
