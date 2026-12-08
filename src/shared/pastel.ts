export type PastelTheme = 'light' | 'dark'

export interface PastelColor {
  readonly key: 'pink' | 'mint' | 'butter' | 'lavender' | 'sky' | 'peach'
  readonly bg: string
  readonly fg: string
  readonly border: string
}

export const LIGHT_PASTELS: readonly PastelColor[] = [
  { key: 'pink', bg: '#FFE6EE', fg: '#7A2E46', border: '#FFB3C6' },
  { key: 'mint', bg: '#E3F7EF', fg: '#205E47', border: '#9BE0C7' },
  { key: 'butter', bg: '#FFF5D6', fg: '#6E5010', border: '#F6D57A' },
  { key: 'lavender', bg: '#EFEAFF', fg: '#46338A', border: '#C9B8FA' },
  { key: 'sky', bg: '#E3F2FF', fg: '#1D4F7A', border: '#A3D3FB' },
  { key: 'peach', bg: '#FFECE0', fg: '#7A3E1E', border: '#FFC19E' }
] as const

export const DARK_PASTELS: readonly PastelColor[] = [
  { key: 'pink', bg: '#4E2A3A', fg: '#FFD9E5', border: '#9E5673' },
  { key: 'mint', bg: '#22473B', fg: '#C9F5E5', border: '#4F9A82' },
  { key: 'butter', bg: '#4C3E1E', fg: '#FFEBB0', border: '#A38541' },
  { key: 'lavender', bg: '#382E5E', fg: '#E4DAFF', border: '#7763B8' },
  { key: 'sky', bg: '#223D54', fg: '#CFE9FF', border: '#4E82AD' },
  { key: 'peach', bg: '#4E3125', fg: '#FFE0CE', border: '#A16850' }
] as const

/**
 * FNV-1a 32-bit hash mapped to 6 macaron pastel colors.
 * Kept identical to Kotlin PastelColors.kt so both desktop and Android render matching colors.
 */
export function pastelIndexOf(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 6
}

export function pastelOf(id: string, theme: PastelTheme = 'light'): PastelColor {
  const index = pastelIndexOf(id)
  const palette = theme === 'dark' ? DARK_PASTELS : LIGHT_PASTELS
  return palette[index] ?? palette[0]!
}
