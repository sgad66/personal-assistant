import { describe, expect, it } from 'vitest'
import {
  formatMinutesClock,
  getSkyBands,
  greetingOfMinutes,
  landscapeOfHour,
  normalizeMinutes,
  skyModeOfHour,
  skyPhaseLabelOfHour
} from '@renderer/pixel/sky-math'

describe('16-bit 像素天空与昼夜计算', () => {
  it('规范化任意分钟数为 0..1439 区间', () => {
    expect(normalizeMinutes(0)).toBe(0)
    expect(normalizeMinutes(1440)).toBe(0)
    expect(normalizeMinutes(-30)).toBe(1410)
    expect(normalizeMinutes(Number.NaN)).toBe(0)
  })

  it('按小时返回 4 条天空色带并在白昼/黄昏/黑夜正确切换主题', () => {
    const noonBands = getSkyBands(12)
    expect(noonBands).toHaveLength(4)
    expect(noonBands[0]).toEqual([32, 122, 228])

    expect(skyModeOfHour(12)).toBe('day')
    expect(skyModeOfHour(6)).toBe('dusk')
    expect(skyModeOfHour(17.5)).toBe('dusk')
    expect(skyModeOfHour(22)).toBe('night')
    expect(skyModeOfHour(2)).toBe('night')
  })

  it('前半夜和后半夜都显示夜景，在晨昏时渐变', () => {
    expect(landscapeOfHour(2)).toEqual({ daylight: 0, night: 1 })
    expect(landscapeOfHour(12)).toEqual({ daylight: 1, night: 0 })
    expect(landscapeOfHour(17)).toEqual({ daylight: 0, night: 0 })
    expect(landscapeOfHour(22)).toEqual({ daylight: 0, night: 1 })
    expect(landscapeOfHour(5.2).night).toBeCloseTo(0.5)
    expect(landscapeOfHour(18.6).night).toBeCloseTo(0.5)
    expect(landscapeOfHour(7.2).daylight).toBeCloseTo(0.5)
    expect(landscapeOfHour(15.6).daylight).toBeCloseTo(0.5)
  })

  it('生成匹配时段的阶段文案、问候语与像素时钟文本', () => {
    expect(skyPhaseLabelOfHour(9)).toContain('清晨晴空')
    expect(skyPhaseLabelOfHour(17.5)).toContain('金橘晚霞')
    expect(skyPhaseLabelOfHour(23)).toContain('像素星夜')

    expect(greetingOfMinutes(9 * 60)).toBe('早上好')
    expect(greetingOfMinutes(12 * 60 + 30)).toBe('中午好')
    expect(greetingOfMinutes(16 * 60)).toBe('下午好')
    expect(greetingOfMinutes(18 * 60 + 30)).toBe('傍晚好')
    expect(greetingOfMinutes(22 * 60)).toBe('晚上好')

    expect(formatMinutesClock(9 * 60 + 5)).toBe('09:05')
    expect(formatMinutesClock(-1)).toBe('23:59')
  })
})
