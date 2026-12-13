import { useEffect, useState } from 'react'
import type { FocusScene } from './scenes'
import type { UiStyle } from '../stores/preferences-store'

// Cutoff and its slow variation (Hz), output gain, and raindrops per second.
const sounds = {
  library: { cutoff: 480, swell: 60, level: .075, drops: 0 },
  code: { cutoff: 3200, swell: 360, level: .052, drops: 28 },
  study: { cutoff: 750, swell: 190, level: .08, drops: 0 },
  trail: { cutoff: 900, swell: 610, level: .095, drops: 0 },
  cafe: { cutoff: 1800, swell: 240, level: .064, drops: 12 },
  studio: { cutoff: 1350, swell: 530, level: .07, drops: 0 }
} satisfies Record<FocusScene, { cutoff: number; swell: number; level: number; drops: number }>

function playScene(context: AudioContext, scene: FocusScene, space: boolean): GainNode {
  const sound = sounds[scene]
  // A slow, low cabin hum in orbit. Leave the rain in the two terrestrial rooms.
  const { cutoff, swell, level, drops } = space
    ? { cutoff: 165 + sound.cutoff * .11, swell: 34, level: .075, drops: 0 }
    : sound
  const rate = 24_000
  const buffer = context.createBuffer(1, 12 * rate, rate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() - .5
  for (let i = 0; i < drops * buffer.duration; i++) {
    const start = Math.floor(Math.random() * samples.length)
    const pitch = 2 * Math.PI * (650 + Math.random() * 1500) / rate
    const volume = .08 + Math.random() * .24
    // Wrap the decaying tail of each soft tap across the loop boundary.
    for (let n = 0; n < .05 * rate; n++) {
      samples[(start + n) % samples.length] += volume * Math.sin(n * pitch) * Math.exp(-n / (.008 * rate))
    }
  }

  const noise = context.createBufferSource()
  noise.buffer = buffer
  noise.loop = true
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = cutoff
  filter.Q.value = -3
  // Keep the filter and its independent slow modulation continuous across loops.
  const breeze = context.createOscillator()
  breeze.frequency.value = .057
  const depth = context.createGain()
  depth.gain.value = swell
  breeze.connect(depth).connect(filter.frequency)
  const output = context.createGain()
  output.gain.value = 0
  output.gain.setTargetAtTime(level, context.currentTime, .16)
  noise.connect(filter).connect(output).connect(context.destination)
  breeze.start()
  noise.start()
  return output
}

export function useFocusAmbience(scene: FocusScene, playing: boolean, style: UiStyle = 'classic'): boolean {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (!playing) return

    let context: AudioContext | undefined
    let output: GainNode | undefined
    let disposed = false
    const close = (): void => { void context?.close().catch(() => undefined) }
    async function start(): Promise<void> {
      try {
        context = new AudioContext()
        await context.resume()
        if (!disposed) output = playScene(context, scene, style === 'nebula')
      } catch {
        if (disposed) return
        disposed = true
        close()
        setFailed(true)
      }
    }
    void start()
    return () => {
      if (disposed) return
      disposed = true
      if (output && context?.state === 'running') {
        output.gain.setTargetAtTime(0, context.currentTime, .015)
        window.setTimeout(close, 100)
      } else close()
    }
  }, [scene, playing, style])
  return playing && failed
}
