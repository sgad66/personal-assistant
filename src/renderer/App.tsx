import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import HomePage from './pages/HomePage'
import BoardPage from './pages/BoardPage'
import AgentPage from './pages/AgentPage'
import GoalsPage from './pages/GoalsPage'
import MorePage from './pages/MorePage'
import WeekPage from './pages/WeekPage'
import SettingsPage from './pages/SettingsPage'
import DarkroomPage from './pages/DarkroomPage'
import Sidebar from './components/Sidebar'
import EventDetail from './components/EventDetail'
import ReminderCenter from './components/ReminderCenter'
import AiSettings from './components/AiSettings'
import Mascot from './components/Mascot'
import RescueNoteOverlay from './components/mind/RescueNoteOverlay'
import ClipboardUfoRadar from './components/radar/ClipboardUfoRadar'
import SpaceWalkieTalkie from './components/radar/SpaceWalkieTalkie'
import PixelWorldCanvas from './pixel/PixelWorldCanvas'
import { useNavigationStore } from './stores/navigation-store'
import { useReminderStore } from './stores/reminder-store'
import { useScheduleStore } from './stores/schedule-store'
import { useAppStore } from './stores/app-store'
import { usePreferencesStore } from './stores/preferences-store'
import { useAgentStore } from './stores/agent-store'
import { useGoalStore } from './stores/goal-store'
import { useMemoryStore } from './stores/memory-store'
import { useMindStore } from './stores/mind-store'

import { careKindLabel } from '@shared/care/schedule'
import type { CareKind } from '@shared/domain/types'

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="fatal-screen">
          <div className="fatal-card">
            <Mascot mood="surprised" size={72} label="团子" />
            <span className="eyebrow">SOMETHING WENT WRONG</span>
            <h1>页面加载异常</h1>
            <p>可以重新加载后再试一次，你的日程数据不会丢失。</p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              重新加载
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App(): React.ReactElement {
  const page = useNavigationStore((state) => state.page)
  const navigate = useNavigationStore((state) => state.navigate)
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')
  const detailOpen = useScheduleStore((state) => state.detailOpen)
  const closeDetail = useScheduleStore((state) => state.closeDetail)
  const bootstrap = useAppStore((state) => state.bootstrap)
  const setAiStatus = useAppStore((state) => state.setAiStatus)
  const theme = usePreferencesStore((state) => state.theme)
  const toggleTheme = usePreferencesStore((state) => state.toggleTheme)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const closeToTray = usePreferencesStore((state) => state.closeToTray)

  const bodyRef = useRef<HTMLDivElement>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [walkieSignal, setWalkieSignal] = useState(0)
  const [summary, setSummary] = useState<number | null>(null)
  const [goalNotice, setGoalNotice] = useState<{ title: string; text: string } | null>(null)
  const [careNotice, setCareNotice] = useState<{ kind: CareKind; text: string } | null>(null)
  const [monitorNotice, setMonitorNotice] = useState<{ title: string; text: string } | null>(null)
  const [mindNotice, setMindNotice] = useState<{
    title: string
    text: string
    target: 'darkroom' | 'home'
  } | null>(null)
  const activeRescue = useMindStore((state) => state.view?.activeRescue)
  const dismissRescue = useMindStore((state) => state.dismissRescue)

  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.inert = settingsOpen || detailOpen
  }, [settingsOpen, detailOpen])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.uiTheme = uiStyle
    if (uiStyle === 'classic') {
      delete document.documentElement.dataset.skyMode
      document.body.classList.remove('crt-on', 'hover-animal', 'mouse-down')
    }
    void window.pa.desktop?.setUiStyle?.(uiStyle)
  }, [uiStyle])

  useEffect(() => {
    if (page === 'agent') {
      setGoalNotice(null)
      setCareNotice(null)
      setMonitorNotice(null)
    }
    if (page === 'darkroom') {
      setMindNotice(null)
    }
  }, [page])

  useEffect(() => {
    void useMemoryStore.getState().init()
    void useMindStore.getState().init()
  }, [])

  useEffect(() => {
    void window.pa.desktop.setCloseToTray(closeToTray)
  }, [closeToTray])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    const offChanged = window.pa.schedule.onChanged((notice) => {
      useScheduleStore.getState().invalidate(notice.revision)
    })
    const offReminder = window.pa.reminder.onPresented((payload) => {
      useReminderStore.getState().enqueue(payload)
    })
    const offSummary = window.pa.app.onExpiredSummary((payload) => {
      setSummary(payload.startedEventCount)
    })
    const offAi = window.pa.app.onAiConfigChanged((notice) => {
      setAiStatus(notice.status, notice.channelStates)
    })
    const offGoal = window.pa.goal.onChanged((notice) => {
      useGoalStore.getState().applyNotice(notice)
      if (notice.message) useAgentStore.getState().appendMessage(notice.message)
      if (notice.reason === 'run' && notice.goal && notice.message) {
        if (useNavigationStore.getState().page !== 'agent') {
          setGoalNotice({ title: notice.goal.title, text: notice.message.content })
        }
      }
    })
    const offMemory = window.pa.memory.onChanged((notice) => {
      useMemoryStore.getState().applyChanged(notice)
    })
    const offCare = window.pa.care.onRan((notice) => {
      useAgentStore.getState().appendMessage(notice.message)
      if (useNavigationStore.getState().page !== 'agent') {
        setCareNotice({ kind: notice.kind, text: notice.message.content })
      }
    })
    const offConversation = window.pa.agent.onChanged(() => {
      void useAgentStore.getState().reload()
    })
    const offMonitor = window.pa.monitor.onNotice((notice) => {
      useAgentStore.getState().appendMessage(notice.message)
      if (useNavigationStore.getState().page !== 'agent') {
        setMonitorNotice({ title: notice.title, text: notice.message.content })
      }
    })
    const offNavigate = window.pa.desktop.onNavigate((targetPage) => {
      navigate(targetPage)
    })
    const offMind = window.pa.mind.onEvent((notice) => {
      useMindStore.getState().applyEvent(notice)
      if (notice.kind === 'rescue') return
      const current = useNavigationStore.getState().page
      if (notice.kind === 'kickoff' || current !== 'darkroom') {
        setMindNotice({
          title: notice.title,
          text: notice.body,
          target: notice.kind === 'kickoff' ? 'home' : 'darkroom'
        })
      }
    })
    const onVisibility = (): void => {
      void window.pa.desktop.setPresence(document.visibilityState === 'visible' ? 'foreground' : 'background')
    }
    document.addEventListener('visibilitychange', onVisibility)
    onVisibility()
    return () => {
      offChanged()
      offReminder()
      offSummary()
      offAi()
      offGoal()
      offMemory()
      offCare()
      offConversation()
      offMonitor()
      offNavigate()
      offMind()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [setAiStatus, navigate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || document.querySelector('[aria-modal="true"]')) return
      const key = event.key.toLowerCase()
      if (key === '1') {
        event.preventDefault()
        navigate('home')
      } else if (key === '2' || key === 'k') {
        event.preventDefault()
        navigate('agent')
      } else if (key === '3') {
        event.preventDefault()
        navigate('week')
      } else if (key === '4') {
        event.preventDefault()
        navigate('goals')
      } else if (key === '5') {
        event.preventDefault()
        navigate('more')
      } else if (key === ',') {
        event.preventDefault()
        navigate('settings')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  useEffect(() => {
    if (summary === null) return
    const timer = window.setTimeout(() => setSummary(null), 8_000)
    return () => window.clearTimeout(timer)
  }, [summary])

  useEffect(() => {
    if (!goalNotice) return
    const timer = window.setTimeout(() => setGoalNotice(null), 9_000)
    return () => window.clearTimeout(timer)
  }, [goalNotice])

  useEffect(() => {
    if (!careNotice) return
    const timer = window.setTimeout(() => setCareNotice(null), 10_000)
    return () => window.clearTimeout(timer)
  }, [careNotice])

  useEffect(() => {
    if (!monitorNotice) return
    const timer = window.setTimeout(() => setMonitorNotice(null), 12_000)
    return () => window.clearTimeout(timer)
  }, [monitorNotice])

  useEffect(() => {
    if (!mindNotice) return
    const timer = window.setTimeout(() => setMindNotice(null), 11_000)
    return () => window.clearTimeout(timer)
  }, [mindNotice])

  return (
    <ErrorBoundary>
      <div className={`app-shell ${page === 'home' ? 'is-home-locked' : ''}`}>
        {uiStyle === 'pixel16' && <PixelWorldCanvas currentPage={page} />}
        <div className="app-body" ref={bodyRef}>
          <Sidebar
            page={page}
            aiStatus={aiStatus}
            theme={theme}
            onNavigate={navigate}
            onToggleTheme={toggleTheme}
            onShowMini={() => void window.pa.desktop.showMini()}
            onOpenWalkie={() => setWalkieSignal((n) => n + 1)}
          />
          <div className="app-main">
            {page === 'home' && <HomePage />}
            {page === 'agent' && <AgentPage onOpenSettings={() => setSettingsOpen(true)} />}
            {page === 'week' && <WeekPage />}
            {page === 'goals' && <GoalsPage />}
            {page === 'more' && <MorePage />}
            {page === 'board' && <BoardPage onOpenSettings={() => setSettingsOpen(true)} />}
            {page === 'darkroom' && <DarkroomPage />}
            {page === 'settings' && <SettingsPage onOpenAiSettings={() => setSettingsOpen(true)} />}
          </div>
        </div>

        {detailOpen && <EventDetail onClose={closeDetail} />}

        <ReminderCenter />

        <ClipboardUfoRadar />
        <SpaceWalkieTalkie openSignal={walkieSignal} />

        {settingsOpen && (
          <AiSettings onClose={() => setSettingsOpen(false)} />
        )}

        {activeRescue && (
          <RescueNoteOverlay
            note={activeRescue}
            onDismiss={(id) => void dismissRescue(id)}
          />
        )}

        {mindNotice !== null && (
          <div className="summary-toast mind-toast" role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>{mindNotice.title}</strong>
              <p>{excerptOf(mindNotice.text)}</p>
              <button
                type="button"
                className="toast-link"
                onClick={() => {
                  const target = mindNotice.target
                  setMindNotice(null)
                  navigate(target)
                }}
              >
                {mindNotice.target === 'home' ? '查看启动包' : '进入暗房看看'}
              </button>
            </div>
            <button type="button" className="toast-close" onClick={() => setMindNotice(null)} aria-label="关闭">
              ×
            </button>
          </div>
        )}

        {monitorNotice !== null && (
          <div className="summary-toast monitor-toast" role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>{monitorNotice.title}</strong>
              <p>{excerptOf(monitorNotice.text)}</p>
              <button
                type="button"
                className="toast-link"
                onClick={() => {
                  setMonitorNotice(null)
                  navigate('agent')
                }}
              >
                去回复 / 查看
              </button>
            </div>
            <button type="button" className="toast-close" onClick={() => setMonitorNotice(null)} aria-label="关闭">
              ×
            </button>
          </div>
        )}

        {careNotice !== null && (
          <div className="summary-toast care-toast" role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>{careKindLabel(careNotice.kind)}</strong>
              <p>{excerptOf(careNotice.text)}</p>
              <button
                type="button"
                className="toast-link"
                onClick={() => {
                  setCareNotice(null)
                  navigate('agent')
                }}
              >
                查看对话
              </button>
            </div>
            <button type="button" className="toast-close" onClick={() => setCareNotice(null)} aria-label="关闭">
              ×
            </button>
          </div>
        )}

        {goalNotice !== null && (
          <div className="summary-toast goal-toast" role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>目标跟进 · {goalNotice.title}</strong>
              <p>{excerptOf(goalNotice.text)}</p>
              <button
                type="button"
                className="toast-link"
                onClick={() => {
                  setGoalNotice(null)
                  navigate('agent')
                }}
              >
                查看对话
              </button>
            </div>
            <button type="button" className="toast-close" onClick={() => setGoalNotice(null)} aria-label="关闭">
              ×
            </button>
          </div>
        )}

        {summary !== null && (
          <div className="summary-toast" role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>有 {summary} 条日程已经开始</strong>
              <p>提醒只在应用运行时触发，记得确认接下来的安排。</p>
            </div>
            <button type="button" className="toast-close" onClick={() => setSummary(null)} aria-label="关闭">
              ×
            </button>
          </div>
        )}
      </div>
    </ErrorBoundary>
  )
}
function excerptOf(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > 90 ? `${compact.slice(0, 90)}…` : compact
}