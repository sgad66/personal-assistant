import { useEffect, useRef } from 'react'
import type { FocusTimer } from '@shared/focus-timer'
import type { FocusScene } from './scenes'

const films = import.meta.glob<string>('../assets/focus/loops/pixel16/*.webm', {
  eager: true, import: 'default'
})

// Only the 88 × 64 character tile is filmed. Keeping the player offscreen
// lets the same action sit on each room's floor, behind its foreground light.
function useTile(src: string | undefined, rate: number, loop: boolean) {
  const ref = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    if (!src) return
    const video = document.createElement('video')
    video.preload = 'none'
    video.muted = true
    video.playsInline = true
    video.loop = loop
    video.src = src
    ref.current = video
    return () => {
      ref.current = null
      video.pause()
      video.removeAttribute('src')
    }
  }, [src, loop])

  useEffect(() => {
    const video = ref.current
    if (!video || !rate) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let active = true
    video.playbackRate = rate
    const sync = (): void => {
      if (document.hidden || reduced.matches) {
        video.pause()
      } else if (!video.ended) {
        void video.play().catch(error => {
          if (active && error.name !== 'AbortError') ref.current = null
        })
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    reduced.addEventListener('change', sync)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', sync)
      reduced.removeEventListener('change', sync)
      video.pause()
    }
  }, [src, rate])

  return ref
}

export function usePixelVideo(activity: FocusScene | undefined, phase: FocusTimer['phase'] | 'preview', motion: number) {
  const path = '../assets/focus/loops/pixel16/' + activity
  const rate = motion <= 55 ? .8 + .2 * motion / 55 : 1 + .2 * (motion - 55) / 45
  const working = phase === 'preview' || phase === 'running'
  const actor = useTile(films[path + '.webm'], working && motion ? rate : 0, true)
  const stretch = useTile(phase === 'complete' ? films[path + '-finish.webm'] : undefined, motion ? 1 : 0, false)
  return { actor, stretch }
}
