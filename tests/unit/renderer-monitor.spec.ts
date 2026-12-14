// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createAppContext } from '@main/app-context'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import VisionSettings from '@renderer/components/settings/VisionSettings'
import EventDetail from '@renderer/components/EventDetail'
import { useScheduleStore } from '@renderer/stores/schedule-store'
import type { Result } from '@shared/result'

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.code)
  return result.data
}

it('监听日志清空后仍可核对旧误报，只取消用户在详情中确认的日程', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'pa-file-review-'))
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  const ctx = createAppContext({ userDataDir })
  const monitor = new DesktopMonitorService({ ctx, userDataDir })
  const service = ctx.scheduleService
  const cancel = vi.fn(async ({ eventId }: { eventId: string }) => unwrap(service.cancelEvent(eventId)))
  const initial = useScheduleStore.getState()
  vi.stubGlobal('pa', {
    monitor: { getState: async () => monitor.view() },
    schedule: {
      detail: async ({ eventId }: { eventId: string }) => unwrap(service.getDetail(eventId)),
      week: async ({ weekStart }: { weekStart: number }) => unwrap(service.getWeek(weekStart)),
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
    const startAt = Date.now() + 86_400_000
    const base = { importSourceLabel: '桌面监听', sourceModality: 'image' as const, startAt }
    const file = { ...base, title: '下载缓存.tmp 15:45 TMP' }
    for (const item of [file, { ...base, title: '提交实验报告.docx' },
      { ...file, title: '手动保留.tmp 15:45 TMP', importSourceLabel: undefined },
      { ...file, title: '已完成.tmp 15:45 TMP' }]) {
      expect(service.createEvent(item, { allowConflict: true }).ok).toBe(true)
    }
    const events = ctx.store.snapshot().events
    service.setFeedback(events[3].eventId, { status: 'done', note: '' })
    monitor.clearRecords()
    await act(async () => root.render(createElement(Settings)))
    expect(host.querySelectorAll('.monitor-file-review li')).toHaveLength(1)
    host.querySelector('details')!.open = true
    await click('查看详情')
    expect(document.querySelector('dialog')?.textContent).toContain(file.title)
    await click('删除')
    expect(cancel).not.toHaveBeenCalled()
    await click('确认删除')
    expect(cancel).toHaveBeenCalledWith({ eventId: events[0].eventId })
    expect(host.querySelector('.monitor-file-review')).toBeNull()
    expect(ctx.store.snapshot().events.map(e => e.status)).toEqual(['cancelled', 'active', 'active', 'active'])
  } finally {
    act(() => root.unmount())
    host.remove()
    useScheduleStore.setState(initial, true)
    vi.unstubAllGlobals()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})
