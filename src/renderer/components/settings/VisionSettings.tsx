import React, { useEffect, useState } from 'react'
import type {
  DesktopMonitorSettings,
  MonitorViewDto,
  ProactiveView,
  ScreenshotArchiveView,
  ScreenshotRecordDto
} from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { invalidateMediaPreview, resolveMediaPreviewUrl } from '../../media-preview-cache'
import { useScheduleStore } from '../../stores/schedule-store'
import Toggle from './Toggle'

const MONITOR_INTERVAL_OPTIONS: readonly number[] = [10, 15, 20, 30, 60]

interface VisionSettingsProps {
  readonly onOpenAiSettings: () => void
}

export default function VisionSettings({ onOpenAiSettings }: VisionSettingsProps): React.ReactElement {
  const scheduleRevision = useScheduleStore(state => state.revision)
  const openDetail = useScheduleStore(state => state.openDetail)
  const [monitorView, setMonitorView] = useState<MonitorViewDto | undefined>(undefined)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [monitorTip, setMonitorTip] = useState<string | undefined>(undefined)
  const [proactiveView, setProactiveView] = useState<ProactiveView | undefined>(undefined)
  const [shotView, setShotView] = useState<ScreenshotArchiveView | undefined>(undefined)
  const [shotBusy, setShotBusy] = useState(false)
  const [shotTip, setShotTip] = useState<string | undefined>(undefined)
  const [shotLightbox, setShotLightbox] = useState<{ readonly url: string; readonly id: string; readonly title: string } | undefined>(undefined)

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
    let active = true
    const refresh = () => void window.pa.monitor
      .getState()
      .then((view) => {
        if (active) setMonitorView(view)
      })
      .catch(() => {})
    refresh()
    const unsubscribe = window.pa.app?.onAiConfigChanged?.(refresh)
    return () => { active = false; unsubscribe?.() }
  }, [scheduleRevision])

  useEffect(() => {
    let active = true
    void refreshShots()
    void window.pa.proactive
      ?.getView?.()
      .then((view) => {
        if (active) setProactiveView(view)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!shotLightbox) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setShotLightbox(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shotLightbox])

  const patchMonitor = async (patch: Partial<DesktopMonitorSettings>): Promise<void> => {
    if (monitorBusy) return
    setMonitorBusy(true)
    setMonitorTip(undefined)
    try {
      setMonitorView(await window.pa.monitor.updateSettings(patch))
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
      setMonitorView(await window.pa.monitor.getState())
      void refreshShots()
    } catch (error) {
      setMonitorTip(error instanceof Error ? error.message : '桌面扫描失败')
    } finally {
      setMonitorBusy(false)
    }
  }

  const watchOn = monitorView?.settings.screenWatchEnabled ?? true
  const reviewOn = monitorView?.settings.assistantReview ?? true
  const fileListEvents = monitorView?.fileListEvents ?? []

  return (
    <>
      <section className="settings-card">
        <header className="settings-head">
          <h2>桌面识别</h2>
          <p>应用在后台时，定时截取桌面并识别待办事项，忽略文件列表中的修改时间。</p>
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
            on={watchOn}
            label="切换后台桌面监听"
            onClick={() => void patchMonitor({ screenWatchEnabled: !watchOn })}
          />
        </div>

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>扫描间隔与自动安排</strong>
            <p>自动安排有明确时间的未来事项。通知频率沿用「提醒与打扰」的设置。</p>
          </div>
          <div className="monitor-controls">
            <select
              className="monitor-select"
              aria-label="扫描间隔"
              value={monitorView?.settings.intervalMinutes ?? 20}
              disabled={monitorBusy || !watchOn}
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

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>助手 AI 复核</strong>
            <p>
              {!reviewOn ? '已关闭复核，沿用桌面识别结果和本机筛选规则。'
                : monitorView?.reviewModel
                  ? `当前使用 ${monitorView.reviewModel}。复核只发送脱敏后的候选标题和时间，可能消耗模型额度。复核失败时不添加日程。`
                  : '当前使用本机规则。接入文字模型后，将自动发送脱敏后的候选标题和时间进行复核。'}
            </p>
          </div>
          <Toggle
            on={reviewOn}
            label="切换助手 AI 复核"
            onClick={() => void patchMonitor({ assistantReview: !reviewOn })}
          />
        </div>

        {monitorView && !monitorView.visionReady && (
          <div className="monitor-vision-hint">
            <span>当前尚未就绪视觉识别通道，桌面截屏识别需要先配置视觉模型。</span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={onOpenAiSettings}>
              去配置视觉模型
            </button>
          </div>
        )}

        <div className="monitor-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={monitorBusy}
            onClick={() => void runMonitorScanNow()}
          >
            立即扫描桌面
          </button>
        </div>

        {(monitorTip ?? monitorView?.state.lastScanSummary) && (
          <p className="settings-note">{monitorTip ?? monitorView?.state.lastScanSummary}</p>
        )}

        {fileListEvents.length > 0 && (
          <details className="monitor-file-review">
            <summary>疑似文件误报（{fileListEvents.length} 项）</summary>
            <p className="settings-note">这些日程可能来自文件列表。请在详情中核对，确认误报后再删除。</p>
            <ul className="monitor-log-list" aria-label="疑似文件误报">
              {fileListEvents.map(item => (
                <li key={item.eventId} className="monitor-log-item">
                  <span>{item.title}<br /><em>{formatDateLabel(item.startAt)} {formatTime(item.startAt)}</em></span>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => void openDetail(item.eventId, true)}>
                    查看详情
                  </button>
                </li>
              ))}
            </ul>
          </details>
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
            桌面监听、手动扫描和对话识别的原图会保存在本机。系统会清理重复截图，并在日程结束或取消后删除过期截图。
          </p>
        </header>

        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>本机存档</strong>
            <p>
              {shotView && shotView.items.length > 0
                ? `共 ${shotView.items.length} 张 · 占用 ${formatShotSize(shotView.totalBytes)}`
                : '暂无截图'}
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
              打开文件夹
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
    </>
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
