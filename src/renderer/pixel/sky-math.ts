export type SkyMode = 'day' | 'dusk' | 'night'

export type RgbTuple = readonly [number, number, number]

export interface SkyKeyframe {
  readonly h: number
  readonly c: readonly [RgbTuple, RgbTuple, RgbTuple, RgbTuple]
}

export const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  { h: 0.0, c: [[8, 12, 34], [16, 24, 62], [28, 36, 84], [42, 46, 98]] },
  { h: 4.5, c: [[14, 18, 52], [32, 36, 88], [74, 54, 108], [128, 76, 122]] },
  { h: 6.0, c: [[42, 54, 122], [124, 78, 142], [222, 118, 128], [255, 186, 124]] },
  { h: 8.0, c: [[48, 134, 224], [88, 174, 245], [148, 212, 255], [220, 242, 255]] },
  { h: 12.0, c: [[32, 122, 228], [76, 168, 248], [136, 208, 255], [202, 238, 255]] },
  { h: 15.2, c: [[52, 126, 212], [108, 168, 228], [186, 202, 224], [248, 218, 182]] },
  { h: 16.6, c: [[44, 58, 132], [132, 68, 126], [224, 104, 102], [255, 174, 88]] },
  { h: 18.2, c: [[22, 26, 78], [86, 42, 98], [176, 72, 92], [240, 126, 84]] },
  { h: 19.6, c: [[10, 16, 46], [22, 30, 74], [42, 42, 96], [68, 52, 108]] },
  { h: 24.0, c: [[8, 12, 34], [16, 24, 62], [28, 36, 84], [42, 46, 98]] }
]

export function normalizeMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0
  return ((minutes % 1440) + 1440) % 1440
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function lerpRGB(c1: RgbTuple, c2: RgbTuple, t: number): [number, number, number] {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t))
  ]
}

export function getSkyBands(hourInput: number): [number, number, number][] {
  const hour = Math.max(0, Math.min(24, Number.isFinite(hourInput) ? hourInput : 12))
  let k1 = SKY_KEYFRAMES[0]!
  let k2 = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1]!
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i += 1) {
    const cur = SKY_KEYFRAMES[i]!
    const next = SKY_KEYFRAMES[i + 1]!
    if (hour >= cur.h && hour <= next.h) {
      k1 = cur
      k2 = next
      break
    }
  }
  const span = k2.h - k1.h || 1
  const t = Math.max(0, Math.min(1, (hour - k1.h) / span))
  return k1.c.map((col, idx) => lerpRGB(col, k2.c[idx]!, t))
}

// The sunset illustration stays underneath the day and night layers through both transitions.
export function landscapeOfHour(hour: number): { daylight: number; night: number } {
  return {
    daylight: Math.max(0, Math.min(1, hour - 6.7, 16.1 - hour)),
    night: Math.max(0, Math.min(1, Math.max(5.7 - hour, hour - 18.1)))
  }
}

export function skyModeOfHour(hour: number): SkyMode {
  if (hour >= 7.2 && hour < 15.6) return 'day'
  if ((hour >= 5.2 && hour < 7.2) || (hour >= 15.6 && hour < 18.6)) return 'dusk'
  return 'night'
}

export function skyPhaseLabelOfHour(hour: number): string {
  const mode = skyModeOfHour(hour)
  if (mode === 'day') {
    return hour < 11 ? '清晨晴空 · 拖拽日晷' : '正午晴空 · 拖拽日晷'
  }
  if (mode === 'dusk') {
    return hour < 12 ? '黎明粉紫 · 拖拽日晷' : '金橘晚霞 · 拖拽日晷'
  }
  return '像素星夜 · 拖拽日晷'
}

export function greetingOfMinutes(minutesInput: number): string {
  const minutes = normalizeMinutes(minutesInput)
  const hour = minutes / 60
  if (hour < 5) return '凌晨好'
  if (hour < 11) return '早上好'
  if (hour < 13.5) return '中午好'
  if (hour < 17.5) return '下午好'
  if (hour < 19.5) return '傍晚好'
  return '晚上好'
}

export function formatMinutesClock(minutesInput: number): string {
  const minutes = normalizeMinutes(minutesInput)
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0')
  const mm = String(Math.floor(minutes % 60)).padStart(2, '0')
  return `${hh}:${mm}`
}
