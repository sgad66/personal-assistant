import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  WALKIE_DEMO_SAMPLES,
  decomposeWalkieSpeech,
  type WalkieBubble
} from '@shared/capture/walkie-decomposer'
import { useScheduleStore } from '../../stores/schedule-store'
import { useGoalStore } from '../../stores/goal-store'
import { useMindStore } from '../../stores/mind-store'
import { useMemoryStore } from '../../stores/memory-store'
import { useNavigationStore, type Page } from '../../stores/navigation-store'

type WalkiePhase = 'idle' | 'recording' | 'compose' | 'splitting' | 'flying'

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean
  readonly 0?: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechCtor = new () => SpeechRecognitionLike

interface SpaceWalkieTalkieProps {
  readonly openSignal: number
}

interface FlyOffset {
  readonly dx: number
  readonly dy: number
}

const HOLD_DELAY_MS = 220

function isSpaceBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A'
}

function categoryIcon(category: WalkieBubble['category']): string {
  if (category === 'schedule') return '📅 日程 → 日程表'
  if (category === 'leisure') return '🎮 娱乐 → 今天/焦点'
  return '✅ 待办 → 目标清单'
}

export default function SpaceWalkieTalkie({ openSignal }: SpaceWalkieTalkieProps): React.ReactElement | null {
  const navigate = useNavigationStore((state) => state.navigate)

  const [phase, setPhase] = useState<WalkiePhase>('idle')
  const [transcript, setTranscript] = useState('')
  const [draftText, setDraftText] = useState('')
  const [bubbles, setBubbles] = useState<readonly WalkieBubble[]>([])
  const [flyOffsets, setFlyOffsets] = useState<Record<string, FlyOffset>>({})
  const [eqLevels, setEqLevels] = useState<readonly number[]>([24, 38, 52, 70, 44, 60, 32, 48, 28])
  const [toast, setToast] = useState<string | null>(null)
  const [micNote, setMicNote] = useState<string | null>(null)

  const phaseRef = useRef<WalkiePhase>('idle')
  const transcriptRef = useRef('')
  const holdTimerRef = useRef<number | null>(null)
  const splitTimerRef = useRef<number | null>(null)
  const flyTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const eqFrameRef = useRef<number | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const bubbleElsRef = useRef<Record<string, HTMLDivElement | null>>({})
  const composeInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  const stopAudioSensors = useCallback(() => {
    if (eqFrameRef.current !== null) {
      window.cancelAnimationFrame(eqFrameRef.current)
      eqFrameRef.current = null
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined)
      audioCtxRef.current = null
    }
  }, [])

  const closeAll = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    if (splitTimerRef.current !== null) {
      window.clearTimeout(splitTimerRef.current)
      splitTimerRef.current = null
    }
    if (flyTimerRef.current !== null) {
      window.clearTimeout(flyTimerRef.current)
      flyTimerRef.current = null
    }
    stopAudioSensors()
    setPhase('idle')
    setBubbles([])
    setFlyOffsets({})
    setTranscript('')
    transcriptRef.current = ''
    setMicNote(null)
  }, [stopAudioSensors])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      closeAll()
    }
  }, [closeAll])

  useEffect(() => {
    if (openSignal <= 0) return
    setMicNote('按住键盘空格说话，或直接输入/点下方演示一句拆解 3 气泡')
    setPhase('compose')
  }, [openSignal])

  useEffect(() => {
    if (phase === 'compose') {
      window.setTimeout(() => composeInputRef.current?.focus(), 40)
    }
  }, [phase])

  const showToast = useCallback((text: string) => {
    setToast(text)
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000)
  }, [])

  const commitBubbles = useCallback(async (items: readonly WalkieBubble[]) => {
    const now = Date.now()
    for (const bubble of items) {
      if (bubble.category === 'schedule') {
        const startAt = bubble.startAt ?? now + 60 * 60 * 1000
        const endAt = bubble.endAt && bubble.endAt > startAt ? bubble.endAt : startAt + 60 * 60 * 1000
        await useScheduleStore.getState().createEvent({
          title: bubble.title,
          startAt,
          endAt,
          ...(bubble.location ? { location: bubble.location } : {}),
          note: '来自长按空格对讲机实时拆解'
        })
      } else if (bubble.category === 'leisure') {
        await useMindStore.getState().dropFragment({ text: bubble.title })
        await useMemoryStore.getState().add({ content: `娱乐放松 · ${bubble.title}`, kind: 'habit', pinned: false })
      } else {
        const onceAt = bubble.startAt ?? now + 3 * 60 * 60 * 1000
        await useGoalStore.getState().create({
          title: bubble.title,
          instruction: bubble.title,
          cadence: 'once',
          onceAt
        })
      }
    }
  }, [])

  const pulseDockTargets = useCallback((pages: readonly Page[]) => {
    const unique = Array.from(new Set(pages))
    for (const page of unique) {
      const btn = document.querySelector(`[data-page="${page}"]`)
      if (btn) {
        btn.classList.remove('is-pixel-hit')
        // trigger reflow for repeated pulses
        void (btn as HTMLElement).offsetWidth
        btn.classList.add('is-pixel-hit')
        window.setTimeout(() => btn.classList.remove('is-pixel-hit'), 650)
      }
    }
  }, [])

  const launchBubbles = useCallback(
    (input: string) => {
      const trimmed = input.trim()
      if (!trimmed) return
      stopAudioSensors()
      const decomposition = decomposeWalkieSpeech(trimmed, Date.now())
      if (decomposition.bubbles.length === 0) {
        closeAll()
        return
      }

      setTranscript(trimmed)
      setDraftText('')
      setBubbles(decomposition.bubbles)
      setFlyOffsets({})
      setPhase('splitting')

      if (splitTimerRef.current !== null) window.clearTimeout(splitTimerRef.current)
      if (flyTimerRef.current !== null) window.clearTimeout(flyTimerRef.current)

      splitTimerRef.current = window.setTimeout(() => {
        const computed: Record<string, FlyOffset> = {}
        for (const bubble of decomposition.bubbles) {
          const el = bubbleElsRef.current[bubble.id]
          const targetEl = document.querySelector(`[data-page="${bubble.targetPage}"]`)
          if (el && targetEl) {
            const fromRect = el.getBoundingClientRect()
            const toRect = targetEl.getBoundingClientRect()
            computed[bubble.id] = {
              dx: Math.round(toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2)),
              dy: Math.round(toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2))
            }
          } else {
            computed[bubble.id] = { dx: 0, dy: -260 }
          }
        }
        setFlyOffsets(computed)
        setPhase('flying')
        pulseDockTargets(decomposition.bubbles.map((b) => b.targetPage))
        void commitBubbles(decomposition.bubbles)

        flyTimerRef.current = window.setTimeout(() => {
          const summary = decomposition.bubbles.map((b) => `${b.badge}:${b.title}`).join(' · ')
          setPhase('idle')
          setBubbles([])
          setFlyOffsets({})
          setTranscript('')
          transcriptRef.current = ''
          showToast(`对讲机已拆解 ${decomposition.bubbles.length} 枚气泡飞入各区：${summary}`)
        }, 700)
      }, 950)
    },
    [closeAll, commitBubbles, pulseDockTargets, showToast, stopAudioSensors]
  )

  const beginVoiceHold = useCallback(async () => {
    setPhase('recording')
    setTranscript('')
    transcriptRef.current = ''
    setMicNote(null)

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition

    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor()
        rec.lang = 'zh-CN'
        rec.continuous = true
        rec.interimResults = true
        rec.onresult = (event) => {
          const pieces: string[] = []
          for (let i = 0; i < event.results.length; i += 1) {
            const item = event.results[i]?.[0]?.transcript
            if (item) pieces.push(item)
          }
          const combined = pieces.join('').trim()
          transcriptRef.current = combined
          setTranscript(combined)
        }
        rec.onerror = () => {
          setMicNote('离线环境未启用语音转文字，松开后可直接输入或点演示句')
        }
        rec.start()
        recognitionRef.current = rec
      } catch {
        setMicNote('当前环境不支持语音转写，松开后可直接输入或点演示句')
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (phaseRef.current !== 'recording') {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const ctx = new AudioContext()
      audioCtxRef.current = ctx
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 32
      source.connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)
      const tick = (): void => {
        analyser.getByteFrequencyData(data)
        const bars = Array.from({ length: 9 }, (_v, idx) => {
          const v = data[idx % data.length] ?? 20
          return Math.max(16, Math.min(100, Math.round((v / 255) * 100)))
        })
        setEqLevels(bars)
        eqFrameRef.current = window.requestAnimationFrame(tick)
      }
      eqFrameRef.current = window.requestAnimationFrame(tick)
    } catch {
      const tickSimulated = (): void => {
        setEqLevels(Array.from({ length: 9 }, () => 20 + Math.round(Math.random() * 68)))
        eqFrameRef.current = window.requestAnimationFrame(tickSimulated)
      }
      eqFrameRef.current = window.requestAnimationFrame(tickSimulated)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.repeat) return
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (document.querySelector('[aria-modal="true"]')) return
      if (isSpaceBlockedTarget(event.target) || isSpaceBlockedTarget(document.activeElement)) return
      if (phaseRef.current !== 'idle' && phaseRef.current !== 'compose') return

      event.preventDefault()
      if (holdTimerRef.current !== null) return
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null
        void beginVoiceHold()
      }, HOLD_DELAY_MS)
    }

    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.code !== 'Space') return
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null
        return
      }
      if (phaseRef.current !== 'recording') return
      event.preventDefault()
      stopAudioSensors()
      const spoken = transcriptRef.current.trim()
      if (spoken.length >= 2) {
        launchBubbles(spoken)
      } else {
        setMicNote('松开对讲机 · 未捕获到语音文字，可直接输入或点下方演示一句')
        setPhase('compose')
      }
    }

    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && phaseRef.current !== 'idle') {
        event.preventDefault()
        closeAll()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('keydown', onEscape)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('keydown', onEscape)
    }
  }, [beginVoiceHold, closeAll, launchBubbles, stopAudioSensors])

  return (
    <>
      {phase !== 'idle' && (
        <div className="walkie-layer" role="region" aria-label="长按空格对讲机">
          {bubbles.length > 0 && (
            <div className="walkie-bubble-stage">
              {bubbles.map((bubble) => {
                const offset = flyOffsets[bubble.id]
                const style = offset
                  ? ({
                      '--fly-dx': `${offset.dx}px`,
                      '--fly-dy': `${offset.dy}px`
                    } as React.CSSProperties)
                  : undefined
                return (
                  <div
                    key={bubble.id}
                    ref={(el) => {
                      bubbleElsRef.current[bubble.id] = el
                    }}
                    className={`walkie-bubble is-${bubble.category} ${phase === 'flying' ? 'is-flying' : ''}`}
                    style={style}
                  >
                    <div className="walkie-bubble-head">
                      <span>{categoryIcon(bubble.category)}</span>
                    </div>
                    <div className="walkie-bubble-title">{bubble.title}</div>
                    {bubble.detail && <div className="walkie-bubble-detail">{bubble.detail}</div>}
                  </div>
                )
              })}
            </div>
          )}

          <div className="walkie-hud">
            <div className="walkie-hud-antenna" aria-hidden="true" />
            <div className="walkie-hud-top">
              <div className="walkie-status">
                <span className={`walkie-led ${phase === 'recording' ? '' : 'is-idle'}`} aria-hidden="true" />
                <span>
                  {phase === 'recording'
                    ? 'ON AIR · 松开空格立即拆解 3 气泡'
                    : phase === 'compose'
                      ? '对讲机待命 · 一句话自动拆解日程 / 娱乐 / 待办'
                      : '正在拆解并飞向各区域…'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {phase === 'recording' && (
                  <div className="walkie-eq" aria-hidden="true">
                    {eqLevels.map((lvl, i) => (
                      <span key={i} style={{ height: `${Math.max(18, lvl)}%` }} />
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  className="pixel-close-btn"
                  onClick={closeAll}
                  aria-label="关闭对讲机"
                >
                  ×
                </button>
              </div>
            </div>

            {(transcript || micNote) && (
              <div className="walkie-transcript">{transcript || micNote}</div>
            )}

            {phase === 'compose' && (
              <>
                <form
                  className="walkie-compose-row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    launchBubbles(draftText)
                  }}
                >
                  <input
                    ref={composeInputRef}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="说一句复合安排：例如“明天下午3点开会，晚上打把LOL，顺便拿快递”"
                  />
                  <button type="submit" className="pixel-btn is-confirm" disabled={!draftText.trim()}>
                    发射拆解
                  </button>
                </form>

                <div className="walkie-demo-row">
                  <button
                    type="button"
                    className="walkie-demo-btn"
                    onClick={() => launchBubbles(WALKIE_DEMO_SAMPLES[0] ?? '')}
                  >
                    ▶ 模拟一句话拆出「日程 / 娱乐 / 待办」3 气泡
                  </button>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>按住 Space 可随时呼叫 · Esc 关闭</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="pixel-radar-toast" role="status">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => {
              setToast(null)
              navigate('week')
            }}
          >
            去查看
          </button>
        </div>
      )}
    </>
  )
}
