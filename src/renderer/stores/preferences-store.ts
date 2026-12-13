import { create } from 'zustand'
import { FONT_PRESET_KEY, readFontPreset, type FontPreset } from '../font-presets'

export type Theme = 'light' | 'dark'
export type UiStyle = 'pixel16' | 'classic' | 'nebula'

/** Classic and Nebula share the "paper" component variants; only Pixel16 swaps in pixel UI. */
export function usesClassicComponents(style: UiStyle): boolean {
  return style !== 'pixel16'
}
export type SendKeyMode = 'enter' | 'shift_enter'
/** Shared navigation placement across all themes. */
export type NavPosition = 'center' | 'left'

const THEME_KEY = 'pa-theme-v2'
const UI_STYLE_KEY = 'pa-ui-style-v1'
const SEND_KEY_MODE_KEY = 'pa-send-key-mode-v1'
const CLOSE_TO_TRAY_KEY = 'pa-close-to-tray'
const NAV_POSITION_KEY = 'pa-nav-position-v1'
const MEMORY_KEY = 'pa-memories-v1'

const MEMORY_LIMIT = 20
const MEMORY_CHARS = 200

interface PreferencesState {
  theme: Theme
  uiStyle: UiStyle
  fontPreset: FontPreset
  sendKeyMode: SendKeyMode
  closeToTray: boolean
  navPosition: NavPosition
  memories: readonly string[]
  setTheme: (theme: Theme) => void
  toggleTheme: () => void
  setUiStyle: (style: UiStyle) => void
  setFontPreset: (preset: FontPreset) => void
  setSendKeyMode: (mode: SendKeyMode) => void
  setCloseToTray: (enabled: boolean) => void
  setNavPosition: (position: NavPosition) => void
  addMemory: (text: string) => boolean
  removeMemory: (text: string) => void
  clearMemories: () => void
}

function readMemories(): string[] {
  try {
    const raw = localStorage.getItem(MEMORY_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, MEMORY_LIMIT)
  } catch {
    return []
  }
}

function writeMemories(memories: readonly string[]): void {
  localStorage.setItem(MEMORY_KEY, JSON.stringify(memories))
}

function readUiStyle(): UiStyle {
  try {
    const saved = localStorage.getItem(UI_STYLE_KEY)
    return saved === 'classic' || saved === 'nebula' ? saved : 'pixel16'
  } catch {
    return 'pixel16'
  }
}

function readNavPosition(): NavPosition {
  try {
    return localStorage.getItem(NAV_POSITION_KEY) === 'center' ? 'center' : 'left'
  } catch {
    return 'left'
  }
}

function readSendKeyMode(): SendKeyMode {
  try {
    return localStorage.getItem(SEND_KEY_MODE_KEY) === 'shift_enter' ? 'shift_enter' : 'enter'
  } catch {
    return 'enter'
  }
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  theme: localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light',
  uiStyle: readUiStyle(),
  fontPreset: readFontPreset(),
  sendKeyMode: readSendKeyMode(),
  closeToTray: localStorage.getItem(CLOSE_TO_TRAY_KEY) !== 'false',
  navPosition: readNavPosition(),
  memories: readMemories(),

  setTheme: (theme) => {
    localStorage.setItem(THEME_KEY, theme)
    set({ theme })
  },

  toggleTheme: () => get().setTheme(get().theme === 'light' ? 'dark' : 'light'),

  setUiStyle: (uiStyle) => {
    localStorage.setItem(UI_STYLE_KEY, uiStyle)
    set({ uiStyle })
  },

  setFontPreset: (fontPreset) => {
    localStorage.setItem(FONT_PRESET_KEY, fontPreset)
    set({ fontPreset })
  },

  setSendKeyMode: (sendKeyMode) => {
    localStorage.setItem(SEND_KEY_MODE_KEY, sendKeyMode)
    set({ sendKeyMode })
  },

  setCloseToTray: (enabled) => {
    localStorage.setItem(CLOSE_TO_TRAY_KEY, String(enabled))
    set({ closeToTray: enabled })
  },

  setNavPosition: (navPosition) => {
    localStorage.setItem(NAV_POSITION_KEY, navPosition)
    set({ navPosition })
  },

  addMemory: (text) => {
    const trimmed = text.trim().slice(0, MEMORY_CHARS)
    if (trimmed.length === 0) return false
    const current = get().memories
    if (current.includes(trimmed)) return false
    const next = [...current, trimmed].slice(-MEMORY_LIMIT)
    writeMemories(next)
    set({ memories: next })
    return true
  },

  removeMemory: (text) => {
    const next = get().memories.filter((item) => item !== text)
    writeMemories(next)
    set({ memories: next })
  },

  clearMemories: () => {
    writeMemories([])
    set({ memories: [] })
  }
}))

/** Apply the saved font before React mounts and keep open renderer windows in sync. */
export function bindFontPreset(): () => void {
  const root = document.documentElement
  root.dataset.fontPreset = usePreferencesStore.getState().fontPreset
  const unsubscribe = usePreferencesStore.subscribe((state, previous) => {
    if (state.fontPreset !== previous.fontPreset) root.dataset.fontPreset = state.fontPreset
  })
  const onStorage = (event: StorageEvent): void => {
    if (event.storageArea === localStorage && (event.key === FONT_PRESET_KEY || event.key === null)) {
      usePreferencesStore.setState({ fontPreset: readFontPreset() })
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('storage', onStorage)
    unsubscribe()
  }
}
