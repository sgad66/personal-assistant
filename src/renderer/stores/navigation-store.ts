import { create } from 'zustand'
import type { DraftRequest } from '@shared/context/travel'

export type Page = 'home' | 'agent' | 'week' | 'goals' | 'friends' | 'community' | 'station' | 'more' | 'board' | 'memory' | 'settings' | 'context'
export type ContextTab = 'trip' | 'delay' | 'gather' | 'shield' | 'privacy'

export type SettingsSection = 'general' | 'notify' | 'vision' | 'ai' | 'devices' | 'social' | 'data'

export interface NavigateOptions {
  readonly delayHint?: DraftRequest
  readonly contextTab?: ContextTab
  /** 打开周日程时直接切到时间轴视图 */
  readonly weekTimeline?: boolean
}

interface NavigationState {
  delayHint?: DraftRequest
  contextTab: ContextTab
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
  contextTab: 'trip',
  history: [],
  settingsSection: 'general',
  weekTimelineRequest: 0,

  navigate: (page, options) => {
    const state = get()
    const weekTimelineRequest = options?.weekTimeline ? state.weekTimelineRequest + 1
      : page === 'week' ? state.weekTimelineRequest : 0
    if (state.page === page) {
      if (page === 'context' && options?.contextTab) set({ contextTab: options.contextTab, delayHint: options.delayHint })
      if (weekTimelineRequest !== state.weekTimelineRequest) set({ weekTimelineRequest })
      return false
    }
    set({
      page,
      delayHint: options?.delayHint,
      contextTab: options?.contextTab ?? state.contextTab,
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
      weekTimelineRequest: 0,
      history: state.history.slice(0, -1)
    })
    return previous
  }
}))
