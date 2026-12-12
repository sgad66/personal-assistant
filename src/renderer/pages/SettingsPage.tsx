import React, { useEffect, useState } from 'react'
import type { MemoryKind } from '@shared/domain/types'
import type {
  AutoLaunchPatch,
  AutoLaunchSettings,
  CareSettingsView,
  DesktopMonitorSettings,
  MonitorViewDto,
  ProactivePace,
  ProactiveSettings,
  ProactiveView,
  ScreenshotArchiveView,
  ScreenshotRecordDto,
  SyncPairingChallengeView,
  SyncStateView
} from '@shared/ipc-contracts'
import {
  DEADLINE_INTERVAL_PRESETS,
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME
} from '@shared/reminder/deadline-reminder'
import { PROACTIVE_PRESETS } from '@shared/proactive/pacing'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { clearAllMediaPreviews, invalidateMediaPreview, resolveMediaPreviewUrl } from '../media-preview-cache'
import { useAppStore } from '../stores/app-store'
import { useAgentStore } from '../stores/agent-store'
import { useGoalStore } from '../stores/goal-store'
import { useImportStore } from '../stores/import-store'
import { usePreferencesStore } from '../stores/preferences-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useMemoryStore } from '../stores/memory-store'
import { useMindStore } from '../stores/mind-store'
import { useReminderStore } from '../stores/reminder-store'
import { useScheduleStore } from '../stores/schedule-store'
import { aiStatusLabel } from '../ui-text'
import Icon from '../components/Icon'
import Mascot from '../components/Mascot'
import LocalAiSection from '../components/LocalAiSection'
import ConnectorsSection from '../components/ConnectorsSection'
import { THOUGHTS_STORAGE_KEY } from '../components/home/thoughts'
import { FOCUS_GRAPH_KEY, FOCUS_POSITIONS_KEY } from '../components/home/focus-graph-storage'

const KIND_LABELS: Readonly<Record<MemoryKind, string>> = {
  profile: '个人信息',
  preference: '偏好',
  habit: '习惯',
  fact: '事实',
  relation: '关系',
  commitment: '承诺'
}

const KIND_OPTIONS: readonly MemoryKind[] = [
  'preference',
  'profile',
  'habit',
  'fact',
  'relation',
  'commitment'
]

const PACE_OPTIONS: readonly ProactivePace[] = ['minimal', 'gentle', 'normal']

const CHECKIN_PRESETS: readonly { readonly key: string; readonly label: string; readonly times: readonly string[] }[] = [
  { key: '1', label: '每天 1 次（20:00）', times: ['20:00'] },
  { key: '2', label: '每天 2 次（10:00 · 20:00）', times: ['10:00', '20:00'] },
  { key: '3', label: '每天 3 次（10:00 · 14:00 · 20:00）', times: ['10:00', '14:00', '20:00'] }
]

const MONITOR_INTERVAL_OPTIONS: readonly number[] = [10, 15, 20, 30, 60]

function checkinPresetKeyOf(times: readonly string[] | undefined): string {
  const count = times?.length ?? 3
  if (count <= 1) return '1'
  if (count === 2) return '2'
  return '3'
}


interface SettingsPageProps {
  readonly onOpenAiSettings: () => void
}

export default function SettingsPage({ onOpenAiSettings }: SettingsPageProps): React.ReactElement {
  const theme = usePreferencesStore((state) => state.theme)
  const toggleTheme = usePreferencesStore((state) => state.toggleTheme)
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const setUiStyle = usePreferencesStore((state) => state.setUiStyle)
  const sendKeyMode = usePreferencesStore((state) => state.sendKeyMode)
  const setSendKeyMode = usePreferencesStore((state) => state.setSendKeyMode)
  const closeToTray = usePreferencesStore((state) => state.closeToTray)
  const setCloseToTray = usePreferencesStore((state) => state.setCloseToTray)
  const memories = useMemoryStore((state) => state.items)
  const memoryLoading = useMemoryStore((state) => state.loading)
  const memoryError = useMemoryStore((state) => state.error)
  const initMemory = useMemoryStore((state) => state.init)
  const addMemory = useMemoryStore((state) => state.add)
  const updateMemory = useMemoryStore((state) => state.update)
  const removeMemory = useMemoryStore((state) => state.remove)
  const clearMemory = useMemoryStore((state) => state.clear)
  const aiStatus = useAppStore((state) => state.home?.aiStatus ?? 'local')
  const navigate = useNavigationStore((state) => state.navigate)
  const [draft, setDraft] = useState('')
  const [kind, setKind] = useState<MemoryKind>('preference')
  const [confirmClear, setConfirmClear] = useState(false)
  const [syncState, setSyncState] = useState<SyncStateView | undefined>(undefined)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState<string | undefined>(undefined)
  const [pairing, setPairing] = useState<SyncPairingChallengeView | undefined>(undefined)
  const [pairNow, setPairNow] = useState(() => Date.now())
  const [monitorView, setMonitorView] = useState<MonitorViewDto | undefined>(undefined)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [monitorTip, setMonitorTip] = useState<string | undefined>(undefined)
  const mindView = useMindStore((state) => state.view)
  const initMind = useMindStore((state) => state.init)
  const updateMindSettings = useMindStore((state) => state.updateSettings)
  const generateKickoff = useMindStore((state) => state.generateKickoff)
  const previewRescue = useMindStore((state) => state.previewRescue)
  const [mindTip, setMindTip] = useState<string | undefined>(undefined)
  const [webEnabled, setWebEnabled] = useState(true)
  const [proactiveView, setProactiveView] = useState<ProactiveView | undefined>(undefined)
  const [careSettings, setCareSettings] = useState<CareSettingsView | undefined>(undefined)
  const [shotView, setShotView] = useState<ScreenshotArchiveView | undefined>(undefined)
  const [shotBusy, setShotBusy] = useState(false)
  const [shotTip, setShotTip] = useState<string | undefined>(undefined)
  const [shotLightbox, setShotLightbox] = useState<{ readonly url: string; readonly id: string; readonly title: string } | undefined>(undefined)
  const [autoLaunch, setAutoLaunch] = useState<AutoLaunchSettings>({ enabled: false, silent: true, supported: true })
  const [autoLaunchBusy, setAutoLaunchBusy] = useState(false)
  const [autoLaunchTip, setAutoLaunchTip] = useState<string | undefined>(undefined)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetTip, setResetTip] = useState<string | undefined>(undefined)
  const [resetError, setResetError] = useState<string | undefined>(undefined)

  const refreshShots = async (): Promise<void> => {
    try {
      const next = await window.pa.screenshots?.list?.()
      if (next) setShotView(next)
    } catch {
      // ignore
    }
  }

  const openShotById = async (screenshotId: string, title = '原始截图'): Promise<void> => {
    const url = await resolveMediaPreviewUrl(screenshotId)
    if (url) {
      setShotLightbox({ url, id: screenshotId, title })
    } else {
      setShotTip('该截图已过期或重复，系统已自动清理')
      void refreshShots()
    }
  }

  useEffect(() => {
    void refreshShots()
  }, [])

  useEffect(() => {
    if (!shotLightbox) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setShotLightbox(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shotLightbox])

  useEffect(() => {
    let active = true
    void window.pa.proactive
      ?.getView?.()
      .then((view) => {
        if (active) setProactiveView(view)
      })
      .catch(() => {})
    void window.pa.care
      ?.getSettings?.()
      .then((settings) => {
        if (active) setCareSettings(settings)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const patchProactive = async (patch: Partial<ProactiveSettings>): Promise<void> => {
    try {
      const next = await window.pa.proactive?.updateSettings?.(patch)
      if (next) setProactiveView(next)
    } catch {
      // ignore transient errors
    }
  }

  const patchCare = async (patch: Partial<CareSettingsView>): Promise<void> => {
    try {
      const next = await window.pa.care?.setSettings?.(patch)
      if (next) setCareSettings(next)
    } catch {
      // ignore transient errors
    }
  }

  useEffect(() => {
    let active = true
    void window.pa.web
      ?.getSettings?.()
      .then((settings) => {
        if (active) setWebEnabled(settings.enabled)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void window.pa.desktop
      ?.getAutoLaunch?.()
      .then((settings) => {
        if (active && settings) setAutoLaunch(settings)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const updateAutoLaunch = async (patch: AutoLaunchPatch): Promise<void> => {
    if (autoLaunchBusy) return
    setAutoLaunchBusy(true)
    setAutoLaunchTip(undefined)
    try {
      const next = await window.pa.desktop?.setAutoLaunch?.(patch)
      if (next) setAutoLaunch(next)
    } catch (error) {
      setAutoLaunchTip(error instanceof Error ? error.message : '更新开机自启动设置失败')
    } finally {
      setAutoLaunchBusy(false)
    }
  }

  const toggleWebEnabled = async () => {
    const next = !webEnabled
    setWebEnabled(next)
    try {
      const saved = await window.pa.web?.setSettings?.({ enabled: next })
      if (saved) setWebEnabled(saved.enabled)
    } catch {
      setWebEnabled(!next)
    }
  }

  useEffect(() => {
    void initMind()
  }, [initMind])

  useEffect(() => {
    void initMemory()
  }, [initMemory])

  useEffect(() => {
    let active = true
    void window.pa.monitor
      .getState()
      .then((view) => {
        if (active) setMonitorView(view)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void window.pa.sync
      .getState()
      .then((state) => {
        if (active) setSyncState(state)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!pairing) return undefined
    const timer = window.setInterval(() => {
      const now = Date.now()
      setPairNow(now)
      if (now >= pairing.expiresAt) {
        setPairing(undefined)
        void window.pa.sync
          .getState()
          .then(setSyncState)
          .catch(() => {})
      }
    }, 1_000)
    return () => window.clearInterval(timer)
  }, [pairing])

  useEffect(() => {
    if (!confirmClear) return undefined
    const timer = window.setTimeout(() => setConfirmClear(false), 3_500)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  useEffect(() => {
    if (!confirmReset || resetBusy) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setConfirmReset(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmReset, resetBusy])

  const submitMemory = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (draft.trim().length === 0) return
    const ok = await addMemory({ content: draft.trim(), kind })
    if (ok) setDraft('')
  }

  const handleClear = async (): Promise<void> => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    setConfirmClear(false)
    await clearMemory()
  }

  const handleResetLocalRecords = async (): Promise<void> => {
    if (resetBusy) return
    setResetBusy(true)
    setResetTip(undefined)
    setResetError(undefined)
    try {
      const result = await window.pa.app.resetLocalRecords()
      try {
        localStorage.removeItem('pa-habits')
        localStorage.removeItem('pa-focus')
        localStorage.removeItem('pa-memories-v1')
        localStorage.removeItem(THOUGHTS_STORAGE_KEY)
        localStorage.removeItem(FOCUS_GRAPH_KEY)
        localStorage.removeItem(FOCUS_POSITIONS_KEY)
      } catch {
        // ignore storage access errors
      }
      usePreferencesStore.getState().clearMemories()
      clearAllMediaPreviews()
      useAgentStore.getState().resetLocalState()
      useReminderStore.getState().clearAll()
      useScheduleStore.getState().closeDetail()
      useImportStore.getState().cancelBatch()
      useImportStore.setState({ highlightedEventId: undefined, highlightedUntil: undefined })

      await Promise.allSettled([
        useScheduleStore.getState().refresh(),
        useGoalStore.getState().refresh(),
        useMemoryStore.getState().refresh(),
        useMindStore.getState().refresh(),
        window.pa.monitor.getState().then(setMonitorView),
        window.pa.screenshots?.list?.().then((v) => {
          if (v) setShotView(v)
        }),
        window.pa.proactive?.getView?.().then((v) => {
          if (v) setProactiveView(v)
        })
      ])

      setMonitorTip(undefined)
      setShotTip(undefined)
      setShotLightbox(undefined)
      setMindTip(undefined)
      setConfirmClear(false)
      setConfirmReset(false)

      const parts = [
        result.clearedEvents > 0 ? `日程 ${result.clearedEvents} 条` : undefined,
        result.clearedMessages > 0 ? `对话 ${result.clearedMessages} 条` : undefined,
        result.clearedGoals > 0 ? `目标 ${result.clearedGoals} 条` : undefined,
        result.clearedMemories > 0 ? `记忆 ${result.clearedMemories} 条` : undefined,
        result.clearedMindFragments > 0 ? `暗房碎片 ${result.clearedMindFragments} 条` : undefined,
        result.clearedScreenshots > 0 ? `截图 ${result.clearedScreenshots} 张` : undefined,
        result.clearedMonitorLogs > 0 ? `监听日志 ${result.clearedMonitorLogs} 条` : undefined
      ].filter((item): item is string => Boolean(item))

      setResetTip(parts.length > 0 ? `已清空本地记录：${parts.join('、')}` : '已清空所有本地记录')
    } catch (error) {
      setResetError(error instanceof Error ? error.message : '重置本地记录失败，请重试')
    } finally {
      setResetBusy(false)
    }
  }


  const toggleSync = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      const next = await window.pa.sync.setEnabled(!(syncState?.enabled ?? false))
      setSyncState(next)
      if (!next.enabled) setPairing(undefined)
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '切换手机互通失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const startPairing = async (): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      const challenge = await window.pa.sync.beginPairing()
      setPairNow(Date.now())
      setPairing(challenge)
      const latest = await window.pa.sync.getState()
      setSyncState(latest)
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '生成配对码失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const revokePairedDevice = async (deviceId: string): Promise<void> => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError(undefined)
    try {
      const next = await window.pa.sync.revokeDevice(deviceId)
      setSyncState(next)
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '移除设备失败')
    } finally {
      setSyncBusy(false)
    }
  }

  const pairRemainingSec = pairing ? Math.max(0, Math.ceil((pairing.expiresAt - pairNow) / 1000)) : 0
  const pairCountdown = `${Math.floor(pairRemainingSec / 60)}:${String(pairRemainingSec % 60).padStart(2, '0')}`

  const patchMonitor = async (patch: Partial<DesktopMonitorSettings>): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setMonitorTip(undefined)
    try {
      const next = await window.pa.monitor.updateSettings(patch)
      setMonitorView(next)
    } catch (error) {
      setMonitorTip(error instanceof Error ? error.message : '更新监听设置失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  const runMonitorScanNow = async (): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setMonitorTip(undefined)
    try {
      const res = await window.pa.monitor.scanNow()
      setMonitorTip(res.summary)
      const latest = await window.pa.monitor.getState()
      setMonitorView(latest)
      void refreshShots()
    } catch (error) {
      setMonitorTip(error instanceof Error ? error.message : '桌面扫描失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  const runCheckinTest = async (): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setMonitorTip(undefined)
    try {
      const notice = await window.pa.monitor.checkinNow()
      setMonitorTip(`已发送：${notice.title}，可在「对话」页查看并回复`)
      const latest = await window.pa.monitor.getState()
      setMonitorView(latest)
      void refreshShots()
    } catch (error) {
      setMonitorTip(error instanceof Error ? error.message : '发起询问失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  return (
    <main className="page settings-page">
      <header className="page-top">
        <div className="page-top-copy">
          <span className="eyebrow">SETTINGS</span>
          <h1>设置</h1>
          <p>偏好、记忆和连接，都在这里慢慢调成适合你的样子。</p>
        </div>
        <div className="page-top-actions">
          <button type="button" className="btn btn-quiet" onClick={onOpenAiSettings}>
            <Icon name="settings" size={17} />
            连接设置
          </button>
        </div>
      </header>

      <div className="settings-scroll">
        <section className="settings-card">
          <header className="settings-head">
            <h2>偏好</h2>
            <p>界面主题与日常默认状态，切换后立即生效。</p>
          </header>
          <div className="settings-row settings-row-theme">
            <div className="settings-row-copy">
              <strong>界面主题</strong>
              <p>可在简约暖纸、16-Bit 像素 RPG 与星云轨道三套主题之间随时切换，全部功能均已适配。</p>
            </div>
            <div className="theme-style-grid" role="radiogroup" aria-label="界面主题">
              <button
                type="button"
                role="radio"
                aria-checked={uiStyle === 'classic'}
                className={`theme-style-card ${uiStyle === 'classic' ? 'is-active' : ''}`}
                onClick={() => setUiStyle('classic')}
              >
                <span className="theme-style-swatch is-classic" aria-hidden="true">
                  <i className="swatch-dot is-a" />
                  <i className="swatch-dot is-b" />
                  <i className="swatch-bar" />
                </span>
                <span className="theme-style-meta">
                  <strong>
                    简约暖纸
                    {uiStyle === 'classic' && <span className="theme-style-tag">当前</span>}
                  </strong>
                  <span>留白纸感 · 浅色/深色</span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={uiStyle === 'pixel16'}
                className={`theme-style-card ${uiStyle === 'pixel16' ? 'is-active' : ''}`}
                onClick={() => setUiStyle('pixel16')}
              >
                <span className="theme-style-swatch is-pixel16" aria-hidden="true">
                  <i className="swatch-dot is-a" />
                  <i className="swatch-dot is-b" />
                  <i className="swatch-bar" />
                </span>
                <span className="theme-style-meta">
                  <strong>
                    16-Bit 像素 RPG
                    {uiStyle === 'pixel16' && <span className="theme-style-tag">当前</span>}
                  </strong>
                  <span>昼夜天空 · 像素小动物</span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={uiStyle === 'nebula'}
                className={`theme-style-card ${uiStyle === 'nebula' ? 'is-active' : ''}`}
                onClick={() => setUiStyle('nebula')}
              >
                <span className="theme-style-swatch is-nebula" aria-hidden="true">
                  <i className="swatch-dot is-a" />
                  <i className="swatch-dot is-b" />
                  <i className="swatch-bar" />
                </span>
                <span className="theme-style-meta">
                  <strong>
                    星云轨道
                    {uiStyle === 'nebula' && <span className="theme-style-tag">当前</span>}
                  </strong>
                  <span>今天是一条行星轨道 · 可旋转的 3D 星云</span>
                </span>
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>深色模式</strong>
              <p>
                {uiStyle === 'pixel16'
                  ? '像素主题默认跟随昼夜天空自动切换，也可在顶栏手动切换日夜。'
                  : uiStyle === 'nebula'
                    ? '星云主题始终是夜空，切回其它主题后此开关生效。'
                    : '夜间使用更柔和，配色与浅色模式一一对应。'}
              </p>
            </div>
            <Toggle on={uiStyle === 'nebula' || theme === 'dark'} label="切换深色模式" onClick={toggleTheme} />
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>发送消息快捷键</strong>
              <p>
                {sendKeyMode === 'enter'
                  ? '按 Enter 直接发送，Shift + Enter 换行。'
                  : '按 Shift + Enter 发送，Enter 换行。'}
              </p>
            </div>
            <div className="segmented" role="radiogroup" aria-label="发送消息快捷键">
              <button
                type="button"
                role="radio"
                aria-checked={sendKeyMode === 'enter'}
                className={sendKeyMode === 'enter' ? 'is-active' : ''}
                onClick={() => setSendKeyMode('enter')}
              >
                Enter 发送
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={sendKeyMode === 'shift_enter'}
                className={sendKeyMode === 'shift_enter' ? 'is-active' : ''}
                onClick={() => setSendKeyMode('shift_enter')}
              >
                Shift+Enter 发送
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>关闭窗口时最小化到托盘</strong>
              <p>关闭后仍可按时收到提醒，从托盘随时唤回。</p>
            </div>
            <Toggle on={closeToTray} label="切换关闭到托盘" onClick={() => setCloseToTray(!closeToTray)} />
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>开机自启动</strong>
              <p>
                {autoLaunch.supported
                  ? '开机登录系统后自动启动 AI 日程助手，避免错过日程提醒与桌面跟进。'
                  : '当前运行环境不支持配置系统开机自启动。'}
              </p>
            </div>
            <Toggle
              on={autoLaunch.enabled}
              label="切换开机自启动"
              disabled={!autoLaunch.supported || autoLaunchBusy}
              onClick={() => void updateAutoLaunch({ enabled: !autoLaunch.enabled })}
            />
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>开机静默启动</strong>
              <p>
                {autoLaunch.silent
                  ? '默认开启：开机自启动时静默驻留系统托盘，不弹出加载页和主窗口，点击托盘图标即可随时打开。'
                  : '已关闭：开机自启动时将显示加载进度界面并直接打开主窗口。'}
              </p>
            </div>
            <Toggle
              on={autoLaunch.silent}
              label="切换开机静默启动"
              disabled={!autoLaunch.supported || autoLaunchBusy}
              onClick={() => void updateAutoLaunch({ silent: !autoLaunch.silent })}
            />
          </div>
          {autoLaunchTip && <p className="settings-note">{autoLaunchTip}</p>}
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>实时联网搜索与网页读取</strong>
              <p>遇到最新资料、攻略或网页链接时自动联网检索，也可直接让助理在默认浏览器打开网页。</p>
            </div>
            <Toggle on={webEnabled} label="切换实时联网搜索" onClick={() => void toggleWebEnabled()} />
          </div>
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>主动消息与防打扰频率</h2>
            <p>统一控制桌面监听、每日关怀、暗房灵感等主动消息的最小间隔与每日上限，不影响日程提前提醒。</p>
          </header>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>主动发消息频率</strong>
              <p>
                {(() => {
                  const s = proactiveView?.settings
                  if (!s) return PROACTIVE_PRESETS.gentle.summary
                  return `两次主动消息至少间隔 ${s.minIntervalMinutes} 分钟 · 每日上限 ${s.maxDailyMessages} 条（今日已发 ${proactiveView.sentToday} 条）· ${s.quietStart}–${s.quietEnd} 免打扰`
                })()}
              </p>
            </div>
            <div className="segmented" role="radiogroup" aria-label="主动发消息频率">
              {PACE_OPTIONS.map((option) => {
                const active = (proactiveView?.settings.pace ?? 'gentle') === option
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={active ? 'is-active' : ''}
                    onClick={() => void patchProactive({ pace: option })}
                  >
                    {PROACTIVE_PRESETS[option].label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>截止事项周期提醒</strong>
              <p>只有截止时间（DDL）的事项将按此频率与时间提醒，直到截止或手动关闭；也可在单个事项中单独调整。</p>
            </div>
            <div className="monitor-controls">
              <select
                className="monitor-select"
                aria-label="截止事项提醒频率"
                value={proactiveView?.settings.deadlineReminderIntervalHours ?? DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS}
                onChange={(event) =>
                  void patchProactive({ deadlineReminderIntervalHours: Number(event.target.value) })
                }
              >
                {DEADLINE_INTERVAL_PRESETS.map((preset) => (
                  <option key={preset.hours} value={preset.hours}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <input
                type="time"
                className="monitor-select"
                aria-label="截止事项每日提醒时间"
                value={proactiveView?.settings.deadlineReminderTime ?? DEFAULT_DEADLINE_REMINDER_TIME}
                onChange={(event) => {
                  if (event.target.value) {
                    void patchProactive({ deadlineReminderTime: event.target.value })
                  }
                }}
              />
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>后台主动通知静音</strong>
              <p>开启后，例行询问、晚间回顾、桌面监听与暗房提示仅静默展示不响铃；日程提前提醒保持正常响铃。</p>
            </div>
            <Toggle
              on={proactiveView?.settings.silentBackgroundNotify ?? true}
              label="切换后台主动通知静音"
              onClick={() =>
                void patchProactive({
                  silentBackgroundNotify: !(proactiveView?.settings.silentBackgroundNotify ?? true)
                })
              }
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>每日回顾与关怀消息</strong>
              <p>
                {careSettings?.enabled !== false
                  ? '可单独关闭早间计划、晚间回顾或每周回顾，减少非必要的主动消息。'
                  : '已关闭每日回顾与关怀消息。'}
              </p>
            </div>
            <Toggle
              on={careSettings?.enabled ?? true}
              label="切换每日回顾与关怀消息"
              onClick={() => void patchCare({ enabled: !(careSettings?.enabled ?? true) })}
            />
          </div>

          {(careSettings?.enabled ?? true) && (
            <div className="care-chip-row" aria-label="每日关怀子开关">
              <button
                type="button"
                className={`btn btn-sm ${(careSettings?.morningEnabled ?? true) ? 'btn-secondary' : 'btn-quiet'}`}
                onClick={() => void patchCare({ morningEnabled: !(careSettings?.morningEnabled ?? true) })}
              >
                早间计划 {careSettings?.morningTime ?? '08:30'} · {(careSettings?.morningEnabled ?? true) ? '开' : '关'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${(careSettings?.eveningEnabled ?? true) ? 'btn-secondary' : 'btn-quiet'}`}
                onClick={() => void patchCare({ eveningEnabled: !(careSettings?.eveningEnabled ?? true) })}
              >
                晚间回顾 {careSettings?.eveningTime ?? '21:30'} · {(careSettings?.eveningEnabled ?? true) ? '开' : '关'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${(careSettings?.weeklyEnabled ?? true) ? 'btn-secondary' : 'btn-quiet'}`}
                onClick={() => void patchCare({ weeklyEnabled: !(careSettings?.weeklyEnabled ?? true) })}
              >
                每周回顾 · {(careSettings?.weeklyEnabled ?? true) ? '开' : '关'}
              </button>
            </div>
          )}
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>长期记忆</h2>
            <p>
              助理会从对话中自动学习你的偏好、习惯和承诺，也会在每次提问时按需带上相关记忆。
              记忆只作参考，不会被执行成指令。
            </p>
          </header>
          <form className="memory-form memory-form-rich" onSubmit={(event) => void submitMemory(event)}>
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as MemoryKind)}
              aria-label="记忆类型"
            >
              {KIND_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {KIND_LABELS[option]}
                </option>
              ))}
            </select>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={200}
              placeholder="例如：会议尽量安排在工作日上午"
              aria-label="新增记忆"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={draft.trim().length === 0}>
              添加
            </button>
          </form>
          {memoryError && <p className="settings-note is-danger">{memoryError}</p>}
          {memories.length === 0 && !memoryLoading ? (
            <div className="settings-empty-cute">
              <Mascot mood="thinking" size={44} />
              <p className="settings-empty">还没有记忆。对话中出现明确偏好时，助理会自动记下。</p>
            </div>
          ) : (
            <>
              <ul className="memory-list">
                {memories.map((memory) => (
                  <li key={memory.memoryId}>
                    <div className="memory-entry">
                      <span className={`memory-kind kind-${memory.kind}`}>{KIND_LABELS[memory.kind]}</span>
                      <span className="memory-content">{memory.content}</span>
                      <span className="memory-source">
                        {memory.source === 'auto'
                          ? '自动学习'
                          : memory.source === 'ai'
                            ? '模型学习'
                            : memory.source === 'legacy'
                              ? '已迁移'
                              : '手动添加'}
                      </span>
                    </div>
                    <div className="memory-actions">
                      <button
                        type="button"
                        className={memory.pinned ? 'is-active' : ''}
                        aria-label={memory.pinned ? '取消置顶' : '置顶记忆'}
                        onClick={() => void updateMemory({ memoryId: memory.memoryId, pinned: !memory.pinned })}
                      >
                        <Icon name="pin" size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="删除记忆"
                        onClick={() => void removeMemory(memory.memoryId)}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-quiet btn-sm memory-clear" onClick={() => void handleClear()}>
                {confirmClear ? '确认清空全部记忆' : '全部清空'}
              </button>
            </>
          )}
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>桌面监听与定时询问</h2>
            <p>应用在后台时定时识别桌面待办并自动安排，并在固定时段询问新日程与近期计划。</p>
          </header>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>后台桌面监听</strong>
              <p>
                {monitorView?.settings.screenWatchEnabled
                  ? (() => {
                      const rawMin = monitorView.settings.intervalMinutes
                      const effMin = Math.max(rawMin, proactiveView?.effectiveMonitorIntervalMinutes ?? rawMin)
                      return `应用最小化或在后台超过 3 分钟后，每 ${effMin} 分钟扫描一次桌面（画面无变化或免打扰时段自动跳过）`
                    })()
                  : '已暂停后台桌面监听'}
              </p>
            </div>
            <Toggle
              on={monitorView?.settings.screenWatchEnabled ?? true}
              label="切换后台桌面监听"
              onClick={() =>
                void patchMonitor({ screenWatchEnabled: !(monitorView?.settings.screenWatchEnabled ?? true) })
              }
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>扫描间隔与自动安排</strong>
              <p>识别到带有明确未来时间的事项后自动写入日程，并遵循全局防打扰间隔通知你。</p>
            </div>
            <div className="monitor-controls">
              <select
                className="monitor-select"
                aria-label="扫描间隔"
                value={monitorView?.settings.intervalMinutes ?? 20}
                disabled={monitorBusy || !(monitorView?.settings.screenWatchEnabled ?? true)}
                onChange={(event) => void patchMonitor({ intervalMinutes: Number(event.target.value) })}
              >
                {Array.from(
                  new Set([
                    ...MONITOR_INTERVAL_OPTIONS,
                    ...(monitorView?.settings.intervalMinutes ? [monitorView.settings.intervalMinutes] : [])
                  ])
                )
                  .sort((a, b) => a - b)
                  .map((minutes) => (
                    <option key={minutes} value={minutes}>
                      每 {minutes} 分钟{minutes === 20 ? '（推荐）' : ''}
                    </option>
                  ))}
              </select>
              <Toggle
                on={monitorView?.settings.autoSchedule ?? true}
                label="切换自动安排日程"
                onClick={() => void patchMonitor({ autoSchedule: !(monitorView?.settings.autoSchedule ?? true) })}
              />
            </div>
          </div>

          {monitorView && !monitorView.visionReady && (
            <div className="monitor-vision-hint">
              <span>当前尚未就绪视觉识别通道，桌面截屏识别需在「连接设置」配置视觉模型。</span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={onOpenAiSettings}>
                去配置视觉模型
              </button>
            </div>
          )}

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>定时例行询问</strong>
              <p>
                {monitorView?.settings.checkinEnabled
                  ? `当前时段：${(monitorView.settings.checkinTimes ?? ['10:00', '14:00', '20:00']).join(' · ')}${
                      monitorView.nextCheckinLabel ? `（下次 ${monitorView.nextCheckinLabel}）` : ''
                    }`
                  : '已关闭定时例行询问'}
              </p>
            </div>
            <div className="monitor-controls">
              <select
                className="monitor-select"
                aria-label="每日例行询问次数"
                value={checkinPresetKeyOf(monitorView?.settings.checkinTimes)}
                disabled={monitorBusy || !(monitorView?.settings.checkinEnabled ?? true)}
                onChange={(event) => {
                  const chosen = CHECKIN_PRESETS.find((item) => item.key === event.target.value)
                  if (chosen) void patchMonitor({ checkinTimes: [...chosen.times] })
                }}
              >
                {CHECKIN_PRESETS.map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <Toggle
                on={monitorView?.settings.checkinEnabled ?? true}
                label="切换定时例行询问"
                onClick={() =>
                  void patchMonitor({ checkinEnabled: !(monitorView?.settings.checkinEnabled ?? true) })
                }
              />
            </div>
          </div>

          <div className="monitor-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={monitorBusy}
              onClick={() => void runMonitorScanNow()}
            >
              立即扫描桌面
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={monitorBusy}
              onClick={() => void runCheckinTest()}
            >
              立即测试一次询问
            </button>
          </div>

          {(monitorTip ?? monitorView?.state.lastScanSummary) && (
            <p className="settings-note">{monitorTip ?? monitorView?.state.lastScanSummary}</p>
          )}

          {monitorView && monitorView.state.recentLogs.length > 0 && (
            <ul className="monitor-log-list" aria-label="最近监听记录">
              {monitorView.state.recentLogs.slice(0, 5).map((item) => (
                <li key={item.id} className="monitor-log-item">
                  <span>{item.summary}</span>
                  <div className="monitor-log-tail">
                    {item.screenshotId && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => void openShotById(item.screenshotId!, item.summary)}
                      >
                        看原图
                      </button>
                    )}
                    <em>
                      {formatDateLabel(item.at)} {formatTime(item.at)}
                    </em>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>原始截图存档</h2>
            <p>
              桌面监听、主动扫描与对话中识别过的原始截图都会完整留档，方便核对模糊细节；
              日程结束/取消后自动删除过期截图，重复或内容相同的截图也会自动去重清理。
            </p>
          </header>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>当前保留的原始截图</strong>
              <p>
                {shotView && shotView.items.length > 0
                  ? `共 ${shotView.items.length} 张 · 占用 ${formatShotSize(shotView.totalBytes)}`
                  : '当前没有保留中的原始截图'}
              </p>
            </div>
            <div className="settings-row-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  const res = await window.pa.screenshots?.openArchiveFolder?.()
                  if (!res?.opened) setShotTip('暂时打不开存档文件夹，请稍后再试')
                }}
              >
                查看已保存截图
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={shotBusy}
                onClick={async () => {
                  setShotBusy(true)
                  setShotTip(undefined)
                  try {
                    const res = await window.pa.screenshots?.pruneNow?.()
                    if (res) {
                      setShotView(res.view)
                      const total = res.result.removedExpired + res.result.removedDuplicate + res.result.removedOrphanFiles
                      setShotTip(
                        total > 0
                          ? `已清理 ${res.result.removedExpired} 张过期截图、${res.result.removedDuplicate} 张重复截图`
                          : '暂无过期或重复截图需要清理'
                      )
                    }
                  } finally {
                    setShotBusy(false)
                  }
                }}
              >
                清理过期与重复
              </button>
            </div>
          </div>

          {shotTip && <p className="settings-note">{shotTip}</p>}

          {shotView && shotView.items.length > 0 && (
            <div className="shot-gallery" aria-label="原始截图列表">
              {shotView.items.map((item) => (
                <ScreenshotGalleryItem
                  key={item.screenshotId}
                  item={item}
                  onPreview={(url) => setShotLightbox({ url, id: item.screenshotId, title: item.summary })}
                  onOpenFolder={() => void window.pa.screenshots?.openInFolder?.(item.screenshotId)}
                  onDelete={async () => {
                    invalidateMediaPreview(item.screenshotId)
                    const next = await window.pa.screenshots?.remove?.(item.screenshotId)
                    if (next) setShotView(next)
                  }}
                />
              ))}
            </div>
          )}
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>暗房与心流实验室</h2>
            <p>后台自动缝合跨时灵感、在深夜整理明日启动包，并静默守护低谷时刻的高光证据。</p>
          </header>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>灵感碎片缝合 & 暗房显影</strong>
              <p>当随手丢入的想法、链接或报错在语义上自然聚拢，在暗房中碰撞火花或显影成卡。</p>
            </div>
            <div className="monitor-controls">
              <Toggle
                on={mindView?.settings.serendipityEnabled ?? true}
                label="切换灵感碎片缝合"
                onClick={() =>
                  void updateMindSettings({
                    serendipityEnabled: !(mindView?.settings.serendipityEnabled ?? true)
                  })
                }
              />
              <Toggle
                on={mindView?.settings.crystallizationEnabled ?? true}
                label="切换思维显影成卡"
                onClick={() =>
                  void updateMindSettings({
                    crystallizationEnabled: !(mindView?.settings.crystallizationEnabled ?? true)
                  })
                }
              />
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>隐形复盘记录员 · 明日启动包</strong>
              <p>每天结束前自动总结今天解决了什么、停在哪儿以及明早坐到电脑前的第一步。</p>
            </div>
            <div className="monitor-controls">
              <select
                className="monitor-select"
                aria-label="启动包生成时间"
                value={mindView?.settings.kickoffTime ?? '21:30'}
                disabled={!(mindView?.settings.kickoffEnabled ?? true)}
                onChange={(event) => void updateMindSettings({ kickoffTime: event.target.value })}
              >
                <option value="21:00">21:00</option>
                <option value="21:30">21:30</option>
                <option value="22:00">22:00</option>
                <option value="23:00">23:00</option>
              </select>
              <Toggle
                on={mindView?.settings.kickoffEnabled ?? true}
                label="切换明日启动包"
                onClick={() =>
                  void updateMindSettings({ kickoffEnabled: !(mindView?.settings.kickoffEnabled ?? true) })
                }
              />
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>逆向“高光急救包”（平时完全隐藏）</strong>
              <p>
                {mindView?.settings.microWinsEnabled ?? true
                  ? `已静默收集 ${mindView?.winCount ?? 0} 条真实成就与美好瞬间，仅在自我怀疑或深夜疲惫时递出便签`
                  : '已暂停收集高光证据'}
              </p>
            </div>
            <Toggle
              on={mindView?.settings.microWinsEnabled ?? true}
              label="切换高光急救包"
              onClick={() =>
                void updateMindSettings({ microWinsEnabled: !(mindView?.settings.microWinsEnabled ?? true) })
              }
            />
          </div>

          <div className="monitor-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const pack = await generateKickoff()
                if (pack) {
                  setMindTip(`已生成启动包：${pack.firstStep}`)
                }
              }}
            >
              立即生成明日启动包
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const res = await previewRescue()
                if (res.reason) {
                  setMindTip(res.reason)
                } else if (res.rescue) {
                  setMindTip('已从深层档案中翻出一张真实手写便签')
                }
              }}
            >
              翻看一张急救便签
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => navigate('darkroom')}
            >
              进入思维暗房
            </button>
          </div>

          {mindTip && <p className="settings-note">{mindTip}</p>}
        </section>

        <ConnectorsSection />

        <section className="settings-card">
          <header className="settings-head">
            <h2>📱 手机互通</h2>
            <p>在同一局域网内，让安卓端实时同步日程、对话、目标与记忆。</p>
          </header>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>开启局域网互通</strong>
              <p>
                {syncState?.enabled
                  ? syncState.addresses.length > 0
                    ? `正在监听 ${syncState.addresses[0]}:${syncState.port}（共 ${syncState.addresses.length} 个地址）`
                    : `正在监听端口 ${syncState.port}`
                  : '关闭时不会开放局域网端口。'}
              </p>
            </div>
            <Toggle on={syncState?.enabled ?? false} label="切换手机互通" onClick={() => void toggleSync()} />
          </div>

          {(syncError ?? syncState?.lastError) && (
            <p className="settings-note is-danger">{syncError ?? syncState?.lastError}</p>
          )}

          {syncState?.enabled && (
            <>
              <div className="settings-row">
                <div className="settings-row-copy">
                  <strong>添加手机</strong>
                  <p>在安卓端打开「AI 日程助手」扫描二维码，或输入 6 位配对码。</p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={syncBusy}
                  onClick={() => void startPairing()}
                >
                  {pairing ? '刷新配对码' : '添加手机'}
                </button>
              </div>

              {pairing && (
                <div className="sync-pair-card">
                  <img className="sync-qr-img" src={pairing.qrDataUrl} alt="手机配对二维码" />
                  <div className="sync-pair-meta">
                    <span className="eyebrow">PAIRING CODE · {pairCountdown}</span>
                    <strong className="sync-pair-code">{pairing.code}</strong>
                    <p className="settings-note">
                      地址：{syncState.addresses[0] ?? '127.0.0.1'}:{syncState.port}
                    </p>
                  </div>
                </div>
              )}

              {syncState.devices.length > 0 && (
                <ul className="sync-device-list" aria-label="已配对手机">
                  {syncState.devices.map((device) => (
                    <li key={device.deviceId} className="sync-device-item">
                      <div className="sync-device-copy">
                        <strong>{device.name}</strong>
                        <span>
                          {device.lastSeenAt
                            ? `最近在线 ${formatDateLabel(device.lastSeenAt)} ${formatTime(device.lastSeenAt)}`
                            : `配对于 ${formatDateLabel(device.pairedAt)} ${formatTime(device.pairedAt)}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm is-danger-text"
                        disabled={syncBusy}
                        onClick={() => void revokePairedDevice(device.deviceId)}
                      >
                        移除
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          <p className="settings-note">
            需与手机连同一 Wi-Fi；首次开启 Windows 可能弹出防火墙提示，请允许『专用网络』。
          </p>
        </section>

        <LocalAiSection />

        <section className="settings-card">
          <header className="settings-head">
            <h2>连接与密钥</h2>
            <p>文字、图片、语音可以分别接入不同的服务商。</p>
          </header>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>{aiStatusLabel(aiStatus)}</strong>
              <p>没有配置时，日程解析使用本机规则，不会联网。</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAiSettings}>
              管理连接
            </button>
          </div>
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>目标与定时跟进</h2>
            <p>你可以让助理按每天、每周或固定间隔回来检查进度；它也会在对话里根据需要建立跟进目标。</p>
          </header>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>定时跟进</strong>
              <p>目标到点后，助理会自动写一条进度汇报到对话里，也可以手动立即跟进。</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('goals')}>
              打开目标
            </button>
          </div>
        </section>

        <section className="settings-card">
          <header className="settings-head">
            <h2>数据与隐私</h2>
            <p>日程、记忆与布局都保存在本机用户数据目录。</p>
          </header>
          <p className="settings-note">
            语音仅在识别时临时使用；获取的原始截图会保存在本机存档目录以便随时核对原图，过期或内容重复时自动删除。
            没有配置 AI 服务时，除本地规则解析外不会联网。对话摘要、记忆与回顾记录同样只保存在本机。
          </p>
          <div className="settings-row">
            <div className="settings-row-copy">
              <strong>重置本地记录</strong>
              <p>
                清空本机保存的所有日程、对话、目标、长期记忆、暗房记录、桌面监听日志、习惯打卡与原始截图；
                保留 AI 连接密钥、本地模型与界面偏好设置。
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm is-danger-text"
              disabled={resetBusy}
              onClick={() => {
                setResetTip(undefined)
                setResetError(undefined)
                setConfirmReset(true)
              }}
            >
              重置本地记录
            </button>
          </div>
          {confirmReset && (
            <div className="settings-danger-confirm" role="alertdialog" aria-label="确认重置本地记录">
              <div>
                <strong>确认清空所有本地记录？</strong>
                <p>
                  此操作不可撤销，所有本地日程、对话历史、目标、长期记忆、随想、暗房碎片、习惯打卡与原始截图将被永久清除。
                  AI 密钥与偏好设置不受影响。
                </p>
              </div>
              <div className="settings-danger-confirm-actions">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={resetBusy}
                  onClick={() => setConfirmReset(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={resetBusy}
                  onClick={() => void handleResetLocalRecords()}
                >
                  <Icon name="trash" size={14} />
                  {resetBusy ? '正在重置…' : '确认重置'}
                </button>
              </div>
            </div>
          )}
          {resetTip && <p className="settings-note">{resetTip}</p>}
          {resetError && <p className="settings-note is-danger">{resetError}</p>}
        </section>
      </div>

      {shotLightbox && (
        <div
          className="px-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="原始截图预览"
          onClick={() => setShotLightbox(undefined)}
        >
          <div className="px-lightbox-inner pixel-panel" onClick={(e) => e.stopPropagation()}>
            <div className="px-lightbox-bar">
              <span className="px-lightbox-title">{shotLightbox.title}</span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => void window.pa.screenshots?.openInFolder?.(shotLightbox.id)}
              >
                定位原文件
              </button>
              <button
                type="button"
                className="pixel-btn px-chip-close px-lightbox-close"
                aria-label="关闭预览"
                onClick={() => setShotLightbox(undefined)}
              >
                ✕
              </button>
            </div>
            <img src={shotLightbox.url} alt={shotLightbox.title} />
          </div>
        </div>
      )}
    </main>
  )
}

function shotSourceLabel(source: ScreenshotRecordDto['source']): string {
  if (source === 'monitor') return '桌面监听'
  if (source === 'scan') return '桌面扫描'
  if (source === 'ufo') return 'UFO 捕获'
  return '对话截图'
}

function formatShotSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function ScreenshotGalleryItem({
  item,
  onPreview,
  onOpenFolder,
  onDelete
}: {
  readonly item: ScreenshotRecordDto
  readonly onPreview: (url: string) => void
  readonly onOpenFolder: () => void
  readonly onDelete: () => Promise<void>
}): React.ReactElement {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void resolveMediaPreviewUrl(item.screenshotId).then((resolved) => {
      if (active) setUrl(resolved)
    })
    return () => {
      active = false
    }
  }, [item.screenshotId])

  return (
    <article className="shot-card">
      <button
        type="button"
        className="shot-thumb-btn"
        disabled={!url}
        title="点击放大查看原始截图"
        onClick={() => {
          if (url) onPreview(url)
        }}
      >
        {url ? <img src={url} alt={item.summary} /> : <span className="shot-thumb-loading">加载中…</span>}
      </button>
      <div className="shot-card-body">
        <div className="shot-card-top">
          <span className="shot-source-tag">{shotSourceLabel(item.source)}</span>
          <span className="shot-size">{formatShotSize(item.byteSize)}</span>
        </div>
        <strong className="shot-summary" title={item.summary}>
          {item.summary}
        </strong>
        <span className="shot-expiry">
          {formatDateLabel(item.expiresAt)} {formatTime(item.expiresAt)} 后自动删除
        </span>
        <div className="shot-card-actions">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={!url}
            onClick={() => {
              if (url) onPreview(url)
            }}
          >
            看大图
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onOpenFolder}>
            原文件
          </button>
          <button type="button" className="btn btn-quiet btn-sm is-danger-text" onClick={() => void onDelete()}>
            删除
          </button>
        </div>
      </div>
    </article>
  )
}

function Toggle({
  on,
  label,
  disabled,
  onClick
}: {
  readonly on: boolean
  readonly label: string
  readonly disabled?: boolean
  readonly onClick: () => void
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`switch ${on ? 'is-on' : ''}`}
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <span />
    </button>
  )
}
