import { create } from 'zustand'

export type Page = 'home' | 'agent' | 'week' | 'goals' | 'more' | 'board' | 'darkroom' | 'settings'

interface NavigationState {
  page: Page
  history: Page[]
  weekTimelineRequested: boolean
  navigate: (page: Page, options?: { readonly weekTimeline?: boolean }) => boolean
  back: () => Page
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  page: 'home',
  history: [],

  weekTimelineRequested: false,
  navigate: (page, options) => {
    const state = get()
    if (state.page === page) return false
    set({
      page,
      history: [...state.history, state.page].slice(-10),
      weekTimelineRequested: page === 'week' && options?.weekTimeline === true
    })
    return true
  },

  back: () => {
    const state = get()
    const previous = state.history.at(-1) ?? 'home'
    set({
      page: previous,
      history: state.history.slice(0, -1),
      weekTimelineRequested: false
    })
    return previous
  }
}))
