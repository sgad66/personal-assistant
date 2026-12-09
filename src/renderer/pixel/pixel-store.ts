import { create } from 'zustand'
import { playSFX, type SfxKind } from './sfx'
import { normalizeMinutes } from './sky-math'

const SFX_KEY = 'pa-px-sfx'
const CRT_KEY = 'pa-px-crt'

function currentMinutesNow(): number {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

export type PixelWorldEvent =
  | { readonly type: 'summon_ufo'; readonly x?: number; readonly y?: number }
  | { readonly type: 'summon_animal' }
  | { readonly type: 'typing' }
  | { readonly type: 'submit' }
  | { readonly type: 'poke_mascot'; readonly showQuote: boolean }
  | { readonly type: 'refresh_platforms' }

type Listener = (event: PixelWorldEvent) => void
const listeners = new Set<Listener>()

export const pixelEvents = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  emit(event: PixelWorldEvent): void {
    for (const listener of listeners) {
      listener(event)
    }
  },
  summonUfo(x?: number, y?: number): void {
    this.emit({ type: 'summon_ufo', x, y })
  },
  summonAnimal(): void {
    this.emit({ type: 'summon_animal' })
  },
  notifyTyping(): void {
    this.emit({ type: 'typing' })
  },
  notifySubmit(): void {
    this.emit({ type: 'submit' })
  },
  pokeMascot(showQuote = true): void {
    this.emit({ type: 'poke_mascot', showQuote })
  },
  refreshPlatforms(): void {
    this.emit({ type: 'refresh_platforms' })
  }
}

interface PixelState {
  minutesOfDay: number
  isManualTime: boolean
  isTimeLapsePlaying: boolean
  sfxEnabled: boolean
  crtEnabled: boolean
  setMinutesOfDay: (minutes: number, manual?: boolean) => void
  stepTimeLapse: (deltaMinutes: number) => void
  syncRealTime: () => void
  resetToRealTime: () => void
  toggleTimeLapse: () => void
  toggleSfx: () => void
  toggleCrt: () => void
  quickSwitchDayNight: () => void
  playSfx: (kind: SfxKind) => void
}

let dayNightRaf: number | null = null

export const usePixelStore = create<PixelState>((set, get) => ({
  minutesOfDay: currentMinutesNow(),
  isManualTime: false,
  isTimeLapsePlaying: false,
  sfxEnabled: localStorage.getItem(SFX_KEY) !== 'false',
  crtEnabled: localStorage.getItem(CRT_KEY) !== 'false',

  setMinutesOfDay: (minutes, manual = true) => {
    set({
      minutesOfDay: normalizeMinutes(minutes),
      isManualTime: manual
    })
  },

  stepTimeLapse: (deltaMinutes) => {
    set((state) => ({
      minutesOfDay: normalizeMinutes(state.minutesOfDay + deltaMinutes)
    }))
  },

  syncRealTime: () => {
    const { isManualTime, isTimeLapsePlaying } = get()
    if (isManualTime || isTimeLapsePlaying) return
    set({ minutesOfDay: currentMinutesNow() })
  },

  resetToRealTime: () => {
    if (dayNightRaf !== null) {
      window.cancelAnimationFrame(dayNightRaf)
      dayNightRaf = null
    }
    set({
      minutesOfDay: currentMinutesNow(),
      isManualTime: false,
      isTimeLapsePlaying: false
    })
    get().playSfx('coin')
  },

  toggleTimeLapse: () => {
    if (dayNightRaf !== null) {
      window.cancelAnimationFrame(dayNightRaf)
      dayNightRaf = null
    }
    const next = !get().isTimeLapsePlaying
    set({
      isTimeLapsePlaying: next,
      isManualTime: next ? true : get().isManualTime
    })
    get().playSfx('coin')
  },

  toggleSfx: () => {
    const next = !get().sfxEnabled
    localStorage.setItem(SFX_KEY, String(next))
    set({ sfxEnabled: next })
    if (next) playSFX('coin', true)
  },

  toggleCrt: () => {
    const next = !get().crtEnabled
    localStorage.setItem(CRT_KEY, String(next))
    set({ crtEnabled: next })
    get().playSfx('blip')
  },

  quickSwitchDayNight: () => {
    if (dayNightRaf !== null) {
      window.cancelAnimationFrame(dayNightRaf)
      dayNightRaf = null
    }
    if (get().isTimeLapsePlaying) {
      set({ isTimeLapsePlaying: false })
    }
    const start = get().minutesOfDay
    const h = start / 60
    const target = h >= 6.5 && h < 18.5 ? 22 * 60 + 30 : 12 * 60
    let diff = target - start
    if (diff < -720) diff += 1440
    if (diff > 720) diff -= 1440

    const t0 = performance.now()
    get().playSfx('coin')
    set({ isManualTime: true })

    const step = (now: number): void => {
      const p = Math.min(1, (now - t0) / 700)
      const eased = 1 - Math.pow(1 - p, 3)
      set({ minutesOfDay: normalizeMinutes(start + diff * eased) })
      if (p < 1) {
        dayNightRaf = window.requestAnimationFrame(step)
      } else {
        dayNightRaf = null
      }
    }
    dayNightRaf = window.requestAnimationFrame(step)
  },

  playSfx: (kind) => {
    playSFX(kind, get().sfxEnabled)
  }
}))
