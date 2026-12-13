// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GatherSession } from '@shared/gather'
import { GatherPanel } from '@renderer/context/GatherPanel'

const gather = vi.fn<typeof window.pa.gather>()
let node: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('pa', { gather })
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})

afterEach(() => {
  act(() => root.unmount())
  node.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetAllMocks()
})

async function click(label: string) {
  const button = Array.from(node.querySelectorAll('button')).find(b => b.textContent === label)
  if (!button) throw new Error('找不到 ' + label)
  await act(async () => { button.click() })
}

it('starts only after user action, then requires fresh review before confirming or closing', async () => {
  const empty = { addresses: ['127.0.0.1'] }
  gather.mockResolvedValue(empty)
  await act(async () => { root.render(createElement(GatherPanel)) })
  expect(gather.mock.calls).toEqual([[{ type: 'view' }]])
  await click('填入聚餐示例')
  expect(gather).toHaveBeenCalledTimes(1)
  const plan = { slot: 0, venue: 0, likedBy: ['小六'], travel: [{ alias: '小六', minutes: 10 }] }
  const active: GatherSession = {
    sessionId: 'session', revision: 1, expiresAt: Date.now() + 500000,
    url: 'http://127.0.0.1:3134/share/', qr: '', responses: ['小六'],
    reason: '均有空', plans: [plan],
    draft: { title: '聚餐', slots: [Date.now() + 900000], duration: 90, venues: [{ name: '食堂', cost: 50, description: '' }] }
  }
  gather.mockResolvedValue({ addresses: [], session: active })
  await click('生成邀请链接')
  expect(gather).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'start', address: '127.0.0.1' }))
  expect(node.textContent).toContain('小六 10 分钟')
  await click('选择此方案')
  expect(gather).toHaveBeenCalledTimes(2)
  expect(node.textContent).toContain('确认定稿')
  const changed = { ...active, revision: 2 }
  gather.mockResolvedValue({ addresses: [], session: changed })
  await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
  expect(node.textContent).toContain('重新选择')
  await click('选择此方案')
  gather.mockResolvedValue({ addresses: [], session: { ...changed, confirmed: plan } })
  await click('确认定稿并添加日程')
  expect(gather).toHaveBeenLastCalledWith({ type: 'confirm', sessionId: 'session', revision: 2, slot: 0, venue: 0 })
  expect(node.textContent).toContain('已定稿并添加')
  await click('关闭邀请')
  expect(node.textContent).toContain('已添加的日程会保留')
  gather.mockResolvedValue(empty)
  await click('确认关闭')
  expect(gather).toHaveBeenLastCalledWith({ type: 'stop', sessionId: 'session' })
  expect(node.textContent).toContain('生成邀请链接')
})
