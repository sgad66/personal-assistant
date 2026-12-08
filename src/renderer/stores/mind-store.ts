import { create } from 'zustand'
import type {
  KickoffPack,
  MindDropInput,
  MindEventNotice,
  MindSettings,
  MindView,
  RescueNote
} from '@shared/ipc-contracts'

interface MindStoreState {
  view: MindView | null
  loading: boolean
  dropping: boolean
  sweeping: boolean
  generatingKickoff: boolean
  error?: string
  init(): Promise<void>
  refresh(): Promise<void>
  updateSettings(patch: Partial<MindSettings>): Promise<void>
  dropFragment(input: MindDropInput): Promise<MindEventNotice[]>
  deleteFragment(fragmentId: string): Promise<void>
  runSweep(): Promise<{ sparksAdded: number; crystalsAdded: number }>
  generateKickoff(): Promise<KickoffPack | undefined>
  acknowledgeKickoff(packId: string): Promise<void>
  archiveCrystal(crystalId: string): Promise<void>
  dismissSpark(sparkId: string): Promise<void>
  dismissRescue(rescueId: string): Promise<void>
  previewRescue(): Promise<{ rescue?: RescueNote; reason?: string }>
  applyEvent(notice: MindEventNotice): void
}

export const useMindStore = create<MindStoreState>((set, get) => ({
  view: null,
  loading: false,
  dropping: false,
  sweeping: false,
  generatingKickoff: false,

  init: async () => {
    if (get().view || get().loading) return
    await get().refresh()
  },

  refresh: async () => {
    set({ loading: true, error: undefined })
    try {
      const view = await window.pa.mind.getView()
      set({ view, loading: false })
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '加载暗房失败' })
    }
  },

  updateSettings: async (patch) => {
    const view = await window.pa.mind.updateSettings(patch)
    set({ view })
  },

  dropFragment: async (input) => {
    set({ dropping: true, error: undefined })
    try {
      const res = await window.pa.mind.dropFragment(input)
      set({ view: res.view, dropping: false })
      return [...res.emitted]
    } catch (err) {
      set({ dropping: false, error: err instanceof Error ? err.message : '投入暗房失败' })
      return []
    }
  },

  deleteFragment: async (fragmentId) => {
    const view = await window.pa.mind.deleteFragment(fragmentId)
    set({ view })
  },

  runSweep: async () => {
    set({ sweeping: true, error: undefined })
    try {
      const res = await window.pa.mind.runSweep()
      set({ view: res.view, sweeping: false })
      return { sparksAdded: res.sparksAdded, crystalsAdded: res.crystalsAdded }
    } catch (err) {
      set({ sweeping: false, error: err instanceof Error ? err.message : '碰撞扫描失败' })
      return { sparksAdded: 0, crystalsAdded: 0 }
    }
  },

  generateKickoff: async () => {
    set({ generatingKickoff: true })
    try {
      const res = await window.pa.mind.generateKickoff()
      set({ view: res.view, generatingKickoff: false })
      return res.pack
    } catch {
      set({ generatingKickoff: false })
      return undefined
    }
  },

  acknowledgeKickoff: async (packId) => {
    const view = await window.pa.mind.acknowledgeKickoff(packId)
    set({ view })
  },

  archiveCrystal: async (crystalId) => {
    const view = await window.pa.mind.archiveCrystal(crystalId)
    set({ view })
  },

  dismissSpark: async (sparkId) => {
    const view = await window.pa.mind.dismissSpark(sparkId)
    set({ view })
  },

  dismissRescue: async (rescueId) => {
    const view = await window.pa.mind.dismissRescue(rescueId)
    set({ view })
  },

  previewRescue: async () => {
    const res = await window.pa.mind.previewRescue()
    set({ view: res.view })
    return { rescue: res.rescue, reason: res.reason }
  },

  applyEvent: (_notice) => {
    void get().refresh()
  }
}))
