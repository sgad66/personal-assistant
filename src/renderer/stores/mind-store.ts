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
  updateSettings(patch: Partial<MindSettings>): Promise<boolean>
  dropFragment(input: MindDropInput): Promise<MindEventNotice[] | undefined>
  deleteFragment(fragmentId: string): Promise<boolean>
  runSweep(): Promise<{ sparksAdded: number; crystalsAdded: number } | undefined>
  generateKickoff(): Promise<KickoffPack | undefined>
  acknowledgeKickoff(packId: string): Promise<boolean>
  archiveCrystal(crystalId: string): Promise<boolean>
  dismissSpark(sparkId: string): Promise<boolean>
  dismissRescue(rescueId: string): Promise<boolean>
  previewRescue(): Promise<{ rescue?: RescueNote; reason?: string }>
  applyEvent(notice: MindEventNotice): void
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error
    ? err.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '') || fallback
    : fallback
}

async function updateView(
  load: () => Promise<MindView>,
  fallback: string,
  set: (state: Partial<MindStoreState>) => void
): Promise<boolean> {
  set({ error: undefined })
  try {
    set({ view: await load() })
    return true
  } catch (err) {
    set({ error: errorText(err, fallback) })
    return false
  }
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
      set({ loading: false, error: err instanceof Error ? err.message : '加载灵感失败' })
    }
  },

  updateSettings: (patch) => updateView(() => window.pa.mind.updateSettings(patch), '设置保存失败', set),

  dropFragment: async (input) => {
    set({ dropping: true, error: undefined })
    try {
      const res = await window.pa.mind.dropFragment(input)
      set({ view: res.view, dropping: false })
      return [...res.emitted]
    } catch (err) {
      set({ dropping: false, error: errorText(err, '投入灵感失败') })
      return undefined
    }
  },

  deleteFragment: (id) => updateView(() => window.pa.mind.deleteFragment(id), '碎片删除失败', set),

  runSweep: async () => {
    set({ sweeping: true, error: undefined })
    try {
      const res = await window.pa.mind.runSweep()
      set({ view: res.view, sweeping: false })
      return { sparksAdded: res.sparksAdded, crystalsAdded: res.crystalsAdded }
    } catch (err) {
      set({ sweeping: false, error: errorText(err, '碰撞扫描失败') })
      return undefined
    }
  },

  generateKickoff: async () => {
    if (get().generatingKickoff) return undefined
    set({ generatingKickoff: true, error: undefined })
    try {
      const res = await window.pa.mind.generateKickoff()
      set({ view: res.view, generatingKickoff: false })
      return res.pack
    } catch (err) {
      set({ generatingKickoff: false, error: errorText(err, '启动包生成失败') })
      return undefined
    }
  },

  acknowledgeKickoff: (id) => updateView(() => window.pa.mind.acknowledgeKickoff(id), '启动包确认失败', set),

  archiveCrystal: (id) => updateView(() => window.pa.mind.archiveCrystal(id), '卡片归档失败', set),

  dismissSpark: (id) => updateView(() => window.pa.mind.dismissSpark(id), '火花关闭失败', set),

  dismissRescue: (id) => updateView(() => window.pa.mind.dismissRescue(id), '便签关闭失败', set),

  previewRescue: async () => {
    set({ error: undefined })
    try {
      const res = await window.pa.mind.previewRescue()
      set({ view: res.view })
      return { rescue: res.rescue, reason: res.reason }
    } catch (err) {
      const error = errorText(err, '便签预览失败')
      set({ error })
      return { reason: error }
    }
  },

  applyEvent: (_notice) => {
    void get().refresh()
  }
}))
