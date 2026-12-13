import { create } from 'zustand'
import type { ShieldAction, ShieldDigest, ShieldView } from '@shared/shield'

interface ShieldState {
  view?: ShieldView
  toast?: ShieldDigest
  error?: string
  busy: boolean
  act: (action: ShieldAction) => Promise<boolean>
}

export const useShieldStore = create<ShieldState>((set, get) => ({
  busy: false,
  act: async action => {
    if (get().busy) return false
    set({ busy: true, error: undefined })
    try {
      const view = await window.pa.shield.act(action)
      set({ view, busy: false })
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : ''
      set({ busy: false, error: message || '暂时无法更新护盾，请重试。' })
      return false
    }
  }
}))

export function connectShield(): () => void {
  let current = true
  let changed = false
  const bridge = window.pa.shield
  if (!bridge) return () => {}
  let previous = useShieldStore.getState().view
  const off = bridge.onChanged(view => {
    changed = true
    useShieldStore.setState(state => ({
      view,
      toast: view.active || !view.digest ? undefined :
        previous && previous.digest?.at !== view.digest.at ? view.digest : state.toast
    }))
    previous = view
  })
  void bridge.read().then(view => {
    if (current && !changed) {
      previous = view
      useShieldStore.setState({ view })
    }
  }).catch(() => {
    if (current && !changed) useShieldStore.setState({ error: '读取护盾状态失败。' })
  })
  return () => { current = false; off() }
}
