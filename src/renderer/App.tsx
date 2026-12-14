import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import HomePage from './pages/HomePage'
import BoardPage from './pages/BoardPage'
import AgentPage from './pages/AgentPage'
import FocusPage from './pages/FocusPage'
import GoalsPage from './pages/GoalsPage'
import MorePage from './pages/MorePage'
import PluginsPage from './pages/PluginsPage'
import { HomeWidgets } from './components/PluginTools'
import { syncPlugins, usePluginColors } from './stores/plugin-store'
import { WeatherNotice } from './context/Weather'
import { useWeatherMonitor } from './stores/weather-store'
import { HomePlanning } from './context/ContextNotice'
import WeekPage from './pages/WeekPage'
import SettingsPage from './pages/SettingsPage'
import MemoryPage from './pages/MemoryPage'
import Sidebar from './components/Sidebar'
import { animateButtonIcon } from './components/button-motion'
import FriendsPage from './pages/FriendsPage'
import MonitorPage from './pages/MonitorPage'
import CommunityPage from './pages/CommunityPage'
import EventDetail from './components/EventDetail'
import ReminderCenter from './components/ReminderCenter'
import AiSettings from './components/AiSettings'
import Mascot from './components/Mascot'
import OnboardingTour from './components/onboarding/OnboardingTour'
import RescueNoteOverlay from './components/mind/RescueNoteOverlay'
import ClipboardUfoRadar from './components/radar/ClipboardUfoRadar'
import PixelWorldCanvas from './pixel/PixelWorldCanvas'
import NebulaHome from './nebula/NebulaHome'
import { useNavigationStore } from './stores/navigation-store'
import { useReminderStore } from './stores/reminder-store'
import { connectShield, useShieldStore } from './stores/shield-store'
import { useScheduleStore } from './stores/schedule-store'
import { useAppStore } from './stores/app-store'
import { usePreferencesStore, usesClassicComponents } from './stores/preferences-store'
import { useAgentStore } from './stores/agent-store'
import { useGoalStore } from './stores/goal-store'
import { useMemoryStore } from './stores/memory-store'
import { useMindStore } from './stores/mind-store'
import { useOnboardingStore } from './stores/onboarding-store'
import { PageDraft } from './use-page-draft'
import { hasOpenModal } from './modal'
import { readAssignments, sortAssignments } from './components/home/AssignmentTodos'
import { deliverySummary } from './components/home/delivery-check-data'
import { DAY_MS, MINUTE_MS } from '@shared/time-kit'

import { careKindLabel } from '@shared/care/schedule'

const ToolDialog = React.lazy(() => import('./context/ToolDialog'))
const ProfilePage = React.lazy(() => import('./pages/ProfilePage'))

interface ProactiveToast {
  readonly className: string
  readonly title: string
  readonly text: string
  readonly actionLabel: string
  readonly target: 'agent' | 'home' | 'station'
}

const PROACTIVE_TOAST_COOLDOWN_MS = 90_000
const PROACTIVE_TOAST_DURATION_MS = 6_500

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
  const panel = useNavigationStore(state => state.panel)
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
  const fontPreset = usePreferencesStore((state) => state.fontPreset)
  const closeToTray = usePreferencesStore((state) => state.closeToTray)
  const navPosition = usePreferencesStore((state) => state.navPosition)
  usePluginColors()

  const bodyRef = useRef<HTMLDivElement>(null)
  const [inFocus, setInFocus] = useState(false)
  const pageDraft = useMemo(() => ({ current: '' }), [page, uiStyle])
  const lastProactiveToastAtRef = useRef(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [summary, setSummary] = useState<number | null>(null)
  const digest = useShieldStore(state => state.toast)
  const [proactiveNotice, setProactiveNotice] = useState<ProactiveToast | null>(null)
  const [stationUnread, setStationUnread] = useState<string>()
  const [stationPopup, setStationPopup] = useState('')
  const activeRescue = useMindStore((state) => state.view?.activeRescue)
  const dismissRescue = useMindStore((state) => state.dismissRescue)
  const tourOpen = useOnboardingStore((state) => state.open)
  const finishTour = useOnboardingStore((state) => state.finishTour)

  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.inert = settingsOpen || tourOpen
  }, [settingsOpen, tourOpen, inFocus])

  useEffect(() => {
    if (!inFocus) return
    void window.pa.desktop.setFocusMode(true)
    return () => { void window.pa.desktop.setFocusMode(false) }
  }, [inFocus])

  // Nebula is always a night sky; the main process (splash, mini window) renders it as dark classic.
  const effectiveTheme = uiStyle === 'nebula' ? 'dark' : theme

  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme
    void window.pa.desktop?.setTheme?.(effectiveTheme)
  }, [effectiveTheme])

  useEffect(() => {
    document.documentElement.dataset.uiTheme = uiStyle
    if (usesClassicComponents(uiStyle)) {
      delete document.documentElement.dataset.skyMode
      document.body.classList.remove('crt-on', 'hover-animal', 'mouse-down')
    }
  }, [uiStyle])

  useEffect(() => {
    void window.pa.desktop?.setUiStyle?.(uiStyle, fontPreset)
  }, [uiStyle, fontPreset])

  useEffect(() => {
    document.documentElement.dataset.navPos = navPosition
  }, [navPosition])

  useEffect(() => {
    const api = window.pa.connectors
    let initial = true
    void api.getView().then(view => {
      if (initial) {
        syncPlugins(view)
        setStationUnread(view.stationUnread)
      }
    }).catch(() => {})
    const offChanged = api.onChanged(view => {
      initial = false
      syncPlugins(view)
      setStationUnread(view.stationUnread)
      if (view.station?.notification !== 'app') setStationPopup('')
    })
    const offPopup = api.onStationPopup?.(setStationPopup)
    return () => { initial = false; offChanged(); offPopup?.() }
  }, [])

  useEffect(() => {
    if (inFocus || !stationPopup) return
    const show = () => {
      if (document.hidden) return
      setProactiveNotice({ className: 'station-toast', title: '监控站有更新', text: stationPopup,
        actionLabel: '查看监控站', target: 'station' })
      setStationPopup('')
    }
    show()
    document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [stationPopup, inFocus])

  useEffect(() => {
    setProactiveNotice((current) => {
      if (!current) return null
      if (current.target === page) return null
      return current
    })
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

  useEffect(connectShield, [])
  useWeatherMonitor()

  useEffect(() => {
    if (!digest) return
    const timer = window.setTimeout(() => useShieldStore.setState({ toast: undefined }), 10_000)
    return () => window.clearTimeout(timer)
  }, [digest])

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
      setAiStatus(notice.status, notice.channelStates, notice.privacySandbox)
    })
    const showProactiveToast = (toast: ProactiveToast): void => {
      if (!bodyRef.current) return
      const now = Date.now()
      if (now - lastProactiveToastAtRef.current < PROACTIVE_TOAST_COOLDOWN_MS) return
      lastProactiveToastAtRef.current = now
      setProactiveNotice(toast)
    }

    const notified = new Set<string>()
    const checkDeliveries = () => {
      if (document.hidden || !bodyRef.current || hasOpenModal()) return
      const now = Date.now()
      if (now - lastProactiveToastAtRef.current < PROACTIVE_TOAST_COOLDOWN_MS) return
      for (const item of sortAssignments(readAssignments(), 'due')) {
        const due = Date.parse(item.due) - now
        const check = item.delivery
        if (item.done || !check?.materials.length || due <= 0 || due > DAY_MS) continue
        if (check.receipt && check.materials.every(row => row.confirmed)) continue
        const key = [item.id, item.due, due <= 60 * MINUTE_MS].join('/')
        if (notified.has(key)) continue
        notified.add(key)
        showProactiveToast({ className: 'goal-toast', title: '提交前核对 · ' + item.title,
          text: deliverySummary(check),
          actionLabel: '回到今天', target: 'home' })
        break
      }
    }
    const deliveryInterval = window.setInterval(checkDeliveries, MINUTE_MS)
    document.addEventListener('visibilitychange', checkDeliveries)
    const offGoal = window.pa.goal.onChanged((notice) => {
      useGoalStore.getState().applyNotice(notice)
      if (notice.message) useAgentStore.getState().appendMessage(notice.message)
      if (!notice.silent && notice.reason === 'run' && notice.goal && notice.message) {
        if (useNavigationStore.getState().page !== 'agent') {
          showProactiveToast({
            className: 'goal-toast',
            title: `目标跟进 · ${notice.goal.title}`,
            text: notice.message.content,
            actionLabel: '查看对话',
            target: 'agent'
          })
        }
      }
    })
    const offMemory = window.pa.memory.onChanged((notice) => {
      useMemoryStore.getState().applyChanged(notice)
    })
    const offCare = window.pa.care.onRan((notice) => {
      useAgentStore.getState().appendMessage(notice.message)
      if (!notice.silent && useNavigationStore.getState().page !== 'agent') {
        showProactiveToast({
          className: 'care-toast',
          title: careKindLabel(notice.kind),
          text: notice.message.content,
          actionLabel: '查看对话',
          target: 'agent'
        })
      }
    })
    const offConversation = window.pa.agent.onChanged(() => {
      void useAgentStore.getState().reload()
    })
    const offMonitor = window.pa.monitor.onNotice((notice) => {
      useAgentStore.getState().appendMessage(notice.message)
      if (!notice.silent && useNavigationStore.getState().page !== 'agent') {
        showProactiveToast({
          className: 'monitor-toast',
          title: notice.title,
          text: notice.message.content,
          actionLabel: '去回复 / 查看',
          target: 'agent'
        })
      }
    })
    const offNavigate = window.pa.desktop.onNavigate((targetPage) => {
      if (!bodyRef.current) return
      navigate(targetPage === 'darkroom' ? 'home' : targetPage)
    })
    const offMind = window.pa.mind.onEvent((notice) => {
      useMindStore.getState().applyEvent(notice)
      if (notice.kind === 'rescue' || notice.silent) return
      const current = useNavigationStore.getState().page
      if (notice.kind === 'kickoff' || current !== 'home') {
        showProactiveToast({
          className: 'mind-toast',
          title: notice.title,
          text: notice.body,
          actionLabel: notice.kind === 'kickoff' ? '查看启动包' : '回到今天',
          target: 'home'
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
      window.clearInterval(deliveryInterval)
      document.removeEventListener('visibilitychange', checkDeliveries)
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
    if (inFocus) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return
      if (!(event.ctrlKey || event.metaKey) || hasOpenModal()) return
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
      } else if (key === '6') {
        event.preventDefault()
        navigate('friends')
      } else if (key === '7') {
        event.preventDefault()
        navigate('community')
      } else if (key === ',') {
        event.preventDefault()
        navigate('settings')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, inFocus])

  useEffect(() => {
    if (summary === null) return
    const timer = window.setTimeout(() => setSummary(null), 7_000)
    return () => window.clearTimeout(timer)
  }, [summary])

  useEffect(() => {
    if (!proactiveNotice) return
    const timer = window.setTimeout(() => setProactiveNotice(null), PROACTIVE_TOAST_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [proactiveNotice])

  const closeDigest = (): void => useShieldStore.setState({ toast: undefined })
  const digestToast = digest && (
    <div className="summary-toast" role="status">
      <span className="toast-mark" aria-hidden="true" />
      <div>
        <strong>专注摘要 · {digest.count} 条更新</strong>
        {digest.lines.map(line => <p key={line.target}>{line.text}</p>)}
        {!inFocus && (
          <button type="button" className="toast-link" onClick={() => {
            closeDigest()
            useNavigationStore.getState().showPanel('shield')
          }}>查看摘要</button>
        )}
      </div>
      <button type="button" className="toast-close" onClick={closeDigest} aria-label="关闭专注摘要">×</button>
    </div>
  )

  // Unmount the regular workspace so its hotkeys, canvases and overlays stay idle.
  if (inFocus) {
    return (
      <ErrorBoundary>
        <FocusPage onExit={() => setInFocus(false)} />
        {digestToast}
      </ErrorBoundary>
    )
  }

  return (
    <ErrorBoundary>
      <div className={`app-shell ${page === 'home' ? 'is-home-locked' : page === 'profile' ? 'is-profile' : ''}`}
        onPointerDownCapture={animateButtonIcon} onClickCapture={animateButtonIcon}>
        {uiStyle === 'pixel16' && page !== 'profile' && <PixelWorldCanvas currentPage={page} />}
        <div className="app-body" ref={bodyRef}>
          <Sidebar
            page={page}
            stationUnread={!!stationUnread}
            aiStatus={aiStatus}
            theme={theme}
            onNavigate={navigate}
            onEnterFocus={() => {
              setProactiveNotice(null)
              setSummary(null)
              setInFocus(true)
            }}
            onToggleTheme={toggleTheme}
            onShowMini={() => void window.pa.desktop.showMini()}
          />
          <PageDraft.Provider value={pageDraft}>
            <div className="app-main">
              {page === 'home' && <HomeWidgets/>}
              {page === 'home' && <HomePlanning>
                {uiStyle === 'nebula' ? <NebulaHome onOpenSettings={() => setSettingsOpen(true)} /> : <HomePage />}
              </HomePlanning>}
              {page === 'agent' && <AgentPage onOpenSettings={() => setSettingsOpen(true)} />}
              {page === 'week' && <WeekPage />}
              {page === 'goals' && <GoalsPage />}
              {page === 'profile' && <React.Suspense fallback={null}><ProfilePage /></React.Suspense>}
              {page === 'friends' && <FriendsPage />}
              {page === 'station' && <MonitorPage />}
              {page === 'community' && <CommunityPage />}
              {page === 'more' && <MorePage />}
              {page === 'plugins' && <PluginsPage />}
              {page === 'board' && <HomePlanning showNotice={false}>
                <BoardPage onOpenSettings={() => setSettingsOpen(true)} />
              </HomePlanning>}
              {page === 'memory' && <MemoryPage />}
              {page === 'settings' && <SettingsPage onOpenAiSettings={() => setSettingsOpen(true)} />}
            </div>
          </PageDraft.Provider>
        </div>

        {!panel && !tourOpen && !detailOpen && !settingsOpen && !activeRescue && !proactiveNotice && !digest && <WeatherNotice />}
        {panel && <React.Suspense fallback={null}><ToolDialog panel={panel} /></React.Suspense>}
        {detailOpen && <EventDetail onClose={closeDetail} />}

        <ReminderCenter />

        <ClipboardUfoRadar />

        {settingsOpen && (
          <AiSettings onClose={() => setSettingsOpen(false)} />
        )}

        {tourOpen && <OnboardingTour onClose={finishTour} />}

        {activeRescue && (
          <RescueNoteOverlay
            note={activeRescue}
            onDismiss={(id) => void dismissRescue(id)}
          />
        )}

        {digestToast}
        {!digest && proactiveNotice !== null && (
          <div className={`summary-toast ${proactiveNotice.className}`} role="status">
            <span className="toast-mark" aria-hidden="true" />
            <div>
              <strong>{proactiveNotice.title}</strong>
              <p>{excerptOf(proactiveNotice.text)}</p>
              <button
                type="button"
                className="toast-link"
                onClick={() => {
                  const target = proactiveNotice.target
                  setProactiveNotice(null)
                  navigate(target)
                }}
              >
                {proactiveNotice.actionLabel}
              </button>
            </div>
            <button
              type="button"
              className="toast-close"
              onClick={() => setProactiveNotice(null)}
              aria-label="关闭"
            >
              ×
            </button>
          </div>
        )}

        {!digest && summary !== null && (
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
