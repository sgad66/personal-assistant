import React, { useEffect, useRef, useState } from 'react'
import Mascot, { type MascotMood } from '../Mascot'

interface ZenMascotPetProps {
  readonly sleepy: boolean
  readonly focusTitle?: string
  readonly todayCount: number
  readonly onChat: () => void
}

type PetReaction = 'boing' | 'wiggle' | 'hop'

interface PetParticle {
  readonly id: number
  readonly glyph: string
  readonly offsetX: number
  readonly delayMs: number
}

const LOVE_LINES: readonly string[] = [
  '嘿嘿，最喜欢被你摸头啦 ♥',
  '贴贴~ 充电满格，随时叫我帮忙 ♥',
  '被摸得脸红啦，今天也会好好陪着你'
]

export default function ZenMascotPet({
  sleepy,
  focusTitle,
  todayCount,
  onChat
}: ZenMascotPetProps): React.ReactElement {
  const [overrideMood, setOverrideMood] = useState<MascotMood | null>(null)
  const [reaction, setReaction] = useState<PetReaction | null>(null)
  const [bubble, setBubble] = useState<string | null>(null)
  const [particles, setParticles] = useState<readonly PetParticle[]>([])

  const btnRef = useRef<HTMLButtonElement | null>(null)
  const comboRef = useRef(0)
  const lastTapRef = useRef(0)
  const lineIdxRef = useRef(0)
  const loveIdxRef = useRef(0)
  const particleIdRef = useRef(0)
  const hoverBubbleRef = useRef(false)

  const moodTimerRef = useRef<number | null>(null)
  const bubbleTimerRef = useRef<number | null>(null)
  const reactionTimerRef = useRef<number | null>(null)
  const particleTimersRef = useRef<Set<number>>(new Set())

  const effectiveMood: MascotMood = overrideMood ?? (sleepy ? 'sleepy' : 'happy')

  const clearTimer = (ref: React.MutableRefObject<number | null>): void => {
    if (ref.current !== null) {
      window.clearTimeout(ref.current)
      ref.current = null
    }
  }

  const clearBubbleTimer = (): void => {
    clearTimer(bubbleTimerRef)
  }

  const scheduleBubbleHide = (delayMs: number): void => {
    clearBubbleTimer()
    bubbleTimerRef.current = window.setTimeout(() => {
      bubbleTimerRef.current = null
      if (!hoverBubbleRef.current) {
        setBubble(null)
      }
    }, delayMs)
  }

  useEffect(() => {
    return () => {
      clearTimer(moodTimerRef)
      clearTimer(bubbleTimerRef)
      clearTimer(reactionTimerRef)
      for (const id of particleTimersRef.current) {
        window.clearTimeout(id)
      }
      particleTimersRef.current.clear()
    }
  }, [])

  const spawnParticles = (glyphs: readonly string[]): void => {
    const spread = glyphs.length === 1 ? [0] : [-13, 12, -2]
    const created: PetParticle[] = glyphs.map((glyph, index) => {
      particleIdRef.current += 1
      return {
        id: particleIdRef.current,
        glyph,
        offsetX: spread[index % spread.length] ?? 0,
        delayMs: index * 70
      }
    })
    const ids = new Set(created.map((item) => item.id))
    setParticles((prev) => [...prev.slice(-6), ...created])

    const timerId = window.setTimeout(() => {
      particleTimersRef.current.delete(timerId)
      setParticles((prev) => prev.filter((item) => !ids.has(item.id)))
    }, 950)
    particleTimersRef.current.add(timerId)
  }

  const triggerReaction = (next: PetReaction): void => {
    const el = btnRef.current
    if (el) {
      el.classList.remove('is-boing', 'is-wiggle', 'is-hop')
      void el.offsetWidth
      el.classList.add(`is-${next}`)
    }
    setReaction(next)
    clearTimer(reactionTimerRef)
    reactionTimerRef.current = window.setTimeout(() => {
      reactionTimerRef.current = null
      setReaction(null)
    }, 560)
  }

  const nextContextualLine = (): string => {
    const pool: string[] = []
    if (focusTitle) {
      pool.push(`别忘了「${focusTitle}」，我会提前叫你`)
    }
    if (todayCount === 0) {
      pool.push('今天很清爽，摸摸我充个电~')
      pool.push('有想做的事，放进下面输入框就行')
    } else {
      pool.push(`今日有 ${todayCount} 项安排，一项一项来就好`)
    }
    pool.push('我在呢！摸摸头，今天也要顺顺利利')
    pool.push('深呼吸一下，不着急慢慢来')

    const text = pool[lineIdxRef.current % pool.length]!
    lineIdxRef.current += 1
    return text
  }

  const handlePoke = (): void => {
    const now = Date.now()
    if (now - lastTapRef.current <= 3_500) {
      comboRef.current += 1
    } else {
      comboRef.current = 1
    }
    lastTapRef.current = now

    let nextMood: MascotMood
    let nextReaction: PetReaction
    let nextGlyphs: readonly string[]
    let nextText: string
    let moodResetMs: number

    if (sleepy && overrideMood === null) {
      nextMood = 'surprised'
      nextReaction = 'hop'
      nextGlyphs = ['✦']
      nextText = '唔…被你戳醒啦，夜深了早点休息呀'
      moodResetMs = 4_200
    } else if (comboRef.current >= 3) {
      nextMood = 'love'
      nextReaction = 'boing'
      nextGlyphs = ['♥', '♥', '✦']
      nextText = LOVE_LINES[loveIdxRef.current % LOVE_LINES.length]!
      loveIdxRef.current += 1
      moodResetMs = 3_600
    } else {
      const useThinking = overrideMood === 'happy'
      nextMood = useThinking ? 'thinking' : 'happy'
      nextReaction = useThinking ? 'wiggle' : 'boing'
      nextGlyphs = useThinking ? ['♪'] : ['✦']
      nextText = nextContextualLine()
      moodResetMs = 3_200
    }

    setOverrideMood(nextMood)
    setBubble(nextText)
    triggerReaction(nextReaction)
    spawnParticles(nextGlyphs)

    clearTimer(moodTimerRef)
    moodTimerRef.current = window.setTimeout(() => {
      moodTimerRef.current = null
      setOverrideMood(null)
    }, moodResetMs)

    if (!hoverBubbleRef.current) {
      scheduleBubbleHide(3_800)
    }
  }

  return (
    <div className="zen-pet-wrap">
      <button
        ref={btnRef}
        type="button"
        className={`zen-mascot-btn ${reaction ? `is-${reaction}` : ''}`.trim()}
        onClick={handlePoke}
        title="摸摸团子"
        aria-label="摸摸团子互动"
      >
        <Mascot mood={effectiveMood} size={42} />
        <span className="zen-pet-particles" aria-hidden="true">
          {particles.map((particle) => (
            <span
              key={particle.id}
              className="zen-pet-particle"
              style={
                {
                  '--pet-dx': `${particle.offsetX}px`,
                  animationDelay: `${particle.delayMs}ms`
                } as React.CSSProperties
              }
            >
              {particle.glyph}
            </span>
          ))}
        </span>
      </button>

      {bubble && (
        <div
          className="zen-pet-bubble"
          role="status"
          aria-live="polite"
          onMouseEnter={() => {
            hoverBubbleRef.current = true
            clearBubbleTimer()
          }}
          onMouseLeave={() => {
            hoverBubbleRef.current = false
            scheduleBubbleHide(1_400)
          }}
        >
          <span className="zen-pet-bubble-text">{bubble}</span>
          <button
            type="button"
            className="zen-pet-chat-link"
            onClick={(event) => {
              event.stopPropagation()
              onChat()
            }}
          >
            聊聊 →
          </button>
        </div>
      )}
    </div>
  )
}
