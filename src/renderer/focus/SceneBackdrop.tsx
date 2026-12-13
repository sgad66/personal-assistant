import React, { useEffect, useRef, useState } from 'react'
import type { FocusTimer } from '@shared/focus-timer'
import type { UiStyle } from '../stores/preferences-store'
import { catalog, type FocusScene } from './scenes'
import { loadArt, type Art } from './companion-art'
import { gesture, restAfter } from './gesture'
import { drawReader } from './reader'
import { drawRunner } from './runner'
import { drawScene } from './scene-effects'
import { drawPixelScene } from './pixel-scene'

interface BackdropProps {
  scene: FocusScene
  activity: FocusScene
  style: UiStyle
  motion: number
  progress: number
  phase: FocusTimer['phase'] | 'preview'
  companion: boolean
}

export default function SceneBackdrop({ scene, activity, style, motion, progress, phase, companion }: BackdropProps): React.ReactElement {
  const plate = useRef<HTMLImageElement>(null)
  const effects = useRef<HTMLCanvasElement>(null)
  const time = useRef(0)
  const finish = useRef(0)
  const fraction = useRef(progress)
  const [seed] = useState(Math.random)
  const [ready, setReady] = useState(false)
  const [art, setArt] = useState<Art>()
  const pixel = style === 'pixel16'
  const nebula = style === 'nebula'
  const needsArt = !pixel && companion

  useEffect(() => { fraction.current = progress }, [progress])

  useEffect(() => {
    if (!needsArt || art) return
    let cancelled = false
    void loadArt(scene, nebula).then(value => {
      if (!cancelled) setArt(value)
    }).catch(() => { /* Keep the scene and timer available if a sheet cannot decode. */ })
    return () => { cancelled = true }
  }, [needsArt, art, scene, nebula])

  useEffect(() => {
    if (!ready) return
    const image = plate.current
    const ctx = effects.current?.getContext('2d')
    if (!ctx || !image) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const complete = phase === 'complete'
    const show = companion && (pixel || !!art)
    let frame = 0
    let timeout = 0
    let fast = false

    const paint = (): void => {
      const t = time.current
      const p = fraction.current
      const pose = show ? gesture(activity, t, seed, finish.current) : undefined
      fast = !!pose && (pose.grip > 0 || pose.cup > 0 || complete || activity === 'trail')
      if (pixel) {
        drawPixelScene(ctx, image, scene, activity, t, p, pose)
        return
      }
      drawScene(ctx, scene, t, p, nebula)
      if (!art || !pose) return
      if (scene === 'trail') drawRunner(ctx, art, nebula, pose, t, p)
      else drawReader(ctx, art, image, scene, nebula, pose, t, p)
    }

    function stop(): void {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timeout)
    }

    function sync(): void {
      stop()
      if (document.hidden) return
      if (complete && (reduced.matches || !motion || !companion)) finish.current = restAfter
      paint()
      if (phase === 'paused' || reduced.matches || !motion || (complete && !show)) return
      let previous = performance.now()
      const tick = (): void => {
        const now = performance.now()
        // Avoid redrawing the whole layer at 120+ Hz on high-refresh displays.
        if (now - previous >= (activity === 'trail' ? 30 : 15)) {
          // Limit jumps during ongoing work. The one-off stretch must still
          // reach its rest pose on time if a busy renderer drops frames.
          const delta = (now - previous) / 1000
          if (complete) finish.current = Math.min(restAfter, finish.current + delta)
          else time.current += Math.min(delta, .2) * (motion / 55)
          previous = now
          paint()
        }
        schedule()
      }
      function schedule(): void {
        if (complete && finish.current >= restAfter) return
        if (!pixel && fast) frame = window.requestAnimationFrame(tick)
        else timeout = window.setTimeout(tick, pixel ? 1000 / 12 : 50)
      }
      schedule()
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    reduced.addEventListener('change', sync)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', sync)
      reduced.removeEventListener('change', sync)
    }
  }, [ready, scene, activity, pixel, nebula, phase, motion, art, companion, seed])

  return (
    <div className="focus-landscape">
      <img className="focus-art" alt="" ref={plate} src={catalog[style][scene].image} onLoad={() => setReady(true)} />
      <canvas ref={effects} className="focus-effects" width={pixel ? 418 : 1254} height={pixel ? 235 : 706} />
    </div>
  )
}
