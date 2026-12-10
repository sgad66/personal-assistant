import React, { useEffect, useRef, useState } from 'react'

interface VoicePlayerProps {
  readonly url: string
  readonly durationMs?: number
  readonly compact?: boolean
  readonly tone?: 'user' | 'assistant' | 'attachment'
}

const WAVE_HEIGHTS = [38, 68, 48, 86, 62, 95, 52, 78, 42, 88, 66, 50, 82, 58, 74, 44, 66, 40] as const

let activeAudioElement: HTMLAudioElement | null = null

function formatSec(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function VoicePlayer({
  url,
  durationMs,
  compact = false,
  tone = 'user'
}: VoicePlayerProps): React.ReactElement {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const waveRef = useRef<HTMLDivElement | null>(null)
  const fallbackSec = durationMs ? Math.max(1, Math.round(durationMs / 1000)) : 0

  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(fallbackSec)

  useEffect(() => {
    setDuration(durationMs ? Math.max(1, Math.round(durationMs / 1000)) : 0)
    setCurrentTime(0)
    setPlaying(false)
  }, [url, durationMs])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const onLoaded = (): void => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration)
      }
    }
    const onTime = (): void => setCurrentTime(audio.currentTime || 0)
    const onEnded = (): void => {
      setPlaying(false)
      setCurrentTime(0)
      if (activeAudioElement === audio) activeAudioElement = null
    }
    const onPause = (): void => setPlaying(false)
    const onPlay = (): void => setPlaying(true)

    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('durationchange', onLoaded)
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('play', onPlay)
    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('durationchange', onLoaded)
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('play', onPlay)
      if (activeAudioElement === audio) activeAudioElement = null
    }
  }, [url])

  const togglePlay = async (): Promise<void> => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      if (activeAudioElement && activeAudioElement !== audio) {
        activeAudioElement.pause()
      }
      activeAudioElement = audio
      try {
        await audio.play()
      } catch {
        setPlaying(false)
      }
    } else {
      audio.pause()
    }
  }

  const seekByClientX = (clientX: number): void => {
    const wave = waveRef.current
    const audio = audioRef.current
    const total = Number.isFinite(audio?.duration) && (audio?.duration ?? 0) > 0 ? audio!.duration : duration
    if (!wave || !audio || !total || total <= 0) return
    const rect = wave.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    audio.currentTime = ratio * total
    setCurrentTime(audio.currentTime)
  }

  const effectiveDuration = duration > 0 ? duration : fallbackSec
  const progress = effectiveDuration > 0 ? Math.max(0, Math.min(1, currentTime / effectiveDuration)) : 0
  const barCount = compact ? 12 : WAVE_HEIGHTS.length
  const bars = WAVE_HEIGHTS.slice(0, barCount)
  const timeText =
    playing || currentTime > 0.15
      ? `${formatSec(currentTime)} / ${formatSec(effectiveDuration)}`
      : formatSec(effectiveDuration)

  return (
    <div
      className={`voice-player is-${tone} ${compact ? 'is-compact' : ''} ${playing ? 'is-playing' : ''}`}
      role="group"
      aria-label={`语音消息 ${effectiveDuration > 0 ? `${Math.round(effectiveDuration)}秒` : ''}`}
    >
      <audio ref={audioRef} preload="metadata" src={url} />
      <button
        type="button"
        className="voice-play-btn"
        onClick={() => void togglePlay()}
        aria-label={playing ? '暂停语音' : '播放语音'}
        title={playing ? '暂停' : '播放'}
      >
        {playing ? (
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <rect x="2.5" y="2" width="2.4" height="8" fill="currentColor" />
            <rect x="7.1" y="2" width="2.4" height="8" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <polygon points="3,2 10.5,6 3,10" fill="currentColor" />
          </svg>
        )}
      </button>

      <div
        ref={waveRef}
        className="voice-wave"
        role="slider"
        tabIndex={0}
        aria-label="语音播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.max(1, Math.round(effectiveDuration))}
        aria-valuenow={Math.round(currentTime)}
        onClick={(e) => seekByClientX(e.clientX)}
        onKeyDown={(e) => {
          const audio = audioRef.current
          if (!audio || effectiveDuration <= 0) return
          if (e.key === 'ArrowRight') {
            e.preventDefault()
            audio.currentTime = Math.min(effectiveDuration, audio.currentTime + 2)
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault()
            audio.currentTime = Math.max(0, audio.currentTime - 2)
          }
        }}
      >
        {bars.map((heightPct, idx) => {
          const barThreshold = (idx + 0.5) / bars.length
          const isPlayed = progress > 0 && barThreshold <= progress
          return (
            <i
              key={idx}
              className={`voice-bar ${isPlayed ? 'is-played' : ''}`}
              style={{ height: `${heightPct}%`, animationDelay: `${(idx % 5) * 90}ms` }}
            />
          )
        })}
      </div>

      <span className="voice-time">{timeText}</span>
    </div>
  )
}
