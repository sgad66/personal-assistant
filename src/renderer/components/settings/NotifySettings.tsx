import React, { useEffect, useState } from 'react'
import type {
  CareSettingsView,
  DesktopMonitorSettings,
  MonitorViewDto,
  ProactivePace,
  ProactiveSettings,
  ProactiveView
} from '@shared/ipc-contracts'
import {
  DEADLINE_INTERVAL_PRESETS,
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME
} from '@shared/reminder/deadline-reminder'
import { PROACTIVE_PRESETS } from '@shared/proactive/pacing'
import { STATION_INTERVALS, STATION_NOTIFICATIONS, type StationSettings } from '@shared/connectors'
import { REMINDER_PRESENTATIONS, type ReminderPresentation } from '@shared/reminder/presentation'
import Toggle from './Toggle'
import { useNavigationStore } from '../../stores/navigation-store'

const PACE_OPTIONS: readonly ProactivePace[] = ['minimal', 'gentle', 'normal']
const REMINDER_LABELS: Record<ReminderPresentation, string> = {
  automatic: '自动',
  in_app: '应用内弹窗',
  system_notification: '系统通知'
}
const REMINDER_DESCRIPTIONS: Record<ReminderPresentation, string> = {
  automatic: '使用应用内弹窗，应用在后台或处于专注模式时也会发送系统通知。',
  in_app: '在应用内查看提醒。应用在后台时，提醒会等你回来查看。',
  system_notification: '通过电脑的通知中心提醒。点击通知可回到应用处理日程。'
}

const CHECKIN_PRESETS: readonly { readonly key: string; readonly label: string; readonly times: readonly string[] }[] = [
  { key: '1', label: '每天 1 次（20:00）', times: ['20:00'] },
  { key: '2', label: '每天 2 次（10:00 · 20:00）', times: ['10:00', '20:00'] },
  { key: '3', label: '每天 3 次（10:00 · 14:00 · 20:00）', times: ['10:00', '14:00', '20:00'] }
]

function checkinPresetKeyOf(times: readonly string[] | undefined): string {
  const count = times?.length ?? 3
  if (count <= 1) return '1'
  if (count === 2) return '2'
  return '3'
}

function StationPreferences(): React.ReactElement {
  const [settings, setSettings] = useState<StationSettings>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.pa.connectors.getView().then(view => {
      if (view.station) setSettings(view.station)
      else setError('请从系统托盘退出并重新启动助手，以启用监控站设置。')
    }).catch(() => setError('读取监控站设置失败。'))
  }, [])

  async function save(next: StationSettings) {
    setSaving(true)
    setError('')
    try {
      const result = await window.pa.connectors.setStation(next)
      setSettings(result.view.station)
      if (!result.ok) setError(result.message)
    } catch {
      setError('保存监控站设置失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  return <section className="settings-card" aria-label="监控站">
    <header className="settings-head">
      <h2>监控站</h2>
      <p>统一检查 GitHub 仓库、订阅源、已登录的微信公众号和已连接的邮箱。通过「消息接入」连接的邮箱仍会每 2 分钟收信。</p>
    </header>
    <div className="settings-row">
      <div className="settings-row-copy">
        <strong>监测频率</strong>
        <p>{settings?.intervalMinutes ? '助手运行时自动检查，也可以随时手动监测。' : '在监控站点击「立即监测」时检查全部来源。'}</p>
      </div>
      <select className="monitor-select" aria-label="监控站监测频率" value={settings?.intervalMinutes ?? 0}
        disabled={!settings || saving} onChange={e => settings && void save({
          ...settings, intervalMinutes: Number(e.target.value) as StationSettings['intervalMinutes']
        })}>
        {Object.entries(STATION_INTERVALS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    <div className="settings-row">
      <div className="settings-row-copy">
        <strong>通知方式</strong>
        <p>新消息会在监控站图标上显示红点，打开监控站后清除。</p>
      </div>
      <select className="monitor-select" aria-label="监控站通知方式" value={settings?.notification ?? 'station'}
        disabled={!settings || saving} onChange={e => settings && void save({
          ...settings, notification: e.target.value as StationSettings['notification']
        })}>
        {Object.entries(STATION_NOTIFICATIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {error && <p className="settings-note is-danger" role="alert">{error}</p>}
  </section>
}

export default function NotifySettings(): React.ReactElement {
  const [proactiveView, setProactiveView] = useState<ProactiveView | undefined>(undefined)
  const [careSettings, setCareSettings] = useState<CareSettingsView | undefined>(undefined)
  const [monitorView, setMonitorView] = useState<MonitorViewDto | undefined>(undefined)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [checkinTip, setCheckinTip] = useState<string | undefined>(undefined)
  const [reminderSaving, setReminderSaving] = useState(false)
  const [reminderError, setReminderError] = useState('')

  useEffect(() => {
    let active = true
    void window.pa.proactive
      ?.getView?.()
      .then((view) => {
        if (active) setProactiveView(view)
      })
      .catch(() => { if (active) setReminderError('暂时无法读取提醒设置。') })
    void window.pa.care
      ?.getSettings?.()
      .then((settings) => {
        if (active) setCareSettings(settings)
      })
      .catch(() => {})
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

  const patchProactive = async (patch: Partial<ProactiveSettings>): Promise<void> => {
    try {
      const next = await window.pa.proactive?.updateSettings?.(patch)
      if (next) setProactiveView(next)
    } catch {
      if (patch.scheduleReminderPresentation !== undefined) {
        setReminderError('提醒方式保存失败，请重试。')
      }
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

  const changeReminderPresentation = async (presentation: ReminderPresentation): Promise<void> => {
    setReminderSaving(true)
    setReminderError('')
    await patchProactive({ scheduleReminderPresentation: presentation })
    setReminderSaving(false)
  }

  const patchMonitor = async (patch: Partial<DesktopMonitorSettings>): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setCheckinTip(undefined)
    try {
      setMonitorView(await window.pa.monitor.updateSettings(patch))
    } catch (error) {
      setCheckinTip(error instanceof Error ? error.message : '更新询问设置失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  const runCheckinTest = async (): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setCheckinTip(undefined)
    try {
      const notice = await window.pa.monitor.checkinNow()
      setCheckinTip(`已发送：${notice.title}，可在「对话」页查看并回复`)
      setMonitorView(await window.pa.monitor.getState())
    } catch (error) {
      setCheckinTip(error instanceof Error ? error.message : '发起询问失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  const careOn = careSettings?.enabled ?? true
  const checkinOn = monitorView?.settings.checkinEnabled ?? true
  const reminderPresentation = proactiveView?.settings.scheduleReminderPresentation ?? 'automatic'

  return (
    <>
      <StationPreferences />
      <section className="settings-card">
        <header className="settings-head">
          <h2>防打扰</h2>
          <p>统一控制桌面监听、每日关怀、灵感提示等主动消息的间隔与上限，不影响日程提前提醒。</p>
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
            <strong>后台主动通知静音</strong>
            <p>例行询问、晚间回顾、桌面监听和灵感提示将静音。日程提前提醒仍会响铃。</p>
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
            <strong>专注护盾与节奏缓冲</strong>
            <p>专注时收起普通通知，结束后查看摘要。忙碌时可获得改期建议。</p>
          </div>
          <button className="btn btn-secondary btn-sm" type="button"
            onClick={() => useNavigationStore.getState().navigate('context', { contextTab: 'shield' })}>管理护盾</button>
        </div>
      </section>

      <section className="settings-card">
        <header className="settings-head">
          <h2>日程提醒</h2>
          <p>选择日程和截止事项的提醒方式。</p>
        </header>
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>提醒方式</strong>
            <p>{REMINDER_DESCRIPTIONS[reminderPresentation]}</p>
          </div>
          <select className="monitor-select" aria-label="日程提醒方式" value={reminderPresentation}
            disabled={!proactiveView || reminderSaving}
            onChange={(event) => {
              const presentation = REMINDER_PRESENTATIONS.find((option) => option === event.target.value)
              if (presentation) void changeReminderPresentation(presentation)
            }}
          >
            {REMINDER_PRESENTATIONS.map((presentation) => (
              <option key={presentation} value={presentation}>{REMINDER_LABELS[presentation]}</option>
            ))}
          </select>
        </div>
        {reminderError && <p className="settings-note is-danger" role="alert">{reminderError}</p>}
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>截止事项周期提醒</strong>
            <p>按此频率与时间提醒，直到截止或手动关闭；也可在单个事项中单独调整。</p>
          </div>
          <div className="monitor-controls">
            <select
              className="monitor-select"
              aria-label="截止事项提醒频率"
              value={proactiveView?.settings.deadlineReminderIntervalHours ?? DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS}
              onChange={(event) => void patchProactive({ deadlineReminderIntervalHours: Number(event.target.value) })}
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
                if (event.target.value) void patchProactive({ deadlineReminderTime: event.target.value })
              }}
            />
          </div>
        </div>
      </section>

      <section className="settings-card">
        <header className="settings-head">
          <h2>主动关怀</h2>
          <p>在「对话」页查看和回复定时消息。</p>
        </header>

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>每日回顾与关怀消息</strong>
            <p>{careOn ? '可单独关闭早间计划、晚间回顾或每周回顾。' : '已关闭每日回顾与关怀消息。'}</p>
          </div>
          <Toggle on={careOn} label="切换每日回顾与关怀消息" onClick={() => void patchCare({ enabled: !careOn })} />
        </div>

        {careOn && (
          <div className="care-chip-row" aria-label="每日关怀子开关">
            <button
              type="button"
              aria-pressed={careSettings?.morningEnabled ?? true}
              onClick={() => void patchCare({ morningEnabled: !(careSettings?.morningEnabled ?? true) })}
            >
              早间计划 {careSettings?.morningTime ?? '08:30'} · {(careSettings?.morningEnabled ?? true) ? '开' : '关'}
            </button>
            <button
              type="button"
              aria-pressed={careSettings?.eveningEnabled ?? true}
              onClick={() => void patchCare({ eveningEnabled: !(careSettings?.eveningEnabled ?? true) })}
            >
              晚间回顾 {careSettings?.eveningTime ?? '21:30'} · {(careSettings?.eveningEnabled ?? true) ? '开' : '关'}
            </button>
            <button
              type="button"
              aria-pressed={careSettings?.weeklyEnabled ?? true}
              onClick={() => void patchCare({ weeklyEnabled: !(careSettings?.weeklyEnabled ?? true) })}
            >
              每周回顾 · {(careSettings?.weeklyEnabled ?? true) ? '开' : '关'}
            </button>
          </div>
        )}

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>定时例行询问</strong>
            <p>
              {checkinOn
                ? `询问新日程与近期计划。当前时段：${(monitorView?.settings.checkinTimes ?? ['10:00', '14:00', '20:00']).join(' · ')}${
                    monitorView?.nextCheckinLabel ? `（下次 ${monitorView.nextCheckinLabel}）` : ''
                  }`
                : '已关闭定时例行询问'}
            </p>
          </div>
          <div className="monitor-controls">
            <select
              className="monitor-select"
              aria-label="每日例行询问次数"
              value={checkinPresetKeyOf(monitorView?.settings.checkinTimes)}
              disabled={monitorBusy || !checkinOn}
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
              on={checkinOn}
              label="切换定时例行询问"
              onClick={() => void patchMonitor({ checkinEnabled: !checkinOn })}
            />
          </div>
        </div>

        <div className="monitor-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={monitorBusy}
            onClick={() => void runCheckinTest()}
          >
            立即测试一次询问
          </button>
        </div>
        {checkinTip && <p className="settings-note">{checkinTip}</p>}
      </section>
    </>
  )
}
