import { create } from 'zustand'

export type Page = 'home' | 'profile' | 'agent' | 'week' | 'goals' | 'friends' | 'community' | 'station' | 'more' | 'board' | 'memory' | 'settings' | 'plugins'
export type Panel = 'trip' | 'gather' | 'shield' | 'buffer' | 'weather'

export type SettingsSection = 'general' | 'notify' | 'vision' | 'ai' | 'devices' | 'social' | 'data'

export interface NavigateOptions {
  /** 打开周日程时直接切到时间轴视图 */
  readonly weekTimeline?: boolean
}

interface NavigationState {
  panel?: Panel
  showPanel: (panel?: Panel) => void
  page: Page
  history: Page[]
  settingsSection: SettingsSection
  /** 每次带 weekTimeline 进入周页都会自增，供周页消费一次 */
  weekTimelineRequest: number
  navigate: (page: Page, options?: NavigateOptions) => boolean
  openSettings: (section: SettingsSection) => void
  setSettingsSection: (section: SettingsSection) => void
  back: () => Page
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  page: 'home',
  showPanel: panel => set({ panel }),
  history: [],
  settingsSection: 'general',
  weekTimelineRequest: 0,

  navigate: (page, options) => {
    const state = get()
    const weekTimelineRequest = options?.weekTimeline ? state.weekTimelineRequest + 1
      : page === 'week' ? state.weekTimelineRequest : 0
    if (state.page === page) {
      if (state.panel) set({ panel: undefined })
      if (weekTimelineRequest !== state.weekTimelineRequest) set({ weekTimelineRequest })
      return false
    }
    set({
      page,
      panel: undefined,
      history: [...state.history, state.page].slice(-10),
      weekTimelineRequest
    })
    return true
  },

  openSettings: (section) => {
    set({ settingsSection: section })
    get().navigate('settings')
  },

  setSettingsSection: (section) => set({ settingsSection: section }),

  back: () => {
    const state = get()
    const previous = state.history.at(-1) ?? 'home'
    set({
      page: previous,
      panel: undefined,
      weekTimelineRequest: 0,
      history: state.history.slice(0, -1)
    })
    return previous
  }
}))
