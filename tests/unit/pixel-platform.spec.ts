import { describe, expect, it } from 'vitest'
import {
  clampToPlatform,
  findDropSnapPlatform,
  findLandingPlatform,
  footMarginOf,
  isSupportedOnPlatform,
  usableSpanOf,
  type PlatformBounds
} from '../../src/renderer/pixel/platform-math'

interface NamedPlatform extends PlatformBounds {
  readonly id: string
}

const SAMPLE_CARD: NamedPlatform = { id: 'card', left: 20, right: 100, top: 80 }
const NARROW_PILL: NamedPlatform = { id: 'pill', left: 40, right: 46, top: 60 }

describe('pixel platform math', () => {
  it('computes safe foot margin and usable horizontal span', () => {
    expect(footMarginOf(0)).toBe(0)
    expect(footMarginOf(12)).toBe(3)
    expect(footMarginOf(16)).toBe(4)
    expect(footMarginOf(32)).toBe(5)

    expect(usableSpanOf(SAMPLE_CARD, 12)).toEqual({ minX: 23, maxX: 97 })
    expect(usableSpanOf(NARROW_PILL, 12)).toEqual({ minX: 43, maxX: 43 })
  })

  it('clamps horizontal position within usable span and checks vertical + horizontal support', () => {
    expect(clampToPlatform(10, SAMPLE_CARD, 12)).toBe(23)
    expect(clampToPlatform(120, SAMPLE_CARD, 12)).toBe(97)
    expect(clampToPlatform(55, SAMPLE_CARD, 12)).toBe(55)

    expect(isSupportedOnPlatform(55, 80, SAMPLE_CARD, 12)).toBe(true)
    expect(isSupportedOnPlatform(23, 81.5, SAMPLE_CARD, 12)).toBe(true)
    // Off horizontal edge -> unsupported
    expect(isSupportedOnPlatform(10, 80, SAMPLE_CARD, 12)).toBe(false)
    // Mid-air far above/below -> unsupported (prevents mid-air floating)
    expect(isSupportedOnPlatform(55, 70, SAMPLE_CARD, 12)).toBe(false)
    expect(isSupportedOnPlatform(55, 90, SAMPLE_CARD, 12)).toBe(false)
  })

  it('finds the highest crossed platform while falling downward', () => {
    const platforms: readonly NamedPlatform[] = [
      { id: 'lower', left: 10, right: 120, top: 120 },
      { id: 'upper', left: 10, right: 120, top: 90 }
    ]
    const hit = findLandingPlatform(60, 85, 125, 12, platforms)
    expect(hit?.id).toBe('upper')

    // Moving upward does not land on a platform
    expect(findLandingPlatform(60, 95, 85, 12, platforms)).toBeNull()

    // Outside horizontal bounds misses both platforms
    expect(findLandingPlatform(5, 85, 125, 12, platforms)).toBeNull()
  })

  it('snaps dropped animals only to nearby platforms within maxDistY', () => {
    const platforms: readonly NamedPlatform[] = [
      { id: 'chat-composer', left: 30, right: 200, top: 140 },
      { id: 'goal-card', left: 30, right: 110, top: 65 }
    ]
    expect(findDropSnapPlatform(80, 132, 12, platforms, 14)?.id).toBe('chat-composer')
    expect(findDropSnapPlatform(80, 72, 12, platforms, 14)?.id).toBe('goal-card')
    // Mid-air between two platforms (>14px away from both) -> null so animal falls cleanly
    expect(findDropSnapPlatform(80, 102, 12, platforms, 14)).toBeNull()
  })
})
