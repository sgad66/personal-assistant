import { create } from 'zustand'
import type { GoalChangeNotice, GoalCreateInput, GoalStepRequest, GoalView } from '@shared/ipc-contracts'
import { compareGoals } from '@shared/goals/schedule'

interface GoalState {
  goals: GoalView[]
  loading: boolean
  initialized: boolean
  error?: string
  running: Readonly<Record<string, boolean>>
  init: () => Promise<void>
  refresh: () => Promise<void>
  applyNotice: (notice: GoalChangeNotice) => void
  create: (input: GoalCreateInput) => Promise<boolean>
  setStep: (request: GoalStepRequest) => Promise<void>
  setStatus: (goalId: string, action: 'pause' | 'resume' | 'complete') => Promise<boolean>
  remove: (goalId: string) => Promise<boolean>
  run: (goalId: string) => Promise<boolean>
  clearError: () => void
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cleaned = error.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '')
    return cleaned.length > 0 ? cleaned : '操作失败，请重试'
  }
  return '操作失败，请重试'
}

function sortGoals(goals: GoalView[]): GoalView[] {
  return goals.slice().sort(compareGoals)
}

export const useGoalStore = create<GoalState>((set, get) => ({
  goals: [],
  loading: false,
  initialized: false,
  running: {},

  init: async () => {
    if (get().initialized) return
    set({ initialized: true })
    await get().refresh()
  },

  refresh: async () => {
    set({ loading: true, error: undefined })
    try {
      const goals = await window.pa.goal.list()
      set({ goals: sortGoals(goals), loading: false })
    } catch (error) {
      set({ loading: false, error: errorMessage(error) })
    }
  },

  applyNotice: (notice) => {
    const incoming = notice.goal
    if (!incoming) {

      void get().refresh()
      return
    }
    set((state) => {
      const exists = state.goals.some((goal) => goal.goalId === incoming.goalId)
      const goals = exists
        ? state.goals.map((goal) => (goal.goalId === incoming.goalId ? incoming : goal))
        : [...state.goals, incoming]
      return { goals: sortGoals(goals) }
    })
  },

  create: async (input) => {
    set({ error: undefined })
    try {
      const view = await window.pa.goal.create(input)
      get().applyNotice({ revision: view.updatedAt, reason: input.draftId ? 'updated' : 'created', goal: view })
      return true
    } catch (error) {
      set({ error: errorMessage(error) })
      return false
    }
  },

  setStep: async (request) => {
    set({ error: undefined })
    try {
      const view = await window.pa.goal.setStep(request)
      get().applyNotice({ revision: view.updatedAt, reason: 'updated', goal: view })
    } catch (error) {
      set({ error: errorMessage(error) })
    }
  },

  setStatus: async (goalId, action) => {
    set({ error: undefined })
    try {
      const view = await window.pa.goal.setStatus({ goalId, action })
      get().applyNotice({ revision: view.updatedAt, reason: 'updated', goal: view })
      return true
    } catch (error) {
      set({ error: errorMessage(error) })
      return false
    }
  },

  remove: async (goalId) => {
    set({ error: undefined })
    try {
      await window.pa.goal.remove({ goalId })
      set((state) => ({ goals: state.goals.filter((goal) => goal.goalId !== goalId) }))
      return true
    } catch (error) {
      set({ error: errorMessage(error) })
      return false
    }
  },

  run: async (goalId) => {
    const before = get().goals.find((goal) => goal.goalId === goalId)
    set((state) => ({ error: undefined, running: { ...state.running, [goalId]: true } }))
    try {
      const result = await window.pa.goal.run({ goalId })
      get().applyNotice({ revision: result.goal.updatedAt, reason: 'run', goal: result.goal })
      return true
    } catch (error) {
      // Changing a step or pausing cancels the in-flight check in the main process.
      const current = get().goals.find((goal) => goal.goalId === goalId)
      if (current && current.updatedAt === before?.updatedAt) set({ error: errorMessage(error) })
      return false
    } finally {
      set((state) => {
        const next = { ...state.running }
        delete next[goalId]
        return { running: next }
      })
    }
  },

  clearError: () => set({ error: undefined })
}))
