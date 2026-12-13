export const FONT_PRESETS = ['theme', 'sans', 'serif', 'kai', 'mono'] as const
export type FontPreset = (typeof FONT_PRESETS)[number]

export function normalizeFontPreset(raw: unknown): FontPreset {
  return FONT_PRESETS.find((preset) => preset === raw) ?? 'theme'
}
