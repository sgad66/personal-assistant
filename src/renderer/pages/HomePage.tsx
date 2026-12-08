import React, { useEffect, useMemo, useState } from 'react'
import { MINUTE_MS, formatTime, getWeekStart, startOfDay } from '@shared/time-kit'
import { FOCUS_WINDOW_MS, buildFocusWords, type FocusSource } from '@shared/focus-words'
import { useAppStore } from '../stores/app-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import { useGoalStore } from '../stores/goal-store'
import { useMemoryStore } from '../stores/memory-store'
import { useAgentStore } from '../stores/agent-store'
import { useMindStore } from '../stores/mind-store'
import { busyMinutesOf, formatCountdown, formatDuration, focusOf, freeBlocksOf } from '../schedule-insights'
import DayArc from '../components/home/DayArc'
import QuickCapture from '../components/home/QuickCapture'
import FocusCloud from '../components/home/FocusCloud'
import KickoffCard from '../components/mind/KickoffCard'
import { greetingOf } from '../ui-text'
import Icon from '../components/Icon'
import Mascot from '../components/Mascot'

export default function HomePage(): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const home = useAppStore((state) => state.home)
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
  const [now, setNow] = useState(() => Date.now())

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

  const currentWeekStart = home?.currentWeekStart ?? getWeekStart(now)
  useEffect(() => {
    if (!week || week.weekStart !== currentWeekStart) {
      void load(currentWeekStart)
    }
  }, [week, currentWeekStart, load])

  const today = useMemo(() => week?.days.find((day) => day.isToday), [week])
  const items = today?.items ?? []
  const error = bootError ?? scheduleError
  const dayStart = startOfDay(now)
  const busyMinutes = busyMinutesOf(items, dayStart)
  const freeBlocks = freeBlocksOf(items, now)
  const focus = focusOf(items, now)

  const focusSources = useMemo(() => {
    const sources: FocusSource[] = []
    for (const day of week?.days ?? []) {
      for (const item of day.items) {
        sources.push({
          text: item.title,
          weight: day.isToday ? 1.8 : 1.4,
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
  }, [week, goals, memories, messages, now])

  const focusWords = useMemo(() => buildFocusWords(focusSources), [focusSources])

  const talkAbout = (word: string): void => {
    setSeedPrompt(`聊聊我最近关注的「${word}」`)
    navigate('agent')
  }

  const startWith = (prompt: string): void => {
    setSeedPrompt(prompt)
    navigate('agent')
  }

  return (
    <main className="page home-page zen-home">
      <div className="home-stage zen-stage">
        <header className="home-hero zen-hero">
          <DayArc now={now} items={items} onSelect={(eventId) => void openDetail(eventId)} />

          <div className="zen-greeting-row">
            <button
              type="button"
              className="zen-mascot-btn"
              onClick={() => navigate('agent')}
              title="和团子聊聊"
              aria-label="和团子聊聊"
            >
              <Mascot mood={isSleepHour(now) ? 'sleepy' : 'happy'} size={42} />
            </button>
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
          </div>
        </header>

        {error && (
          <div className="banner banner-danger" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => window.location.reload()}>
              重新加载
            </button>
          </div>
        )}

        <section className="capture-block zen-capture">
          <QuickCapture onMore={() => navigate('agent')} />
          {latestKickoff &&
            !latestKickoff.acknowledgedAt &&
            now - latestKickoff.generatedAt < 36 * 60 * MINUTE_MS && (
              <KickoffCard
                pack={latestKickoff}
                compact
                onStartStep={startWith}
                onAcknowledge={(id) => void acknowledgeKickoff(id)}
              />
            )}
        </section>

        <FocusCloud
          words={focusWords}
          recordCount={focusSources.length}
          onPick={talkAbout}
          onQuickPrompt={startWith}
        />
      </div>
    </main>
  )
}

function isSleepHour(now: number): boolean {
  const hour = new Date(now).getHours()
  return hour >= 22 || hour < 7
}
