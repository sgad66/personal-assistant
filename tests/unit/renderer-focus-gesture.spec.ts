import { expect, it } from 'vitest'
import { gesture, pixelSeed, restAfter } from '@renderer/focus/gesture'

it('samples repeatable poses at pause, with different pauses, blinks and turn lengths over time', () => {
  const turns = (seed: number) => {
    const starts: number[] = []
    const durations: number[] = []
    let turning = false
    let blinks = 0
    for (let i = 0; i < 2700; i++) {
      const t = i / 20
      const pose = gesture('library', t, seed)
      if (pose.blink > .5) blinks++
      const active = pose.leaf > 0 && pose.leaf < 1
      if (active && !turning) starts.push(i)
      if (!active && turning) durations.push(i - starts[starts.length - 1])
      turning = active
    }
    expect(blinks).toBeGreaterThan(0)
    expect(blinks).toBeLessThan(160)
    expect(starts).toHaveLength(5)
    expect(new Set(durations).size).toBeGreaterThan(1)
    return starts
  }
  expect(turns(.24)).not.toEqual(turns(.7))
  expect(gesture('library', 65.17, .42)).toEqual(gesture('library', 65.17, .42))
})

it.each(['library', 'study'] as const)('holds the turning page with an empty hand in %s, even across the bell', scene => {
  for (const t of [4.03, 5, 6.1, 7.1, 8.17, 38, 41, 62, 65]) {
    for (const finish of [0, .15, .38, .54, .9]) {
      const g = gesture(scene, t, .27, finish)
      if (g.leaf > 0 && g.leaf < 1) expect(g.grip).toBe(1)
      if (g.grip > 0) expect(g.write).toBe(0)
      if (finish >= .54) expect([0, 1]).toContain(g.leaf)
    }
  }
})

it('reaches before lifting a cup, sets it down before letting go, and pauses writing to look out', () => {
  expect(gesture('code', 3.7).reach).toBeGreaterThan(0)
  expect(gesture('code', 3.7).cup).toBe(0)
  expect(gesture('code', 6).cup).toBe(1)
  expect(gesture('code', 6, .5, .76).reach).toBe(1)
  expect(gesture('code', 6, .5, .85).cup).toBe(0)
  expect(gesture('cafe', 6).look).toBe(1)
  expect(gesture('cafe', 6).write).toBe(0)
  expect(gesture('cafe', 9).write).toBe(1)
})

it('frees the writing hand before taking tea, including when the timer ends mid-sip', () => {
  expect(gesture('cafe', 2.6)).toMatchObject({ write: 0, reach: 0 })
  expect(gesture('cafe', 5.3)).toMatchObject({ sip: 1, cup: 1, reach: 1, blink: 1 })
  expect(gesture('cafe', 7.4)).toMatchObject({ cup: 0, write: 0 })
  for (let i = 0; i <= 200; i++) {
    for (const g of [gesture('cafe', i / 20), gesture('cafe', 5.3, .27, i / 100)]) {
      if (g.reach > 0) expect(g.write).toBe(0)
      if (g.cup > 0) expect(g.reach).toBe(1)
      if (g.sip > 0) expect(g.cup).toBe(1)
      if (g.stretch > 0) expect(g.reach).toBe(0)
    }
  }
})

it('taps different keys with the two hands and stops both while taking a drink', () => {
  const strokes = Array.from({ length: 300 }, (_, i) => gesture('code', i / 15, pixelSeed))
  expect(strokes.some(({ tap, farTap }) => tap > .5 && farTap > .5)).toBe(true)
  expect(strokes.some(({ tap, farTap }) => tap < -.5 && farTap > .5)).toBe(true)
  const g = gesture('code', 6)
  expect(Math.abs(g.tap) + Math.abs(g.farTap)).toBe(0)
})

it('leaves unbroken, varied stretches of typing between sips in a full session', () => {
  const starts: number[] = []
  let holding = false
  for (let t = 0; t < 25 * 60; t += .25) {
    const { cup, sip } = gesture('code', t, .27)
    if (!holding && cup > 0) starts.push(t)
    if (sip > 0) expect(cup).toBe(1)
    holding = cup > 0
  }
  const gaps = starts.slice(1).map((start, i) => start - starts[i])
  expect(Math.min(...gaps)).toBeGreaterThan(50)
  expect(new Set(gaps).size).toBeGreaterThan(5)
})

it.each(['library', 'code', 'study', 'cafe', 'studio'] as const)('sets work aside, stretches and comes to rest in %s', scene => {
  const stretch = gesture(scene, 6, .33, 2.9)
  expect(stretch).toMatchObject({ stretch: 1, settle: 1, write: 0, cup: 0, grip: 0, reach: 0 })
  const rest = gesture(scene, 6, .33, restAfter)
  expect(rest).toMatchObject({ stretch: 0, settle: 1, write: 0, cup: 0, grip: 0, reach: 0 })
  expect(gesture(scene, 6, .33, restAfter + 100)).toEqual(rest)
})

it('keeps the tree companion seated through expiry', () => {
  for (const time of [0, 1.2, 60, 1500]) {
    for (const finish of [0, 2.9, restAfter]) {
      expect(gesture('trail', time, .27, finish).stretch).toBe(0)
    }
  }
})
