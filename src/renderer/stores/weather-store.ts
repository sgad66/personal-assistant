import { useEffect } from 'react'
import { create } from 'zustand'
import { MINUTE_MS } from '@shared/time-kit'
import type { CurrentWeather, WebSettings } from '@shared/web/rules'

interface WeatherState {
  settings?: WebSettings
  report?: CurrentWeather
  busy: boolean
  error?: string
  configure: (settings: WebSettings) => void
  refresh: () => Promise<void>
}

export const useWeatherStore = create<WeatherState>((set, get) => ({
  busy: false,
  configure: settings => {
    if (settings.enabled === get().settings?.enabled && settings.weatherCity === get().settings?.weatherCity) return
    set({ settings, report: undefined, error: undefined, busy: false })
  },
  refresh: async () => {
    const { settings, busy } = get()
    if (!settings?.enabled || !settings.weatherCity || busy) return
    set({ busy: true, error: undefined })
    try {
      const report = await window.pa.web.currentWeather()
      if (settings === get().settings) set({ busy: false, report })
    } catch (err) {
      if (settings !== get().settings) return
      const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : ''
      set({ busy: false, report: undefined, error: message || '天气更新失败，请稍后重试。' })
    }
  }
}))

export function useWeatherMonitor() {
  const settings = useWeatherStore(s => s.settings)
  useEffect(() => {
    let live = true
    if (window.pa.web) void window.pa.web.getSettings().then(value => {
      const current = useWeatherStore.getState()
      if (live && !current.settings) current.configure(value)
    }).catch(() => {
      if (live) useWeatherStore.setState({ error: '未能读取联网设置。' })
    })
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (!settings?.enabled || !settings.weatherCity) return
    const interval = 15 * MINUTE_MS
    let checked = 0
    const check = () => {
      checked = Date.now()
      void useWeatherStore.getState().refresh()
    }
    const resume = () => {
      if (document.visibilityState === 'visible' && Date.now() - checked >= interval) check()
    }
    check()
    const timer = window.setInterval(check, interval)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [settings])
}
