import React, { useEffect, useRef, useState } from 'react'
import type { FocusTimer } from '@shared/focus-timer'
import type { UiStyle } from '../stores/preferences-store'
import { catalog, type FocusScene } from './scenes'
import { emptySceneVideos, sceneVideos, type SceneVideo } from './scene-videos'
import { gesture, pixelSeed, restAfter } from './gesture'
import { drawScene } from './scene-effects'
import { drawPixelScene } from './pixel-scene'
import { usePixelVideo } from './pixel-video'

interface BackdropProps {
  scene: FocusScene
  activity: FocusScene
  style: UiStyle
  motion: number
  progress: number
  phase: FocusTimer['phase'] | 'preview'
  companion: boolean
}

function videoRate(scene: FocusScene, motion: number): number {
  if (!motion) return 0
  // Keep the natural cadence of hand movements at either end of the slider.
  if (scene !== 'studio') return motion <= 55 ? .8 + .2 * motion / 55 : 1 + .2 * (motion - 55) / 45
  // Both studios have 48 distinct frames per second. Map the slider to
  // 30–60 fps, keeping the default (55) at the original speed.
  const fps = motion <= 55 ? 30 + 18 * motion / 55 : 48 + 12 * (motion - 55) / 45
  return fps / 48
}

export default function SceneBackdrop(props: BackdropProps): React.ReactElement {
  const { style, scene, companion, phase, motion, progress } = props
  const videos = companion ? sceneVideos : emptySceneVideos
  const clip = style === 'pixel16' ? undefined : videos[style][scene]
  return (
    <div className="focus-landscape">
      {clip ? (
        <>
          <Loop key={clip.src} {...clip} phase={phase} rate={videoRate(scene, motion)} />
          <span className="focus-loop-light" style={{ opacity: progress }} />
        </>
      ) : <CanvasScene {...props} />}
    </div>
  )
}

function Loop({ src, poster, phase, rate }: SceneVideo & { phase: BackdropProps['phase']; rate: number }): React.ReactElement {
  const video = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const playing = rate > 0 && (phase === 'preview' || phase === 'running')

  useEffect(() => {
    if (video.current && rate) video.current.playbackRate = rate
  }, [rate])

  useEffect(() => {
    const player = video.current
    if (!player || !playing) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let disposed = false
    const sync = (): void => {
      if (document.hidden || reduced.matches) {
        player.pause()
        return
      }
      // A pause or a scene change can abort an in-flight play() promise.
      void player.play().catch(error => {
        if (!disposed && error.name !== 'AbortError') setFailed(true)
      })
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    reduced.addEventListener('change', sync)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', sync)
      reduced.removeEventListener('change', sync)
      player.pause()
    }
  }, [playing, failed])

  return failed ? <img className="focus-loop-poster" alt="" src={poster} /> : (
    <video className="focus-loop" ref={video} muted loop playsInline preload="none"
      src={src} poster={poster} onError={() => setFailed(true)} />
  )
}

function CanvasScene({ scene, activity, style, motion, progress, phase, companion }: BackdropProps): React.ReactElement {
  const plate = useRef<HTMLImageElement>(null)
  const effects = useRef<HTMLCanvasElement>(null)
  const time = useRef(0)
  const finish = useRef(0)
  const fraction = useRef(progress)
  const [ready, setReady] = useState(false)
  const pixel = style === 'pixel16'
  const nebula = style === 'nebula'
  const show = pixel && companion
  const { actor, stretch } = usePixelVideo(show ? activity : undefined, phase, motion)

  useEffect(() => { fraction.current = progress }, [progress])

  useEffect(() => {
    if (!ready) return
    const image = plate.current
    const ctx = effects.current?.getContext('2d')
    if (!ctx || !image) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const complete = phase === 'complete'
    let timeout = 0

    const paint = (): void => {
      const video = actor.current
      const t = video && video.readyState >= 2 ? video.currentTime : time.current
      const p = fraction.current
      if (pixel) {
        // The fallback sprite and the baked video share the same gesture sequence.
        const pose = show ? gesture(activity, t, pixelSeed, finish.current) : undefined
        drawPixelScene(ctx, image, scene, activity, time.current, p, pose, video, stretch.current)
        return
      }
      drawScene(ctx, scene, t, p, nebula)
    }

    function stop(): void {
      window.clearTimeout(timeout)
    }

    function sync(): void {
      stop()
      if (document.hidden) return
      if (complete && (reduced.matches || !motion || !show)) finish.current = restAfter
      paint()
      if (phase === 'paused' || reduced.matches || !motion || (complete && (!show || scene === 'trail'))) return
      let previous = performance.now()
      const tick = (): void => {
        const now = performance.now()
        // The one-off pixel stretch must finish even if frames arrive late.
        const delta = (now - previous) / 1000
        if (complete) finish.current = Math.min(restAfter, finish.current + delta)
        else time.current += Math.min(delta, .2) * (motion / 55)
        previous = now
        paint()
        schedule()
      }
      function schedule(): void {
        if (complete && finish.current >= restAfter) return
        timeout = window.setTimeout(tick, pixel ? 1000 / 18 : 50)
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
  }, [ready, scene, activity, pixel, nebula, phase, motion, show, actor, stretch])

  return (
    <>
      <img className="focus-art" alt="" ref={plate} src={catalog[style][scene].image} onLoad={() => setReady(true)} />
      <canvas ref={effects} className="focus-effects" width={pixel ? 418 : 1254} height={pixel ? 235 : 706} />
    </>
  )
}
