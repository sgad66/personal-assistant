import { describe, expect, it } from 'vitest'
import { DARK_PASTELS, LIGHT_PASTELS, pastelIndexOf, pastelOf } from '@shared/pastel'

describe('马卡龙配色哈希', () => {
  it('同一 ID 多次映射结果完全稳定', () => {
    const ids = ['evt-1', 'evt-2', 'meeting-alpha', '项目周会', 'gym-1900', 'study-2026']
    for (const id of ids) {
      expect(pastelOf(id, 'light')).toEqual(pastelOf(id, 'light'))
      expect(pastelOf(id, 'dark')).toEqual(pastelOf(id, 'dark'))
      expect(pastelIndexOf(id)).toBeGreaterThanOrEqual(0)
      expect(pastelIndexOf(id)).toBeLessThan(6)
    }
  })

  it('返回值严格落在 6 种马卡龙色板中', () => {
    const lightKeys = new Set(LIGHT_PASTELS.map((c) => `${c.bg}|${c.fg}|${c.border}`))
    const darkKeys = new Set(DARK_PASTELS.map((c) => `${c.bg}|${c.fg}|${c.border}`))
    for (let i = 0; i < 100; i += 1) {
      const id = `sample-event-${i}`
      const light = pastelOf(id, 'light')
      const dark = pastelOf(id, 'dark')
      expect(lightKeys.has(`${light.bg}|${light.fg}|${light.border}`)).toBe(true)
      expect(darkKeys.has(`${dark.bg}|${dark.fg}|${dark.border}`)).toBe(true)
    }
  })

  it('输出固定测试 ID 的索引，供安卓端一致性测试校验', () => {
    expect(pastelIndexOf('evt-1')).toBe(0)
    expect(pastelIndexOf('seed-0')).toBe(5)
    expect(pastelIndexOf('seed-1')).toBe(0)
    expect(pastelIndexOf('seed-2')).toBe(1)
    expect(pastelIndexOf('seed-3')).toBe(2)
    expect(pastelIndexOf('seed-4')).toBe(1)
    expect(pastelIndexOf('seed-5')).toBe(2)
    expect(pastelIndexOf('项目周会')).toBe(2)
    const seen = new Set(Array.from({ length: 40 }, (_unused, idx) => pastelIndexOf(`seed-${idx}`)))
    expect(seen.size).toBe(6)
  })
})
