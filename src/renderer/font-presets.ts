import { normalizeFontPreset, type FontPreset } from '@shared/ui/font-presets'

export { FONT_PRESETS, type FontPreset } from '@shared/ui/font-presets'

export const FONT_PRESET_KEY = 'pa-font-preset-v1'

export function readFontPreset(): FontPreset {
  return normalizeFontPreset(localStorage.getItem(FONT_PRESET_KEY))
}

/** Canvas text needs a resolved family when measuring and painting the same glyphs. */
export function canvasFontFamily(canvas: HTMLCanvasElement, themeFamily: string): string {
  return getComputedStyle(canvas).getPropertyValue('--interface-font').trim() || themeFamily
}
