import { beforeEach, expect, it, vi } from 'vitest'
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
beforeEach(() => {
  ipc.handlers.clear()
  const harness = createHarness(now)
  generate = vi.fn().mockResolvedValue(ok(graph))
  const access = { ...harness.access, text: { ...harness.access.text, kind: 'ready', provider: { generateFocusGraph: generate } } }
  registerIpcHandlers({ clock: () => now, store: harness.store, aiRegistry: { current: () => access } } as unknown as AppContext)
  invoke = async (request) => ipc.handlers.get(IPC_CHANNELS.generateFocusGraph)!({}, request)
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

it('rejects invalid or oversized IPC input before calling AI', async () => {
  await expect(invoke([{ text: '', updatedAt: now }])).rejects.toThrow('随想数据无效')
  await expect(invoke(Array.from({ length: 25 }, () => ({ text: '想法', updatedAt: now })))).rejects.toThrow('随想数据无效')
  expect(generate).not.toHaveBeenCalled()
})
