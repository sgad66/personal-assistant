import { useEffect } from 'react'
import { create } from 'zustand'
import type { ConnectorsView } from '@shared/connectors'
import type { PluginView } from '@shared/plugins'

export const usePlugins = create<{ all: PluginView[] }>(() => ({ all: [] }))

export function syncPlugins(view: ConnectorsView) {
  const all = [...view.plugins.map(p => ({ ...p, type: 'monitor' as const })), ...(view.extensions ?? [])]
  usePlugins.setState({ all })
}

export function usePluginColors() {
  const theme = usePlugins(state => state.all.find(p => p.type === 'theme' && p.enabled))
  const colors = theme?.type === 'theme' ? theme.colors : undefined
  useEffect(() => {
    if (!colors) return
    const style = document.documentElement.style
    const palette = { '--accent': colors.accent, '--accent-soft': colors.accentSoft, '--accent-text': colors.accentText }
    const previous = Object.keys(palette).map(key => [key, style.getPropertyValue(key)])
    for (const [key, value] of Object.entries(palette)) style.setProperty(key, value)
    return () => { for (const [key, value] of previous) style.setProperty(key, value) }
  }, [colors])
}
