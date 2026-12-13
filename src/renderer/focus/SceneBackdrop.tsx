import React, { useEffect, useRef, useState } from 'react'
import type { UiStyle } from '../stores/preferences-store'
import { scenes, type FocusScene } from './scenes'
import { drawCompanion } from './companion'
import { drawPlanet } from './planet'
import { drawScene } from './scene-effects'

interface BackdropProps {
  scene: FocusScene
  activity: FocusScene
  style: UiStyle
  motion: number
  progress: number
  playing: boolean
}

export default function SceneBackdrop({ scene, activity, style, motion, progress, playing }: BackdropProps): React.ReactElement {
  const effects = useRef<HTMLCanvasElement>(null)
  const background = useRef<HTMLCanvasElement>(null)
  const character = useRef<HTMLCanvasElement>(null)
  const time = useRef(0)
  const fraction = useRef(progress)
  const [loaded, setLoaded] = useState<FocusScene>()
  const pixel = style === 'pixel16'
  const nebula = style === 'nebula'
  const ready = loaded === scene

  useEffect(() => { fraction.current = progress }, [progress])

  useEffect(() => {
    if (!ready) return
    const ctx = effects.current?.getContext('2d')
    if (!ctx) return
    const actor = character.current?.getContext('2d')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const interval = 1000 / (pixel ? 12 : 20)
    let frame: number | undefined

    function paint(): void {
      if (!ctx) return
      drawScene(ctx, scene, time.current, fraction.current, nebula)
      if (!actor) return
      actor.clearRect(0, 0, actor.canvas.width, actor.canvas.height)
      actor.save()
      if (pixel) {
        actor.translate(44, 64)
        actor.scale(-1, 1)
        drawCompanion(actor, activity, time.current, fraction.current)
      } else {
        actor.translate(300, 230)
        actor.scale(2, 2)
        drawPlanet(actor, scene, time.current, fraction.current)
      }
      actor.restore()
    }

    function sync(): void {
      window.clearInterval(frame)
      if (document.hidden) return
      paint()
      if (!playing || reduced.matches || !motion) return
      let previous = performance.now()
      frame = window.setInterval(() => {
        const now = performance.now()
        time.current += Math.min(now - previous, 200) * (motion / 55) / 1000
        previous = now
        paint()
      }, interval)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    reduced.addEventListener('change', sync)
    return () => {
      window.clearInterval(frame)
      document.removeEventListener('visibilitychange', sync)
      reduced.removeEventListener('change', sync)
    }
  }, [ready, scene, activity, pixel, nebula, playing, motion])

  return (
    <>
      <div className="focus-landscape">
        <img className="focus-art" alt="" src={scenes[scene].image} onLoad={event => {
          const canvas = background.current
          if (canvas) {
            // Quantise the painting once per load, never in the animation loop.
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            if (ctx) {
              ctx.drawImage(event.currentTarget, 0, 0, canvas.width, canvas.height)
              const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
              for (let i = 0; i < pixels.data.length; i += 4) {
                for (let c = 0; c < 3; c++) pixels.data[i + c] = Math.round(pixels.data[i + c] / 17) * 17
              }
              ctx.putImageData(pixels, 0, 0)
            }
          }
          setLoaded(scene)
        }} />
        {pixel && <canvas className="focus-pixel-art" ref={background} width={418} height={235} />}
        {nebula && <div className="focus-cosmos" />}
        <canvas ref={effects} className="focus-effects" width={pixel ? 418 : 1254} height={pixel ? 235 : 706} />
      </div>
      {pixel && <canvas ref={character} className="focus-companion" width={88} height={64} />}
      {nebula && <canvas ref={character} className="focus-planet" width={600} height={460} />}
    </>
  )
}
