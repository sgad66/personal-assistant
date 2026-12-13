import { expect, it } from 'vitest'
import { drawCompanion } from '@renderer/focus/companion'
import { gait } from '@renderer/focus/gait'
import { gesture, restAfter } from '@renderer/focus/gesture'
import type { FocusScene } from '@renderer/focus/scenes'

const activities = ['library', 'code', 'study', 'trail', 'cafe', 'studio'] as const

// Compare visible pixels, including occlusion, without depending on native canvas bindings.
function raster(activity: FocusScene, time: number, progress: number, finish = 0): string[] {
  const pixels = Array<string>(88 * 64).fill('.')
  const canvas = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      if (![x, y, w, h].every(Number.isInteger) || x < -44 || y < -64 || x + w > 44 || y + h > 0 || !this.fillStyle) {
        throw new Error(`Invalid sprite rectangle at ${x},${y} of size ${w} × ${h}`)
      }
      for (let row = 0; row < h; row++) {
        const offset = (y + 64 + row) * 88 + x + 44
        pixels.fill(this.fillStyle, offset, offset + w)
      }
    }
  }
  drawCompanion(canvas as unknown as CanvasRenderingContext2D, activity, time, progress, gesture(activity, time, .27, finish))
  return pixels
}

function render(activity: FocusScene, time: number, progress: number): string {
  return raster(activity, time, progress).join('')
}

it('assigns a distinct activity to every scene', () => {
  expect(new Set(activities.map(activity => render(activity, 0, 0))).size).toBe(activities.length)
})

for (const activity of activities) {
  it(`animates ${activity} deterministically from supplied time and progress within the tile`, () => {
    const start = render(activity, 0, 0)
    const cycle = Array.from({ length: 150 }, (_, i) => render(activity, i / 10, 0))
    expect(new Set(cycle).size).toBeGreaterThan(1)
    expect(render(activity, 0, 1)).not.toBe(start)
    expect(render(activity, 0, 0)).toBe(start)
    for (let i = 0; i <= 60; i++) raster(activity, 6, 1, i * restAfter / 60)
  })
}

it('alternates support and flight without heel drift in the pixel tile', () => {
  for (let i = 0; i < 80; i++) {
    const t = i / 60
    const step = gait(gesture('trail', t))
    const pixels = raster('trail', t, 0)
    for (const foot of [step.left, step.right]) {
      const floor = pixels[63 * 88 + 40 + foot.side * 5]
      if (!foot.lift) expect(floor).not.toBe('.')
      if (foot.lift > .1) expect(floor).toBe('.')
    }
  }
})

it('puts the pixel fingers over the turning edge, with the pencil below the book', () => {
  for (let i = 0; i <= 42; i++) {
    const t = 4 + i / 10
    const theta = Math.PI * gesture('library', t).leaf
    const edgeX = 52 + Math.round(Math.cos(theta) * 11)
    const edgeY = 33 - Math.round(Math.sin(theta) * 12)
    const pixels = raster('library', t, .48)
    expect(pixels[edgeY * 88 + edgeX]).toBe('#ffbc7f')
    expect(pixels[43 * 88 + 63]).toBe('#337e75')
  }
})

it('leaves the cup on the table and the brush on the ledge during and after the stretch', () => {
  for (const finish of [1.45, 2.9, 3.9, restAfter]) {
    expect(raster('code', 6, 1, finish)[36 * 88 + 67]).toBe('#43b5c2')
    expect(raster('studio', 6, 1, finish)[39 * 88 + 65]).toBe('#4f9c86')
  }
})
