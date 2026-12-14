export type View = 'morph' | 'strata'
export type Mode = '实体' | '解剖' | '时间' | '地貌' | '剖切' | '俯视'
export const modes: Record<View, Mode[]> = { morph: ['实体', '解剖', '时间'], strata: ['地貌', '剖切', '俯视'] }
export const appearanceKey = 'pa-artwork-v1'
export const defaults = {
  colors: ['#5edcff', '#ba9dff', '#68eeaf', '#c1cbdd', '#ffe1c3', '#ffb644'],
  light: 100, folds: 100, charcoal: false
}
export type Appearance = typeof defaults

export function readAppearance(): Appearance {
  try {
    const a = JSON.parse(localStorage.getItem(appearanceKey) ?? 'null')
    if (Array.isArray(a?.colors) && a.colors.length === defaults.colors.length &&
      a.colors.every((c: unknown) => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c)) &&
      a.light >= 50 && a.light <= 150 && a.folds >= 50 && a.folds <= 150) return a
  } catch { /* Use the original materials. */ }
  return defaults
}
