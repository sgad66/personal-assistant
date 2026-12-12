import React, { useEffect, useMemo, useRef, useState } from 'react'
import { MINUTE_MS, formatTime, getWeekStart, startOfDay } from '@shared/time-kit'
import { FOCUS_WINDOW_MS, buildFocusWords, type FocusSource } from '@shared/focus-words'
import { useAppStore } from '../stores/app-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import { useGoalStore } from '../stores/goal-store'
import { useMemoryStore } from '../stores/memory-store'
import { useAgentStore } from '../stores/agent-store'
import { useMindStore } from '../stores/mind-store'
import { usePreferencesStore, usesClassicComponents } from '../stores/preferences-store'
import { busyMinutesOf, formatCountdown, formatDuration, focusOf, freeBlocksOf } from '../schedule-insights'
import { pixelEvents, usePixelStore } from '../pixel/pixel-store'
import { greetingOfMinutes } from '../pixel/sky-math'
import { greetingOf } from '../ui-text'
import DayArc from '../components/home/DayArc'
import QuickCapture from '../components/home/QuickCapture'
import FocusCloud from '../components/home/FocusCloud'
import ZenMascotPet from '../components/home/ZenMascotPet'
import KickoffCard from '../components/mind/KickoffCard'
import Icon from '../components/Icon'

const MASCOT_QUOTES = [
  '喵！今天也要元气满满~',
  '点空白处可以召唤 UFO 哦！',
  '拖拽日晷可以切换白昼和星夜哦~',
  '摸摸地面小动物会冒爱心 ♥'
]

export default function HomePage(): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const bootError = useAppStore((state) => state.error)
  const bootstrap = useAppStore((state) => state.bootstrap)
  const week = useScheduleStore((state) => state.week)
  const scheduleError = useScheduleStore((state) => state.error)
  const load = useScheduleStore((state) => state.load)
  const openDetail = useScheduleStore((state) => state.openDetail)
  const goals = useGoalStore((state) => state.goals)
  const memories = useMemoryStore((state) => state.items)
  const messages = useAgentStore((state) => state.messages)
  const setSeedPrompt = useAgentStore((state) => state.setSeedPrompt)
  const latestKickoff = useMindStore((state) => state.view?.latestKickoff)
  const acknowledgeKickoff = useMindStore((state) => state.acknowledgeKickoff)

  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const minutesOfDay = usePixelStore((state) => state.minutesOfDay)

  const [now, setNow] = useState(() => Date.now())
  const [speech, setSpeech] = useState<string | null>(null)
  const [heartId, setHeartId] = useState(0)
  const [kickoffOpen, setKickoffOpen] = useState(false)
  const mascotRef = useRef<HTMLButtonElement | null>(null)
  const quoteIdxRef = useRef(0)
  const speechTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    void useGoalStore.getState().init()
    void useAgentStore.getState().init()
  }, [])

  const currentWeekStart = getWeekStart(now)
  useEffect(() => {
    if (!week || week.weekStart !== currentWeekStart) {
      void load(currentWeekStart)
    }
  }, [week, currentWeekStart, load])

  const pokeMascot = (showQuote: boolean): void => {
    const el = mascotRef.current
    if (el) {
      el.classList.remove('jump')
      void el.offsetWidth
      el.classList.add('jump')
    }
    setHeartId((n) => n + 1)
    if (showQuote) {
      const next = MASCOT_QUOTES[quoteIdxRef.current % MASCOT_QUOTES.length]!
      quoteIdxRef.current += 1
      setSpeech(next)
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current)
      speechTimerRef.current = window.setTimeout(() => setSpeech(null), 2_600)
    }
  }

  useEffect(() => {
    const unsub = pixelEvents.subscribe((ev) => {
      if (ev.type === 'poke_mascot') {
        pokeMascot(ev.showQuote)
      }
    })
    return () => {
      unsub()
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current)
    }
  }, [])

  const dayStart = startOfDay(now)
  const today = useMemo(() => week?.days.find((day) => day.date === dayStart), [week, dayStart])
  const items = today?.items ?? []
  const error = bootError ?? scheduleError
  const busyMinutes = busyMinutesOf(items, dayStart)
  const freeBlocks = freeBlocksOf(items, now)
  const focus = focusOf(items, now)

  const focusSources = useMemo(() => {
    const sources: FocusSource[] = []
    for (const day of week?.days ?? []) {
      for (const item of day.items) {
        sources.push({
          text: item.title,
          weight: day.date === dayStart ? 1.8 : 1.4,
          kind: 'schedule'
        })
      }
    }
    for (const goal of goals) {
      if (goal.status !== 'active') continue
      sources.push({ text: goal.title, weight: 2.4, kind: 'goal' })
      if (goal.nextStep) sources.push({ text: goal.nextStep, weight: 1.4, kind: 'goal' })
    }
    for (const memory of memories) {
      if (!memory.pinned && now - memory.updatedAt > FOCUS_WINDOW_MS) continue
      sources.push({ text: memory.content, weight: memory.pinned ? 1.9 : 1.2, kind: 'memory' })
    }
    for (const message of messages) {
      if (message.role !== 'user') continue
      if (now - message.createdAt > FOCUS_WINDOW_MS) continue
      sources.push({ text: message.content, weight: 1, kind: 'conversation' })
    }
    return sources
  }, [week, goals, memories, messages, now, dayStart])

  const focusWords = useMemo(() => buildFocusWords(focusSources), [focusSources])

  const talkAbout = (word: string): void => {
    setSeedPrompt(`帮我深入总结一下近期关于「${word}」的所有记录`)
    navigate('agent')
  }

  const startWith = (prompt: string): void => {
    setSeedPrompt(prompt)
    navigate('agent')
  }

  const hasKickoff = Boolean(
    latestKickoff && !latestKickoff.acknowledgedAt && now - latestKickoff.generatedAt < 36 * 60 * MINUTE_MS
  )

  if (usesClassicComponents(uiStyle)) {
    const hour = new Date(now).getHours()
    const sleepy = hour >= 22 || hour < 7
    return (
      <main className="page home-page zen-home">
        <div className="home-stage zen-stage">
          <header className="home-hero zen-hero">
            <DayArc now={now} items={items} onSelect={(eventId) => void openDetail(eventId)} />

            <div className="zen-greeting-row">
              <ZenMascotPet
                sleepy={sleepy}
                focusTitle={focus?.item.title}
                todayCount={items.length}
                onChat={() => navigate('agent')}
              />
              <h1>{greetingOf(now)}</h1>
            </div>

            <div className="zen-status-line">
              {focus ? (
                <button
                  type="button"
                  className={`zen-next-pill ${focus.kind === 'ongoing' ? 'is-now' : ''}`}
                  onClick={() => void openDetail(focus.item.eventId)}
                >
                  <span className="zen-next-dot" aria-hidden="true" />
                  <strong>{focus.item.title}</strong>
                  <span>
                    {focus.kind === 'ongoing'
                      ? `还剩 ${formatDuration(focus.minutes * MINUTE_MS)}`
                      : `${formatCountdown(focus.minutes)} · ${formatTime(focus.item.startAt)}`}
                  </span>
                </button>
              ) : (
                <p className="zen-quiet-note">
                  {items.length > 0
                    ? `今日 ${items.length} 项 · ${formatDuration(busyMinutes * MINUTE_MS)} 已排，接下来可以慢下来`
                    : freeBlocks.length > 0
                      ? `今日留白 · 还有 ${freeBlocks.length} 段整块空档`
                      : '今日留白，随时记下一件想做的事'}
                </p>
              )}
              {hasKickoff && (
                <button
                  type="button"
                  className="zen-kickoff-pill"
                  onClick={() => setKickoffOpen(true)}
                >
                  <Icon name="spark" size={13} />
                  <span>明日启动包</span>
                </button>
              )}
            </div>
          </header>

          {error && (
            <div className="banner banner-danger zen-inline-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => window.location.reload()}>
                重新加载
              </button>
            </div>
          )}

          <section className="capture-block zen-capture">
            <QuickCapture onMore={() => navigate('agent')} />
          </section>

          <FocusCloud
            words={focusWords}
            recordCount={focusSources.length}
            onPick={talkAbout}
            onQuickPrompt={startWith}
            onOpenWeek={() => {
              navigate('week', { weekTimeline: true })
            }}
          />
        </div>

        {kickoffOpen && latestKickoff && (
          <div className="modal-layer" onClick={() => setKickoffOpen(false)}>
            <div className="zen-kickoff-modal" onClick={(e) => e.stopPropagation()}>
              <KickoffCard
                pack={latestKickoff}
                onStartStep={(step) => {
                  setKickoffOpen(false)
                  startWith(step)
                }}
                onAcknowledge={(id) => {
                  setKickoffOpen(false)
                  void acknowledgeKickoff(id)
                }}
              />
            </div>
          </div>
        )}
      </main>
    )
  }

  return (
    <main className="page home-page px-home-page">
      <div className="px-home-stage">
        <DayArc now={now} items={items} onSelect={(eventId) => void openDetail(eventId)} />

        <div className="px-hero-center">
          <div className="px-greeting-row">
            <button
              type="button"
              id="ai-mascot"
              ref={mascotRef}
              className="mascot-box pixel-panel"
              onClick={() => pokeMascot(true)}
              title="点我互动一下！"
              aria-label="点我与像素猫互动"
            >
              {heartId > 0 && (
                <span key={heartId} className="px-heart-pop" aria-hidden="true">
                  ♥
                </span>
              )}
              <svg viewBox="0 0 16 16" width="32" height="32" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="2" y="2" width="3" height="3" fill="#FFB703" />
                <rect x="11" y="2" width="3" height="3" fill="#FFB703" />
                <rect x="3" y="3" width="1" height="1" fill="#FF6B8B" />
                <rect x="12" y="3" width="1" height="1" fill="#FF6B8B" />
                <rect x="2" y="4" width="12" height="9" fill="#FFF7E6" />
                <rect x="3" y="3" width="10" height="1" fill="#FFF7E6" />
                <rect x="3" y="13" width="10" height="1" fill="#FFF7E6" />
                <rect x="3" y="9" width="2" height="1" fill="#FF8FA3" />
                <rect x="11" y="9" width="2" height="1" fill="#FF8FA3" />
                <g id="mascot-eyes">
                  <rect x="4" y="7" width="2" height="2" fill="#170D21" />
                  <rect x="10" y="7" width="2" height="2" fill="#170D21" />
                  <rect x="4" y="7" width="1" height="1" fill="#FFFFFF" />
                  <rect x="10" y="7" width="1" height="1" fill="#FFFFFF" />
                </g>
                <rect x="7" y="10" width="2" height="1" fill="#170D21" />
              </svg>
            </button>

            <h1 id="greeting-text" className="px-greeting-title pixel-text-shadow">
              {greetingOfMinutes(minutesOfDay)}
            </h1>

            {speech && (
              <div id="mascot-speech" className="px-mascot-speech pixel-panel" role="status">
                {speech}
              </div>
            )}
          </div>

          <div className="px-status-row">
            {focus ? (
              <button
                type="button"
                className={`px-status-pill pixel-panel ${focus.kind === 'ongoing' ? 'is-now' : ''}`}
                onClick={() => {
                  void openDetail(focus.item.eventId)
                }}
              >
                <span className="px-pulse-dot" aria-hidden="true" />
                <strong>{focus.item.title}</strong>
                <span>
                  {focus.kind === 'ongoing'
                    ? `还剩 ${formatDuration(focus.minutes * MINUTE_MS)}`
                    : `${formatCountdown(focus.minutes)} · ${formatTime(focus.item.startAt)}`}
                </span>
                <span className="px-arrow-tiny">▶</span>
              </button>
            ) : (
              <button
                type="button"
                className="px-status-pill pixel-panel"
                onClick={() => {
                  navigate('week')
                }}
              >
                <span className="px-pulse-dot" aria-hidden="true" />
                <span>
                  {items.length > 0
                    ? `今日 ${items.length} 项 · ${formatDuration(busyMinutes * MINUTE_MS)} 已排，接下来可以慢下来`
                    : freeBlocks.length > 0
                      ? `今日留白 · 还有 ${freeBlocks.length} 段整块空档`
                      : '今日留白，随时记下一件想做的事'}
                </span>
                <span className="px-arrow-tiny">▶</span>
              </button>
            )}

            {hasKickoff && (
              <button
                type="button"
                className="pixel-btn px-kickoff-chip"
                onClick={() => {
                  setKickoffOpen(true)
                }}
              >
                🌅 明日启动包
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="banner banner-danger px-inline-error" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
            <button type="button" className="pixel-btn px-pop-btn" onClick={() => window.location.reload()}>
              重新加载
            </button>
          </div>
        )}

        <QuickCapture onMore={() => navigate('agent')} />

        <FocusCloud
          words={focusWords}
          recordCount={focusSources.length}
          onPick={talkAbout}
          onQuickPrompt={startWith}
          onOpenWeek={() => {
            navigate('week', { weekTimeline: true })
          }}
        />
      </div>

      {kickoffOpen && latestKickoff && (
        <div className="modal-layer" onClick={() => setKickoffOpen(false)}>
          <div className="px-kickoff-modal pixel-panel" onClick={(e) => e.stopPropagation()}>
            <KickoffCard
              pack={latestKickoff}
              onStartStep={(step) => {
                setKickoffOpen(false)
                startWith(step)
              }}
              onAcknowledge={(id) => {
                setKickoffOpen(false)
                void acknowledgeKickoff(id)
              }}
            />
          </div>
        </div>
      )}
    </main>
  )
}
