import { expect, it } from 'vitest'
import { drawPageTurn, pageTurnPhase } from '@renderer/focus/page-turn'
import { drawTrailGrass } from '@renderer/focus/trail-grass'

type Point = [number, number]

// Capture the actual paths without requiring a native canvas in the unit runner.
function trace(draw: (ctx: CanvasRenderingContext2D, t: number) => void, time: number) {
  const roots: Point[] = []
  const tips: Point[] = []
  let edge: Point[] = []
  let sheet: Point[] = []
  const brush = {
    globalAlpha: 1,
    save() {}, restore() {}, clip() {}, translate() {}, closePath() {}, stroke() {},
    setLineDash() {}, ellipse() {}, fillRect() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() { edge = [] },
    moveTo(x: number, y: number) { roots.push([x, y]) },
    lineTo(x: number, y: number) { edge.push([x, y]) },
    quadraticCurveTo(_x: number, _y: number, x: number, y: number) { tips.push([x, y]) },
    fill() { sheet = edge }
  }
  draw(brush as unknown as CanvasRenderingContext2D, time)
  return { sheet, roots, tips }
}

it('keeps both ends of the binding fixed while the leaf lifts, turns and settles', () => {
  const leaves = [4.05, 6.1, 8.15].map(t => trace(drawPageTurn, t).sheet)
  for (const leaf of leaves) {
    expect(leaf[0]).toEqual([308, 835])
    expect(leaf.at(-1)).toEqual([367, 804])
  }
  const [start, middle, end] = leaves.map(leaf => leaf[leaf.length / 2 - 1])
  expect(start[0]).toBeCloseTo(433, 0)
  expect(middle[1]).toBeLessThan(740)
  expect(end[0]).toBeCloseTo(185, 0)
  expect(trace(drawPageTurn, 6.1).sheet).toEqual(leaves[1])
  expect(trace(drawPageTurn, 10).sheet).toHaveLength(0)
  expect(pageTurnPhase(0)).toBe(0)
  expect(pageTurnPhase(25.1)).toBeCloseTo(pageTurnPhase(6.1))
})

it('anchors the grass outside the footpath and rocks while wind moves the tips', () => {
  const still = trace(drawTrailGrass, 0)
  const gust = trace(drawTrailGrass, 1.5)
  expect(still.roots.length).toBeGreaterThan(0)
  expect(gust.roots).toEqual(still.roots)
  expect(gust.tips).not.toEqual(still.tips)
  expect(trace(drawTrailGrass, 1.5)).toEqual(gust)
  // The two areas of trail.webp where the old rows crossed bare ground.
  for (const [x, y] of still.roots) {
    expect(x > 1200 && x < 1410 && y > 817).toBe(false)
    expect(x > 1430 && x < 1550 && y > 710 && y < 820).toBe(false)
  }
})

it.each(['library', 'study', 'atlas'] as const)('puts the fingers on the actual curved %s page edge', id => {
  for (const leaf of [.05, .28, .5, .8, .97]) {
    const finger = { x: 0, y: 0 }
    const { sheet } = trace(ctx => { Object.assign(finger, drawPageTurn(ctx, { leaf }, id)) }, 0)
    const [ax, ay] = sheet[sheet.length / 2 - 1]
    const [bx, by] = sheet[sheet.length / 2]
    const v = .18 + .59 * leaf * leaf * (3 - 2 * leaf)
    const controlY = (ay + by) / 2 + Math.sin(Math.PI * leaf) * 8
    expect(finger.x).toBeCloseTo(ax + (bx - ax) * v)
    expect(finger.y).toBeCloseTo(ay * (1 - v) ** 2 + 2 * controlY * (1 - v) * v + by * v ** 2)
  }
})
