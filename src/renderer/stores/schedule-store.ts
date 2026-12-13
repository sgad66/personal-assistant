import { create } from 'zustand'
import type { CreateOutcome, ScheduleEventDetail, UpdateOutcome, WeekView } from '@shared/domain/types'
import type { ScheduleCreateInput, ScheduleUpdateInput } from '@shared/ipc-contracts'
import { getWeekStart } from '@shared/time-kit'
import { applyWeekOutcome } from '@shared/week-nav'

export type GoToCurrentWeekResult = 'loaded' | 'already-current' | 'failed'

interface ScheduleState {
  week: WeekView | undefined
  weekAnchor: number
  requestedWeekStart?: number
  focusTodayToken: number
  loading: boolean
  error?: string
  detail: ScheduleEventDetail | undefined
  detailOpen: boolean
  expandEvidence?: boolean
  revision: number
  load: (weekStart?: number) => Promise<void>
  refresh: () => Promise<void>
  goToCurrentWeek: (now?: number) => Promise<GoToCurrentWeekResult>
  invalidate: (revision: number) => void
  openDetail: (eventId: string, expandEvidence?: boolean) => Promise<void>
  closeDetail: () => void
  createEvent: (input: ScheduleCreateInput) => Promise<CreateOutcome | undefined>
  updateEvent: (input: ScheduleUpdateInput) => Promise<UpdateOutcome | undefined>
  cancelEvent: (eventId: string) => Promise<boolean>
}

let loadSeq = 0
let detailSeq = 0

function errorTextOf(error: unknown, fallback: string): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '')
    : fallback
}

export const useScheduleStore = create<ScheduleState>((set, get) => ({
  week: undefined,
  weekAnchor: getWeekStart(Date.now()),
  focusTodayToken: 0,
  loading: false,
  detail: undefined,
  detailOpen: false,
  revision: 0,

  load: async (weekStart) => {
    // An IPC change notification may arrive while paging through weeks.
    const target = getWeekStart(weekStart ?? get().requestedWeekStart ?? get().weekAnchor)
    const seq = ++loadSeq
    set({ loading: true, error: undefined, requestedWeekStart: target })
    try {
      const week = await window.pa.schedule.week({ weekStart: target })
      if (seq !== loadSeq) return
      const applied = applyWeekOutcome(
        { anchor: get().weekAnchor, ...(get().week ? { week: get().week as WeekView } : {}) },
        target,
        'success',
        week
      )
      set({
        weekAnchor: applied.anchor,
        ...(applied.week ? { week: applied.week } : {}),
        loading: false,
        revision: week.revision,
        requestedWeekStart: undefined
      })
    } catch (error) {
      if (seq !== loadSeq) return
      set({
        loading: false,
        error: errorTextOf(error, '日程读取异常，请稍后重试'),
        requestedWeekStart: undefined
      })
    }
  },

  refresh: () => get().load(),

  goToCurrentWeek: async (now) => {
    const current = getWeekStart(now ?? Date.now())
    const viewStart = get().week?.weekStart
    if (viewStart === current && !get().loading) return 'already-current'
    await get().load(current)
    if (get().week?.weekStart === current && !get().error && !get().loading) {
      set((state) => ({ focusTodayToken: state.focusTodayToken + 1 }))
      return 'loaded'
    }
    return 'failed'
  },

  invalidate: (revision) => {
    set({ revision })
    void get().load()
  },

  openDetail: async (eventId, expandEvidence = false) => {
    const seq = ++detailSeq
    try {
      const detail = await window.pa.schedule.detail({ eventId })
      if (seq === detailSeq) set({ detail, detailOpen: true, expandEvidence, error: undefined })
    } catch (error) {
      if (seq === detailSeq) set({ error: errorTextOf(error, '该事项已不存在') })
    }
  },

  closeDetail: () => {
    ++detailSeq
    set({ detailOpen: false, detail: undefined })
  },

  createEvent: async (input) => {
    set({ error: undefined })
    try {
      const outcome = await window.pa.schedule.create(input)
      await get().refresh()
      return outcome
    } catch (error) {
      set({ error: errorTextOf(error, '创建日程失败') })
      return undefined
    }
  },

  updateEvent: async (input) => {
    set({ error: undefined })
    try {
      const outcome = await window.pa.schedule.update(input)
      const refresh = get().refresh()
      if (get().detailOpen && get().detail?.eventId === input.eventId) {
        const seq = ++detailSeq
        try {
          const detail = await window.pa.schedule.detail({ eventId: input.eventId })
          if (seq === detailSeq) set({ detail })
        } catch {
          // The write succeeded. Do not invite a second submission if the read failed.
          if (seq === detailSeq) {
            get().closeDetail()
            set({ error: '已保存修改，详情读取失败，请重新打开。' })
          }
        }
      }
      await refresh
      return outcome
    } catch (error) {
      set({ error: errorTextOf(error, '更新日程失败') })
      return undefined
    }
  },

  cancelEvent: async (eventId) => {
    set({ error: undefined })
    try {
      await window.pa.schedule.cancel({ eventId })
      if (get().detail?.eventId === eventId) get().closeDetail()
      await get().refresh()
      return true
    } catch (error) {
      set({ error: errorTextOf(error, '删除日程失败') })
      return false
    }
  }
}))
