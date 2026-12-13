import { expect, it } from 'vitest'
import { gesture, restAfter } from '@renderer/focus/gesture'
import { projectedElbow } from '@renderer/focus/reader'
import { gait } from '@renderer/focus/gait'
import { trailPosition } from '@renderer/focus/runner'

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

it.each(['library', 'code', 'study', 'trail', 'cafe', 'studio'] as const)('sets work aside, stretches and comes to rest in %s', scene => {
  const stretch = gesture(scene, 6, .33, 2.9)
  expect(stretch).toMatchObject({ stretch: 1, settle: 1, write: 0, cup: 0, grip: 0, reach: 0 })
  const rest = gesture(scene, 6, .33, restAfter)
  expect(rest).toMatchObject({ stretch: 0, settle: 1, write: 0, cup: 0, grip: 0, reach: 0 })
  expect(gesture(scene, 6, .33, restAfter + 100)).toEqual(rest)
})

it('bends the elbow continuously as the wrist crosses the shoulder line', () => {
  for (const far of [true, false]) {
    const shoulder = { x: 175, y: 706 }
    const elbows = [-.01, 0, .01].map(dy => projectedElbow(shoulder, { x: 350, y: 706 + dy },
      gesture('library', 2), far, false))
    expect(Math.hypot(elbows[2].x - elbows[0].x, elbows[2].y - elbows[0].y)).toBeLessThan(.2)
  }
})

it('transfers weight between alternating footfalls and pumps the opposite arm', () => {
  const sample = (phase: number, finish = 0) => gait({
    ...gesture('trail', 1, 0, finish), stride: phase * 2 * Math.PI
  })
  let airborne = 0
  let last = sample(0)
  for (let i = 1; i <= 240; i++) {
    const pose = sample(i / 240)
    if (pose.left.lift > 0 && pose.right.lift > 0) airborne++
    expect(pose.left.lift + pose.right.lift).toBeGreaterThan(0)
    expect(pose.left.arm).toBeCloseTo(-pose.right.arm)
    expect(Math.abs(pose.left.lift - last.left.lift)).toBeLessThan(.04)
    expect(Math.abs(pose.right.lift - last.right.lift)).toBeLessThan(.04)
    last = pose
  }
  expect(airborne).toBeGreaterThan(30)
  expect(airborne).toBeLessThan(90)
  expect(sample(.18).left.lift).toBe(0)
  expect(sample(.18).rise).toBeCloseTo(0)
  expect(sample(.8).left.knee).toBe(1)
  expect(sample(.8).right.arm).toBeGreaterThan(.6)
  expect(sample(.8).right.lift).toBe(0)
  const resting = sample(.6, 2.9)
  for (const foot of [resting.left, resting.right]) {
    expect(foot.lift).toBe(0)
    expect(Math.abs(foot.arm)).toBe(0)
  }
})

it.each(['classic', 'pixel16', 'nebula'] as const)('recedes along the %s path, away from the central controls', style => {
  const start = trailPosition(style, 0, 0)
  const end = trailPosition(style, 1500, 1)
  expect(start.x / (style === 'pixel16' ? 418 : 1672)).toBeGreaterThan(.69)
  expect(end.y).toBeLessThan(start.y * .6)
  expect(end.scale).toBeLessThan(.4)
  expect(end).toEqual(trailPosition(style, 50, 1))
  let last = start
  for (let i = 1; i <= 100; i++) {
    const next = trailPosition(style, i, i / 100)
    expect(next.y).toBeLessThan(last.y)
    expect(next.scale).toBeLessThan(last.scale)
    last = next
  }
})
