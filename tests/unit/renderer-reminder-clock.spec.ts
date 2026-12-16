// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import ReminderCenter from '@renderer/components/ReminderCenter'
import { useReminderStore } from '@renderer/stores/reminder-store'

afterEach(() => {
  useReminderStore.getState().clearAll()
  vi.useRealTimers()
})

it('updates the open reminder as the event starts and stops ticking when dismissed', () => {
  vi.useFakeTimers()
  const startAt = Date.now() + 30_000
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    useReminderStore.getState().enqueue({ eventId: 'clock', plannedAt: Date.now(), title: '会议', startAt, remainingMinutes: 1 })
    flushSync(() => root.render(createElement(ReminderCenter)))
    expect(container.textContent).toContain('还有 1 分钟开始')
    flushSync(() => vi.advanceTimersByTime(30_000))
    expect(container.querySelector('.reminder-time')?.textContent).toContain('已开始')
    expect(container.textContent).not.toContain('UP NEXT')
    flushSync(() => useReminderStore.getState().dismiss())
    expect(container.textContent).toBe('')
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    root.unmount()
  }
})
