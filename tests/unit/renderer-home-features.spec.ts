// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import FocusCloud from '@renderer/components/home/FocusCloud'
import AssignmentTodos from '@renderer/components/home/AssignmentTodos'
import FreeTimeSuggestions from '@renderer/components/home/FreeTimeSuggestions'
import { ErrandPlans } from '@renderer/context/ErrandSuggestion'
import { planErrands } from '@shared/context/errand-slots'
import { MINUTE_MS } from '@shared/time-kit'
import HomeLayoutEditor from '@renderer/components/home/HomeLayoutEditor'
import ReviewBook from '@renderer/components/home/ReviewBook'
import { useReviewBookStore } from '@renderer/components/home/review-book-storage'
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
  useReviewBookStore.setState(useReviewBookStore.getInitialState(), true)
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

it('displays saved and new review headings inline without changing the original text', () => {
  const date = '2026-12-13'
  const review = '当天回顾\r\n周日排得很满。\n\n「可以改进」\n留点空档。\n接下来三天：先准备答辩。\n整周复盘: 周末更忙。'
  useReviewBookStore.setState({ pages: { [date]: { review } } })
  act(() => root.render(createElement(ReviewBook, { now: Date.parse(date + 'T12:00:00'), thoughts: [] })))
  const paragraphs = host.querySelectorAll('.review-book-result p')
  expect([...paragraphs].map(row => row.textContent)).toEqual([
    '当天回顾：周日排得很满。', '可以改进：留点空档。', '接下来三天：先准备答辩。', '整周复盘：周末更忙。'
  ])
  expect(useReviewBookStore.getState().pages[date]?.review).toBe(review)
})

it('prioritizes a local errand over duplicate and overlapping board suggestions, and waits for a click', async () => {
  const now = new Date(2026, 11, 14, 9).getTime()
  const task = { id: 'parcel', title: '取快递', location: '驿站', due: '', minutes: 5, done: false }
  const plans = planErrands([], [task], now)
  const item = (title: string, offset: number) => ({
    id: title, title, reason: '示例', startAt: now + offset * MINUTE_MS, endAt: now + (offset + 10) * MINUTE_MS
  })
  const recommendations = vi.fn(async () => ({
    source: 'deepseek', items: [item('取快递', 40), item('重叠建议', 12), item('整理书桌', 15)]
  }))
  const bookErrand = vi.fn()
  vi.stubGlobal('pa', { schedule: { recommendations, bookErrand } })
  await act(async () => root.render(createElement(ErrandPlans.Provider, { value: plans },
    createElement(FreeTimeSuggestions, { now, openDetail: vi.fn() }))))
  expect(recommendations).toHaveBeenCalledWith()
  expect([...host.querySelectorAll('.recommendation-copy strong')].map(el => el.textContent)).toEqual(['取快递', '整理书桌'])
  expect(bookErrand).not.toHaveBeenCalled()
  await act(async () => button('加入日程').click())
  expect(bookErrand).toHaveBeenCalledWith(expect.objectContaining({ id: task.id, startAt: now + 10 * MINUTE_MS }))
})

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

it('keeps a self-check separate from evidence, notes and the parent assignment', async () => {
  const source = '提交报告 PDF、源代码、运行截图。报告中附上日志。'
  const due = '2026-12-20T18:00'
  vi.stubGlobal('pa', { agent: {
    deliveries: async () => ({
      materials: ['报告 PDF', '源代码', '运行截图', '猜测', '源代码'].map(quote => ({ quote })),
      notes: [{ text: '报告须附日志', quote: '报告中附上日志' }]
    }),
    pickResource: async () => 'D:/report.pdf'
  } })
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([{ id: 'a', title: '实验', due, done: false,
    delivery: { source, materials: [], receipt: false } }]))
  act(() => root.render(createElement(AssignmentTodos, { now: Date.parse(due) - 10000 })))
  act(() => button('交付检查').click())
  await act(async () => button('AI 拆分清单').click())
  expect(host.querySelectorAll('.delivery-row')).toHaveLength(3)
  expect(host.textContent).not.toContain('转为待办')
  expect(host.querySelector('.delivery-notes input')).toBeNull()
  act(() => button('报告须附日志').click())
  const area = host.querySelector('textarea')!
  expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('报告中附上日志')
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="定位原文：运行截图"]')!.click())
  expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('运行截图')
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="更多操作：报告 PDF"]')!.click())
  await act(async () => button('关联文件').click())
  expect(host.querySelector('progress')?.value).toBe(0)
  act(() => host.querySelector<HTMLInputElement>('.delivery-row input')!.click())
  expect(host.querySelector('progress')?.value).toBe(1)
  expect(host.textContent).toContain('已核对 1/3 · 待核对 源代码、运行截图 · 提交回执待确认')
  const rows = JSON.parse(localStorage.getItem('pa-home-assignments-v1')!)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ done: false, delivery: { receipt: false } })
  expect(rows[0].delivery.materials[0]).toEqual({ quote: '报告 PDF', path: 'D:/report.pdf', confirmed: true })
  act(() => host.querySelector<HTMLInputElement>('.delivery-row input')!.click())
  expect(host.querySelector('progress')?.value).toBe(0)
  expect(host.querySelector('.delivery-path')?.textContent).toContain('report.pdf')
})

it('filters old TOC and setup reminders, then audits the requirements without rebuilding or unchecking the tasks', async () => {
  const source = '1.1.4 提交的实验报告 11\r\n温湿度实验\r\n1. 监控平台温湿度记录结果：截图\r\n为保证设备可被发现并建立通信，PC与传感器必须配置在同一网段。\r\n文件按学号命名。'
  const key = 'pa-home-assignments-v1'
  const delivery = { source, materials: [{ quote: '温湿度实验', confirmed: true, path: 'D:/private.txt' }], receipt: true }
  localStorage.setItem(key, JSON.stringify([{ id: 'a', title: '实验', due: '2030-12-20T18:00', done: false, delivery }]))
  const notes = [{ text: '报告文件是否按学号命名？', quote: '文件按学号命名' }]
  const deliveries = vi.fn().mockResolvedValue({ materials: [{ quote: '文件按学号命名' }], notes })
  vi.stubGlobal('pa', { agent: { deliveries } })
  act(() => root.render(createElement(AssignmentTodos, { now: Date.now() })))
  act(() => button('交付检查').click())
  const section = host.querySelector('.delivery-notes')!
  expect(section.textContent).toContain('本地摘选')
  expect(section.textContent).not.toMatch(/实验报告 11|同一网段/)
  act(() => button('是否附上了监控平台温湿度记录结果的截图？').click())
  const area = host.querySelector('textarea')!
  expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('1. 监控平台温湿度记录结果：截图')
  expect(deliveries).not.toHaveBeenCalled()
  await act(async () => button('AI 查漏').click())
  expect(deliveries).toHaveBeenCalledWith({ source, draft: '' })
  expect(section.textContent).toContain('报告文件是否按学号命名？')
  expect(section.textContent).not.toContain('本地摘选')
  expect(JSON.parse(localStorage.getItem(key)!)[0].delivery).toEqual({ ...delivery, notes })
  act(() => button('撤销').click())
  expect(JSON.parse(localStorage.getItem(key)!)[0].delivery).toEqual(delivery)
})

it('reviews draft text only by request and does not persist it or stale findings', async () => {
  const source = '测量实验。写明平均值。分析误差。附截图。'
  const draft = '样本平均值为23度'
  const key = 'pa-home-assignments-v1'
  const delivery = { source, materials: [{ quote: '测量实验' }], receipt: false, notes: [{ quote: '附截图' }] }
  const stored = JSON.stringify([{ id: 'lab', title: '实验', due: '2030-12-20T18:00', done: false, delivery }])
  localStorage.setItem(key, stored)
  const deliveries = vi.fn().mockResolvedValueOnce({ materials: [], notes: [
    { quote: '分析误差', status: 'missing' }, { quote: '附截图', status: 'manual' },
    { quote: '写明平均值', status: 'found', evidence: draft }
  ] }).mockRejectedValueOnce(new Error('模型不可用'))
  vi.stubGlobal('pa', { agent: { deliveries } })
  act(() => root.render(createElement(AssignmentTodos, { now: Date.now() })))
  act(() => button('交付检查').click())
  act(() => button('对照提交稿').click())
  const area = host.querySelector<HTMLTextAreaElement>('[aria-label="提交稿正文"]')!
  const edit = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(button('AI 查漏').disabled).toBe(true)
  edit(draft)
  expect(deliveries).not.toHaveBeenCalled()
  await act(async () => button('AI 查漏').click())
  expect(deliveries).toHaveBeenCalledWith({ source, draft })
  expect(host.querySelector('.delivery-notes [role=status]')?.textContent).toContain('正文未找到 1 项 · 需人工核对 1 项')
  expect(host.querySelector('blockquote')?.textContent).toBe(draft)
  edit('更新后的提交稿')
  expect(host.querySelector('blockquote')).toBeNull()
  await act(async () => button('AI 查漏').click())
  expect(host.querySelector('[role=alert]')?.textContent).toContain('模型不可用')
  expect(localStorage.getItem(key)).toBe(stored)
  act(() => host.querySelector('dialog')!.dispatchEvent(new Event('close')))
  expect(host.querySelector('[aria-label="提交稿正文"]')).toBeNull()
})

it('offers selectable local excerpts on failed extraction without overwriting linked items or the receipt', async () => {
  const source = '示例截图仅供参考。无需提交演示视频。请提交：报告 PDF、源代码和运行截图。请另行上传源代码。'
  const delivery = { source, materials: [{ quote: '报告 PDF', path: 'D:/report.pdf' }], receipt: true }
  const deliveries = vi.fn()
    .mockRejectedValueOnce(new Error("Error invoking remote method 'home:deliveries': Error: DeepSeek 未返回可用清单。"))
    .mockResolvedValueOnce(['源代码', '运行截图'])
  vi.stubGlobal('pa', { agent: { deliveries } })
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
    { id: 'lab', title: '实验', due: '2030-12-20T18:00', done: false, delivery }
  ]))
  act(() => root.render(createElement(AssignmentTodos, { now: Date.now() })))
  act(() => button('交付检查').click())
  await act(async () => button('重新拆解').click())
  expect(host.querySelector('[role=alert]')?.textContent).toBe('DeepSeek 未返回可用清单。')
  expect(deliveries).toHaveBeenCalledTimes(1)
  expect([...host.querySelectorAll('.delivery-suggestions button')].map(b => b.textContent)).toEqual(['＋ 源代码', '＋ 运行截图'])
  const readDelivery = () => JSON.parse(localStorage.getItem('pa-home-assignments-v1')!)[0].delivery
  expect(readDelivery()).toEqual(delivery)
  act(() => button('＋ 源代码').click())
  expect(readDelivery()).toEqual({ ...delivery, materials: [...delivery.materials, { quote: '源代码', manual: true }] })
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="定位原文：源代码"]')!.click())
  const area = host.querySelector('textarea')!
  expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('源代码')
  await act(async () => button('重新拆解').click())
  expect(host.querySelector('.delivery-suggestions')).toBeNull()
  expect(host.querySelectorAll('.delivery-row')).toHaveLength(3)
})

it('clears local delivery suggestions when the original requirements change', async () => {
  vi.stubGlobal('pa', { agent: { deliveries: async () => [] } })
  localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
    { id: 'lab', title: '实验', due: '2030-12-20T18:00', done: false,
      delivery: { source: '提交材料：\r\n1. 报告 PDF\r\n（2）源代码\r\n阅读资料：\r\n1. 示例截图', materials: [], receipt: false } }
  ]))
  act(() => root.render(createElement(AssignmentTodos, { now: Date.now() })))
  act(() => button('交付检查').click())
  await act(async () => button('AI 拆分清单').click())
  expect([...host.querySelectorAll('.delivery-suggestions button')].map(b => b.textContent)).toEqual(['＋ 报告 PDF', '＋ 源代码'])
  const area = host.querySelector('textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, '新文档')
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(host.querySelector('.delivery-suggestions')).toBeNull()
  await act(async () => button('AI 拆分清单').click())
  expect(host.querySelector('.delivery-suggestions')).toBeNull()
  expect(host.querySelectorAll('.delivery-row')).toHaveLength(0)
})

it('refreshes an old checklist without losing user choices and can undo the refresh', async () => {
  const source = '温湿度实验。摄像机实验。设计系统。报告附截图。按学号命名。'
  const materials = [
    { quote: '温湿度实验', confirmed: true }, { quote: '摄像机实验', path: 'D:/demo.pdf' },
    { quote: '报告附截图', manual: true }, { quote: '按学号命名' }
  ]
  const delivery = { source, materials, receipt: true }
  const key = 'pa-home-assignments-v1'
  localStorage.setItem(key, JSON.stringify([{ id: 'lab', title: '实验', due: '2030-12-20T18:00', done: false, delivery }]))
  const deliveries = vi.fn().mockResolvedValue({
    materials: [{ text: '完成温湿度实验', quote: '温湿度实验' }, { quote: '设计系统' }],
    notes: [{ quote: '按学号命名' }]
  })
  vi.stubGlobal('pa', { agent: { deliveries } })
  act(() => root.render(createElement(AssignmentTodos, { now: Date.now() })))
  act(() => button('交付检查').click())
  expect(deliveries).not.toHaveBeenCalled()
  await act(async () => button('重新拆解').click())
  const read = () => JSON.parse(localStorage.getItem(key)!)[0].delivery
  expect(read()).toEqual({ source, materials: [
    { ...materials[0], text: '完成温湿度实验' }, { quote: '设计系统' }, materials[1], materials[2]
  ], notes: [{ quote: '按学号命名' }], receipt: true })
  act(() => button('撤销').click())
  expect(read()).toEqual(delivery)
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
