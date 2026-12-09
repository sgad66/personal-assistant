export type PastelTheme = 'light' | 'dark'

export interface PastelColor {
  readonly key: 'pink' | 'mint' | 'butter' | 'lavender' | 'sky' | 'peach'
  readonly bg: string
  readonly fg: string
  readonly border: string
}

export const LIGHT_PASTELS: readonly PastelColor[] = [
  { key: 'pink', bg: '#FFE6EE', fg: '#681E37', border: '#E47E9E' },
  { key: 'mint', bg: '#DFF5EC', fg: '#144B37', border: '#5EC09E' },
  { key: 'butter', bg: '#FFF2CC', fg: '#573C06', border: '#DDB03D' },
  { key: 'lavender', bg: '#ECE4FF', fg: '#352275', border: '#A28BF0' },
  { key: 'sky', bg: '#DEEEFF', fg: '#123D66', border: '#6EB2F3' },
  { key: 'peach', bg: '#FFE5D4', fg: '#682B0E', border: '#E8976B' }
] as const

export const DARK_PASTELS: readonly PastelColor[] = [
  { key: 'pink', bg: '#5B263C', fg: '#FFF2F6', border: '#DF84A8' },
  { key: 'mint', bg: '#1B4D3E', fg: '#E8FFF7', border: '#60CFA9' },
  { key: 'butter', bg: '#574316', fg: '#FFF6D4', border: '#E7BF5C' },
  { key: 'lavender', bg: '#3E2E6E', fg: '#F3EEFF', border: '#A58EEB' },
  { key: 'sky', bg: '#1B3F5E', fg: '#EAF5FF', border: '#6FB7F5' },
  { key: 'peach', bg: '#5E331F', fg: '#FFF2E8', border: '#EA9D73' }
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
