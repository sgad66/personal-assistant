// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gesture, pixelSeed } from '@renderer/focus/gesture'
import { drawPixelScene } from '@renderer/focus/pixel-scene'
import { usePixelVideo } from '@renderer/focus/pixel-video'
import type { FocusScene } from '@renderer/focus/scenes'

let root: Root
let players: ReturnType<typeof usePixelVideo>
const reduced = Object.assign(new EventTarget(), { matches: false })
type Props = { activity?: FocusScene; phase: 'preview' | 'running' | 'paused' | 'complete'; motion: number }

function Probe({ activity, phase, motion }: Props) {
  players = usePixelVideo(activity, phase, motion)
  return null
}

function render(activity?: FocusScene, phase: Props['phase'] = 'preview', motion = 55) {
  act(() => root.render(createElement(Probe, { activity, phase, motion })))
  return players.actor.current
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  reduced.matches = false
  vi.stubGlobal('matchMedia', () => reduced)
  const playing = new WeakSet<HTMLMediaElement>()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    playing.add(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    playing.delete(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
    return !playing.has(this)
  })
  root = createRoot(document.createElement('div'))
})

afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['library', 'study', 'cafe', 'studio', 'code', 'trail'] as const)('plays the local %s tile and only stretches indoors', activity => {
  const tile = render(activity)!
  expect(tile.src).toContain('/loops/pixel16/' + activity + '.webm')
  expect(tile).toMatchObject({ muted: true, loop: true, paused: false, playsInline: true })
  expect(players.stretch.current).toBeNull()
  render(activity, 'complete')
  expect(tile.paused).toBe(true)
  if (activity === 'trail') expect(players.stretch.current).toBeNull()
  else {
    expect(players.stretch.current?.src).toContain('/loops/pixel16/' + activity + '-finish.webm')
    expect(players.stretch.current).toMatchObject({ muted: true, loop: false, paused: false })
  }
  expect(render()).toBeNull()
  expect(players.stretch.current).toBeNull()
})

it('holds the same frame across pause, motion changes, reduced motion and backgrounding', () => {
  const tile = render('cafe')!
  tile.currentTime = 5.3
  expect(render('cafe', 'paused')?.paused).toBe(true)
  expect(render('cafe', 'running', 0)?.paused).toBe(true)
  reduced.matches = true
  expect(render('cafe', 'running')?.paused).toBe(true)
  reduced.matches = false
  reduced.dispatchEvent(new Event('change'))
  expect(tile.paused).toBe(false)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(players.actor.current).toBe(tile)
  expect(tile).toMatchObject({ currentTime: 5.3, paused: true })
})

it('composites a portable tile at room coordinates, with a pose bridge and a decode fallback', () => {
  const tile = render('code')!
  const image = document.createElement('img')
  const drawImage = vi.fn()
  const fillRect = vi.fn()
  const ctx = {
    drawImage, fillRect, translate: vi.fn(), save() {}, restore() {},
    createRadialGradient: () => ({ addColorStop() {} })
  }
  const draw = (finish: number) => {
    drawImage.mockClear()
    fillRect.mockClear()
    drawPixelScene(ctx as unknown as CanvasRenderingContext2D, image, 'study', 'code', 6, .5,
      gesture('code', 6, pixelSeed, finish), tile, players.stretch.current)
  }
  draw(0)
  const fallback = fillRect.mock.calls.length
  expect(drawImage).toHaveBeenCalledTimes(1)
  Object.defineProperty(tile, 'readyState', { value: 4 })
  draw(0)
  expect(ctx.translate).toHaveBeenCalledWith(68, 209)
  expect(drawImage).toHaveBeenLastCalledWith(tile, -44, -64, 88, 64)
  expect(fillRect.mock.calls.length).toBeLessThan(fallback)
  render('code', 'complete')
  const stretch = players.stretch.current!
  Object.defineProperty(stretch, 'readyState', { value: 4 })
  stretch.currentTime = .45
  draw(.45)
  expect(drawImage).toHaveBeenCalledTimes(1)
  stretch.currentTime = 2.9
  draw(2.9)
  expect(drawImage).toHaveBeenLastCalledWith(stretch, -44, -64, 88, 64)
  Object.defineProperty(stretch, 'error', { value: new Error('decode failed') })
  draw(2.9)
  expect(drawImage).toHaveBeenCalledTimes(1)
})
