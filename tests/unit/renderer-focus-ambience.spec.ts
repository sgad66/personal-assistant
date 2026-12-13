// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FocusScene } from '@renderer/focus/scenes'
import { useFocusAmbience } from '@renderer/focus/useFocusAmbience'

function fakeContext() {
  const connect = (node: unknown): unknown => node
  const source = { connect, start: vi.fn(), loop: false }
  const filter = { connect, frequency: { value: 0 }, Q: { value: 0 } }
  const fade = vi.fn()
  return {
    state: 'running', currentTime: 1, source, filter, fade,
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    createBuffer: (_: number, size: number, rate: number) => ({
      getChannelData: () => new Float32Array(size), duration: size / rate
    }),
    createBufferSource: () => source,
    createOscillator: () => ({ connect, frequency: {}, start: vi.fn() }),
    createBiquadFilter: () => filter,
    createGain: () => ({ connect, gain: { setTargetAtTime: fade } })
  }
}

const contexts: ReturnType<typeof fakeContext>[] = []
let host: HTMLDivElement
let root: Root

function Player({ scene, playing }: { scene: FocusScene; playing: boolean }) {
  return useFocusAmbience(scene, playing) ? 'failed' : null
}

async function render(scene: FocusScene, playing: boolean): Promise<void> {
  await act(async () => root.render(createElement(StrictMode, null, createElement(Player, { scene, playing }))))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('AudioContext', function () {
    const context = fakeContext()
    contexts.push(context)
    return context
  })
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  vi.runOnlyPendingTimers()
  contexts.length = 0
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('stays silent until enabled, switches sounds and fades out on pause', async () => {
  await render('library', false)
  expect(contexts).toHaveLength(0)
  await render('library', true)
  await render('library', true)
  expect(contexts).toHaveLength(1)
  const library = contexts[0]
  expect(library.source.start).toHaveBeenCalledOnce()
  expect(library.source.loop).toBe(true)
  await render('code', true)
  const rain = contexts[1]
  expect(rain.source.start).toHaveBeenCalledOnce()
  expect(rain.filter.frequency.value).toBeGreaterThan(library.filter.frequency.value)
  expect(library.fade).toHaveBeenLastCalledWith(0, library.currentTime, expect.any(Number))
  vi.advanceTimersByTime(150)
  expect(library.close).toHaveBeenCalledOnce()
  expect(rain.close).not.toHaveBeenCalled()
  await render('code', false)
  vi.advanceTimersByTime(150)
  expect(rain.close).toHaveBeenCalledOnce()
})

it('discards a pending start on strict mode cleanup and closes the active context on exit', async () => {
  await render('trail', true)
  expect(contexts[0].source.start).not.toHaveBeenCalled()
  expect(contexts[0].close).toHaveBeenCalledOnce()
  expect(contexts[1].source.start).toHaveBeenCalledOnce()
  act(() => root.render(null))
  vi.advanceTimersByTime(150)
  expect(contexts[1].close).toHaveBeenCalledOnce()
})

it('reports a failed resume, releases resources and resets the warning when disabled', async () => {
  await render('study', false)
  const context = fakeContext()
  context.resume.mockRejectedValue(new Error('unavailable'))
  vi.stubGlobal('AudioContext', function () { return context })
  await render('study', true)
  expect(host.textContent).toBe('failed')
  expect(context.source.start).not.toHaveBeenCalled()
  await render('study', false)
  expect(host.textContent).toBe('')
  expect(context.close).toHaveBeenCalledOnce()
})

it('reports missing audio support without interrupting the page', async () => {
  vi.stubGlobal('AudioContext', undefined)
  await render('studio', true)
  expect(host.textContent).toBe('failed')
  await render('studio', false)
  expect(host.textContent).toBe('')
})
