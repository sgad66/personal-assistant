import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LlmProvider } from '@main/providers/llm-provider'
import { silentLogger } from '@main/observability/logger'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { FOCUS_WINDOW_MS } from '@shared/focus-words'
import { ok } from '@shared/result'
import type { AppContext } from '@main/app-context'
import { registerIpcHandlers } from '@main/ipc/handlers'
import { createHarness, at } from '../helpers/harness'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => ipc.handlers.set(channel, handler) },
  Notification: class {}, shell: {}
}))

const now = at(2026, 12, 12, 15)
const graph = { nodes: [{ id: 1, title: '论文', detail: '整理实验' }], links: [] }
let generate: ReturnType<typeof vi.fn>
let invoke: (request: unknown) => Promise<unknown>
afterEach(() => vi.restoreAllMocks())
let records: ReturnType<typeof createHarness>['store']
beforeEach(() => {
  ipc.handlers.clear()
  const harness = createHarness(now)
  records = harness.store
  generate = vi.fn().mockResolvedValue(ok(graph))
  const access = { ...harness.access, text: { ...harness.access.text, kind: 'ready', provider: { generateFocusGraph: generate } } }
  registerIpcHandlers({ clock: () => now, store: harness.store, aiRegistry: { current: () => access } } as unknown as AppContext)
  invoke = async (request) => ipc.handlers.get(IPC_CHANNELS.generateFocusGraph)!({}, request)
})

it('uses DeepSeek structured deliveries and keeps only distinct source quotes', async () => {
  const provider = new LlmProvider({
    baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: 'test-only', asrModel: '', visionModel: ''
  }, silentLogger)
  const text = { kind: 'ready', presetId: 'deepseek', provider }
  registerIpcHandlers({ aiRegistry: { current: () => ({ text }) } } as unknown as AppContext)
  const reply = (content: string) => Response.json({ choices: [{ message: { content } }] })
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(reply(JSON.stringify({
      materials: [{ text: '提交报告 PDF', quote: '报告 PDF' }, '源代码', '源代码', '虚构附件'],
      notes: [{ text: '按学号命名文件', quote: '文件名为学号' }, '文件名为学号', '虚构日期', '源代码']
    })))
    .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: '分析中' } }] }))
    .mockResolvedValueOnce(reply('格式不符'))
  const source = '实验步骤与注意事项。'.repeat(800) + '请提交报告 PDF 和源代码。文件名为学号。'
  const extract = () => ipc.handlers.get(IPC_CHANNELS.deliveries)!({}, source)
  await expect(extract()).resolves.toEqual({
    materials: [{ text: '提交报告 PDF', quote: '报告 PDF' }, { quote: '源代码' }],
    notes: [{ text: '按学号命名文件', quote: '文件名为学号' }]
  })
  const body = JSON.parse(String(fetch.mock.calls[0]![1]?.body))
  expect(body.thinking).toEqual({ type: 'disabled' })
  expect(body.response_format).toEqual({ type: 'json_object' })
  expect(body.messages[0].content).toContain('"materials"')
  expect(body.messages[0].content).toContain('"notes"')
  expect(body.messages[1].content).toBe(source)
  await expect(extract()).rejects.toThrow('DeepSeek 未返回可用清单')
  await expect(extract()).rejects.toThrow('DeepSeek 未返回可用清单')
})

it('reviews only the supplied draft and requirements, preserving source evidence and manual checks', async () => {
  const source = '1.1.4 提交的实验报告 11\r\nPC与传感器必须配置在同一网段。报告须解释\r\n误差原因。附平台截图。写明平均值。列出原始数据。'
  const draft = '实验测量的平均值为 25 度。'
  const provider = new LlmProvider({
    baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: 'test-only', asrModel: '', visionModel: ''
  }, silentLogger)
  registerIpcHandlers({ aiRegistry: { current: () => ({ text: { kind: 'ready', provider } }) } } as unknown as AppContext)
  const review = (value: unknown) => ipc.handlers.get(IPC_CHANNELS.deliveries)!({}, value)
  const output = {
    materials: ['写明平均值'],
    notes: [
      '1.1.4 提交的实验报告 11', 'PC与传感器必须配置在同一网段', '不存在的要求',
      { quote: '写明平均值', status: 'found', evidence: '平均值为25度' },
      { quote: '附平台截图', status: 'missing' },
      { quote: '报告须解释误差原因', status: 'missing', text: '是否解释了误差原因？' },
      { quote: '列出原始数据', status: 'found', evidence: '并不存在的原始数据' }
    ]
  }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] }))
  await expect(review({ source, draft: 'x'.repeat(32001) })).rejects.toThrow('过长')
  await expect(review({ source, draft: null })).rejects.toThrow('无效')
  expect(fetch).not.toHaveBeenCalled()
  await expect(review({ source, draft, path: 'private-file' })).resolves.toEqual({
    materials: [], notes: [
      { quote: '报告须解释\r\n误差原因', text: '是否解释了误差原因？', status: 'missing' },
      { quote: '附平台截图', status: 'manual' },
      { quote: '列出原始数据', status: 'manual' },
      { quote: '写明平均值', status: 'found', evidence: '平均值为 25 度' }
    ]
  })
  const { messages } = JSON.parse(String(fetch.mock.calls[0][1]?.body))
  expect(messages[0].content).toContain('提交前查漏')
  expect(JSON.parse(messages[1].content)).toEqual({ source, draft })
  const result = await review({ source, draft: '' }) as { notes: unknown[] }
  expect(result.notes).toHaveLength(4)
  expect(JSON.stringify(result)).not.toMatch(/status|evidence/)
})

it('routes only recent thoughts through the AI provider and returns the graph', async () => {
  await expect(invoke([
    { text: ' 整理实验 ', updatedAt: now },
    { text: '过期想法', updatedAt: now - FOCUS_WINDOW_MS - 1 }
  ])).resolves.toEqual(graph)
  expect(JSON.parse(generate.mock.calls[0]![0])).toEqual({ conversations: [], thoughts: ['整理实验'] })
})

it('returns an empty graph without calling AI when there are no recent records', async () => {
  await expect(invoke([])).resolves.toEqual({ nodes: [], links: [] })
  expect(generate).not.toHaveBeenCalled()
})

it('omits image transcripts and masks historical sensitive content before preparing graph input', async () => {
  records.write(draft => {
    draft.messages.push(
      { messageId: 'image', role: 'user', content: '截图原文', modality: 'image', createdAt: now, status: 'parsed' },
      { messageId: 'sms', role: 'user', content: '电话 13812345678', modality: 'text', createdAt: now, status: 'parsed' }
    )
  })
  await invoke([])
  expect(generate.mock.calls[0]![0]).not.toMatch(/截图原文|13812345678/)
})

it('rejects invalid or oversized IPC input before calling AI', async () => {
  await expect(invoke([{ text: '', updatedAt: now }])).rejects.toThrow('随想数据无效')
  await expect(invoke(Array.from({ length: 25 }, () => ({ text: '想法', updatedAt: now })))).rejects.toThrow('随想数据无效')
  expect(generate).not.toHaveBeenCalled()
})
