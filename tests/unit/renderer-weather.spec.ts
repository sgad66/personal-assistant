// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useWeatherMonitor, useWeatherStore } from '@renderer/stores/weather-store'
import { WeatherNotice } from '@renderer/context/Weather'
import { useScheduleStore } from '@renderer/stores/schedule-store'
import { useShieldStore } from '@renderer/stores/shield-store'
import { MINUTE_MS } from '@shared/time-kit'

afterEach(() => {
  useWeatherStore.setState(useWeatherStore.getInitialState(), true)
  useShieldStore.setState(useShieldStore.getInitialState(), true)
  useScheduleStore.setState(useScheduleStore.getInitialState(), true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('rechecks current conditions, filters schedules, defers while protected and respects an answer', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const now = new Date(2026, 11, 14, 8).getTime()
  vi.setSystemTime(now)
  const event = { eventId: 'near', startAt: now + 60 * MINUTE_MS, endAt: now + 90 * MINUTE_MS, title: '晨会' }
  const items = [{ ...event, eventId: 'past', endAt: now }, { ...event, eventId: 'far', startAt: now + 600 * MINUTE_MS, endAt: now + 660 * MINUTE_MS }]
  const currentWeather = vi.fn(async () => ({ city: '北京', condition: '雷暴', severe: '雷暴', at: Date.now(), temperature: 21 }))
  vi.stubGlobal('pa', {
    web: { currentWeather, getSettings: async () => ({ enabled: true, weatherCity: '北京' }) },
    schedule: { week: async () => ({ days: [{ items }] }) }
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  function Monitor() {
    useWeatherMonitor()
    return createElement(WeatherNotice)
  }
  try {
    await act(async () => root.render(createElement(Monitor)))
    expect(currentWeather).toHaveBeenCalledTimes(1)
    expect(host.textContent).toBe('')
    await act(async () => {
      useShieldStore.setState({ view: { active: true, enabled: true, buffer: false, pending: 0 } })
      items.push(event)
      useScheduleStore.setState({ revision: 2 })
    })
    expect(host.textContent).toBe('')
    act(() => useShieldStore.setState({ view: undefined }))
    expect(host.textContent).toContain('有日程可能无法完成吗')
    act(() => host.querySelectorAll('button')[1].click())
    await act(async () => vi.advanceTimersByTimeAsync(15 * MINUTE_MS))
    expect(currentWeather).toHaveBeenCalledTimes(2)
    expect(host.textContent).toBe('')
    await act(async () => {
      items.push({ ...event, eventId: 'new' })
      useScheduleStore.setState({ revision: 3 })
    })
    expect(host.textContent).toContain('雷暴')
    currentWeather.mockRejectedValueOnce(new Error('网络不可用'))
    await act(async () => vi.advanceTimersByTimeAsync(15 * MINUTE_MS))
    expect(host.textContent).toBe('')
    expect(useWeatherStore.getState().error).toBe('网络不可用')
    act(() => useWeatherStore.getState().configure({ enabled: false, weatherCity: '北京' }))
    await act(async () => vi.advanceTimersByTimeAsync(15 * MINUTE_MS))
    expect(currentWeather).toHaveBeenCalledTimes(3)
  } finally { act(() => root.unmount()) }
})

it('discards a late response after the city has been cleared', async () => {
  const store = useWeatherStore.getState()
  store.configure({ enabled: true, weatherCity: '北京' })
  vi.stubGlobal('pa', { web: { currentWeather: async () => ({ city: '北京', severe: '大雨' }) } })
  const pending = store.refresh()
  store.configure({ enabled: true })
  await pending
  expect(useWeatherStore.getState().report).toBeUndefined()
})
