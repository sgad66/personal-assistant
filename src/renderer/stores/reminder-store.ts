import { create } from 'zustand'
import type { ReminderPayload, ReminderResponse } from '@shared/ipc-contracts'
import { errorText } from '@shared/message-catalog'

interface ReminderState {
  queue: ReminderPayload[]
  error?: string
  responding: boolean
  enqueue: (payload: ReminderPayload) => void
  patchCurrent: (patch: Partial<ReminderPayload>) => void
  respond: (action: 'acknowledge' | 'snooze' | 'ignore') => Promise<void>
  dismiss: () => void
  clearError: () => void
  clearAll: () => void
}

type ReminderKey = Pick<ReminderPayload, 'eventId' | 'plannedAt'>

function sameReminder(a: ReminderKey, b: ReminderKey): boolean {
  return a.eventId === b.eventId && a.plannedAt === b.plannedAt
}

export const useReminderStore = create<ReminderState>((set, get) => ({
  queue: [],
  responding: false,
  enqueue: (payload) => {
    const exists = get().queue.some(
      (item) => item.eventId === payload.eventId && item.plannedAt === payload.plannedAt
    )
    if (exists) return
    set((state) => ({ queue: [...state.queue, payload] }))
  },
  patchCurrent: (patch) =>
    set((state) => {
      const head = state.queue[0]
      if (!head) return state
      const eventId = patch.eventId ?? head.eventId
      const plannedAt = patch.plannedAt ?? head.plannedAt
      return {
        queue: state.queue.map((item) =>
          sameReminder(item, { eventId, plannedAt }) ? { ...item, ...patch } : item
        )
      }
    }),
  respond: async (action) => {
    const current = get().queue[0]
    if (!current || get().responding) return
    set({ responding: true, error: undefined })
    const response: ReminderResponse = {
      eventId: current.eventId,
      plannedAt: current.plannedAt,
      action
    }
    try {
      await window.pa.reminder.respond(response)
      set((state) => ({ queue: state.queue.filter((item) => !sameReminder(item, current)) }))
    } catch (error) {
      const message = error instanceof Error ? error.message : '请求失败'
      const writeFailure = errorText('E_STORE_WRITE_FAIL')
      if (message.includes(writeFailure)) {
        set({ error: writeFailure })
      } else {
        set((state) => ({ queue: state.queue.filter((item) => !sameReminder(item, current)), error: message }))
      }
    } finally {
      set({ responding: false })
    }
  },
  dismiss: () => set((state) => ({ queue: state.queue.slice(1) })),
  clearError: () => set({ error: undefined }),
  clearAll: () => set({ queue: [], error: undefined, responding: false })
}))
