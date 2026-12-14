// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ShieldPanel } from '@renderer/context/ShieldPanel'
import { connectShield, useShieldStore } from '@renderer/stores/shield-store'
import { useNavigationStore } from '@renderer/stores/navigation-store'
import type { ShieldBridge, ShieldView } from '@shared/shield'

let root: Root
let host: HTMLElement
let update: Parameters<ShieldBridge['onChanged']>[0]
let disconnect: () => void
const action = vi.fn<ShieldBridge['act']>()
const empty: ShieldView = { active: false, pending: 0, buffer: false, enabled: false }
const digest = { at: 123, count: 1, lines: [{ text: '一条好友消息', target: 'friends' }] } as const

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('pa', {
    shield: {
      read: async () => ({ ...empty, digest }),
      act: action,
      onChanged: (fn: typeof update) => { update = fn; return () => undefined }
    }
  })
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => {
    disconnect = connectShield()
    root.render(createElement(ShieldPanel, {}))
  })
})
afterEach(() => {
  disconnect()
  act(() => root.unmount())
  useShieldStore.setState(useShieldStore.getInitialState(), true)
  useNavigationStore.setState(useNavigationStore.getInitialState(), true)
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function click(text: string): Promise<void> {
  const button = [...host.querySelectorAll('button')].find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === text)
  if (!button) throw new Error(text)
  await act(async () => button.click())
}

it('shows the prior digest without replaying it, and groups a new digest into a single toast', async () => {
  expect(useShieldStore.getState().toast).toBeUndefined()
  await click('一条好友消息')
  expect(useNavigationStore.getState().page).toBe('friends')
  action.mockResolvedValue({ ...empty, enabled: true })
  await click('专注护盾')
  expect(action).toHaveBeenCalledWith({ kind: 'enabled', value: true })
  expect(host.textContent).toContain('立即保护')
  act(() => update({ ...empty, enabled: true, active: true, reason: '上课', pending: 1 }))
  expect(host.textContent).toContain('上课')
  const fresh = { ...digest, at: 456 }
  act(() => update({ ...empty, enabled: true, digest: fresh }))
  expect(useShieldStore.getState().toast).toEqual(fresh)
  act(() => useShieldStore.setState({ toast: undefined }))
  act(() => update({ ...empty, enabled: true, digest: fresh, buffer: true }))
  expect(useShieldStore.getState().toast).toBeUndefined()
})

it('previews both times, sends only the displayed proposal identifier and surfaces stale plans', async () => {
  await act(async () => root.render(createElement(ShieldPanel, { rhythm: true })))
  const from = new Date(2026, 11, 15, 9).getTime()
  const proposal = {
    id: 'plan', reason: '日程排满',
    moves: [{ eventId: 'e', title: '整理资料', from, endAt: from + 3600000, to: from + 86400000, mobility: 'low' as const }]
  }
  act(() => update({ ...empty, buffer: true, proposal }))
  expect(host.textContent).toContain('12月15日 09:00-10:00')
  expect(host.textContent).toContain('12月16日 09:00-10:00')
  expect(action).not.toHaveBeenCalled()
  action.mockRejectedValueOnce(new Error('安排已变化，请重新核对。'))
  await click('确认改期')
  expect(action).toHaveBeenCalledWith({ kind: 'confirm', id: proposal.id })
  expect(host.querySelector('[role=alert]')?.textContent).toContain('安排已变化')
  action.mockResolvedValue({ ...empty, buffer: true })
  await click('今天不调整')
  expect(action).toHaveBeenCalledWith({ kind: 'dismiss', id: proposal.id })
  expect(host.textContent).toContain('保留原计划')
})
