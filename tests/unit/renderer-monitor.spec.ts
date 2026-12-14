// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createMonitorState, DEFAULT_MONITOR_SETTINGS } from '@shared/monitor/rules'
import VisionSettings from '@renderer/components/settings/VisionSettings'
import EventDetail from '@renderer/components/EventDetail'
import { useScheduleStore } from '@renderer/stores/schedule-store'

it('设置显示当前复核模型，旧误报需要在详情中确认删除', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  const startAt = Date.now() + 86_400_000
  const file = { eventId: 'fixture', title: '下载缓存.tmp 15:45 TMP', startAt, endAt: startAt + 3600000,
    importSourceLabel: '桌面监听', sourceModality: 'image', createdAt: Date.now(), updatedAt: Date.now() }
  const cancel = vi.fn(async () => ({ eventId: file.eventId }))
  const view = { settings: DEFAULT_MONITOR_SETTINGS, state: createMonitorState(), reviewModel: 'review-test' }
  const updateSettings = vi.fn(async (patch: object) => ({ ...view, settings: { ...view.settings, ...patch }, fileListEvents: [file] }))
  const initial = useScheduleStore.getState()
  vi.stubGlobal('pa', {
    monitor: { getState: async () => ({ ...view, fileListEvents: cancel.mock.calls.length ? [] : [file] }), updateSettings },
    schedule: {
      detail: async () => file,
      week: async ({ weekStart }: { weekStart: number }) => ({ weekStart, days: [], revision: 1 }),
      cancel
    }
  })
  function Settings() {
    const open = useScheduleStore(state => state.detailOpen)
    return createElement(Fragment, null, createElement(VisionSettings, { onOpenAiSettings: vi.fn() }),
      open && createElement(EventDetail, { onClose: initial.closeDetail }))
  }
  const click = (label: string) => act(async () => {
    const button = Array.from(document.querySelectorAll('button')).find(item => item.textContent?.trim() === label)
    expect(button).toBeDefined()
    button!.click()
  })
  try {
    await act(async () => root.render(createElement(Settings)))
    expect(host.textContent).toContain('review-test')
    const toggle = host.querySelector<HTMLButtonElement>('[aria-label="切换助手 AI 复核"]')!
    await act(async () => toggle.click())
    expect(updateSettings).toHaveBeenCalledWith({ assistantReview: false })
    expect(host.querySelectorAll('.monitor-file-review li')).toHaveLength(1)
    host.querySelector('details')!.open = true
    await click('查看详情')
    expect(document.querySelector('dialog')?.textContent).toContain(file.title)
    await click('删除')
    expect(cancel).not.toHaveBeenCalled()
    await click('确认删除')
    expect(cancel).toHaveBeenCalledWith({ eventId: file.eventId })
    expect(host.querySelector('.monitor-file-review')).toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    useScheduleStore.setState(initial, true)
    vi.unstubAllGlobals()
  }
})
