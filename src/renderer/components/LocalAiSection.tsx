import React, { useEffect, useState } from 'react'
import type {
  LocalAiSettings,
  LocalAiStatusView,
  LocalAiTier,
  LocalVisionMode
} from '@shared/ipc-contracts'

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB'
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  }
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`
}

const VISION_MODE_OPTIONS: readonly { readonly value: LocalVisionMode; readonly label: string }[] = [
  { value: 'ocr_then_lite', label: '仅 OCR + 1.5B（最省内存）' },
  { value: 'auto_vl', label: '智能按需（无字走 VL-3B）' },
  { value: 'always_vl', label: '始终用 VL-3B' }
]

const IDLE_MINUTE_OPTIONS: readonly number[] = [3, 4, 5]
const IMAGE_EDGE_OPTIONS: readonly number[] = [768, 896, 1024]

export default function LocalAiSection(): React.ReactElement {
  const [view, setView] = useState<LocalAiStatusView | undefined>(undefined)
  const [busyTier, setBusyTier] = useState<LocalAiTier | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let active = true
    void window.pa.localAi
      ?.getStatus?.()
      .then((next) => {
        if (active && next) setView(next)
      })
      .catch(() => undefined)
    const off = window.pa.localAi?.onChanged?.((next) => {
      if (active) setView(next)
    })
    return () => {
      active = false
      off?.()
    }
  }, [])

  useEffect(() => {
    if (!view || view.engine.status !== 'running' || !view.engine.idleDeadlineAt) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [view?.engine.status, view?.engine.idleDeadlineAt])

  const patchSettings = async (patch: Partial<LocalAiSettings>): Promise<void> => {
    try {
      const next = await window.pa.localAi?.updateSettings?.(patch)
      if (next) setView(next)
    } catch {
      // 忽略瞬时更新异常
    }
  }

  const downloadModel = async (tier: LocalAiTier): Promise<void> => {
    setBusyTier(tier)
    try {
      const next = await window.pa.localAi?.downloadModel?.(tier)
      if (next) setView(next)
    } finally {
      setBusyTier(null)
    }
  }

  const cancelDownload = async (tier: LocalAiTier): Promise<void> => {
    const next = await window.pa.localAi?.cancelDownload?.(tier)
    if (next) setView(next)
  }

  const removeModel = async (tier: LocalAiTier): Promise<void> => {
    setBusyTier(tier)
    try {
      const next = await window.pa.localAi?.removeModel?.(tier)
      if (next) setView(next)
    } finally {
      setBusyTier(null)
    }
  }

  const unloadEngine = async (): Promise<void> => {
    const next = await window.pa.localAi?.unload?.()
    if (next) setView(next)
  }

  if (!view) {
    return (
      <section className="settings-card">
        <header className="settings-head">
          <h2>本地内置 AI 引擎</h2>
          <p>正在读取本机模型与硬件状态…</p>
        </header>
      </section>
    )
  }

  const { settings, engine, hardware, models } = view
  const vlModel = models.find((m) => m.tier === 'vl')
  const vlInstalled = vlModel?.status === 'installed'
  const effectiveThreads =
    settings.cpuThreadLimit > 0 ? settings.cpuThreadLimit : hardware.recommendedThreads
  const remainMin =
    engine.idleDeadlineAt && engine.idleDeadlineAt > now
      ? Math.max(1, Math.ceil((engine.idleDeadlineAt - now) / 60_000))
      : undefined

  const engineStatusText =
    engine.status === 'running'
      ? `运行中（${engine.activeTier === 'vl' ? 'Qwen2.5-VL-3B' : 'Qwen2.5-1.5B'}${remainMin ? ` · 闲置约 ${remainMin} 分钟后自动释放` : ''}）`
      : engine.status === 'starting'
        ? '正在按需唤醒模型…'
        : engine.status === 'error'
          ? `异常：${engine.lastError ?? '启动失败'}`
          : '已休眠（常驻 0 内存占用）'

  return (
    <section className="settings-card">
      <header className="settings-head">
        <h2>本地内置 AI 引擎</h2>
        <p>
          完全离线运行：平时常驻 0 占用，仅在本地模式下发消息时按需拉起，闲置 {settings.idleUnloadMinutes} 分钟自动释放全部内存。
        </p>
      </header>

      <div className="local-ai-status-bar">
        <div className="local-ai-status-copy">
          <div className="local-ai-status-line">
            <span className={`local-ai-dot is-${engine.status}`} aria-hidden="true" />
            <strong>{engineStatusText}</strong>
          </div>
          <span>
            本机硬件：{hardware.totalMemoryGb} GB 内存 · {hardware.cpuCores} 核 CPU（默认限制 {effectiveThreads} 核防卡顿）
          </span>
        </div>
        <div className="local-ai-status-actions">
          {engine.status !== 'stopped' && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void unloadEngine()}>
              立即释放内存
            </button>
          )}
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => void window.pa.localAi?.openModelsDir?.()}
          >
            模型目录
          </button>
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>启用内置本地 AI 解析</strong>
          <p>开启后，本地模式（未连接云端 AI 时）优先使用已下载的本地小模型回答问题与整理日程，未下载或异常时自动回退本地规则。</p>
        </div>
        <button
          type="button"
          className={`switch ${settings.enabled ? 'is-on' : ''}`}
          aria-pressed={settings.enabled}
          aria-label="切换启用内置本地 AI"
          onClick={() => void patchSettings({ enabled: !settings.enabled })}
        >
          <span />
        </button>
      </div>

      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>闲置自动卸载释放内存</strong>
          <p>对话结束后超过设定时长无请求，自动关闭本地引擎子进程，恢复 0 内存占用。</p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="闲置自动释放时长">
          {IDLE_MINUTE_OPTIONS.map((min) => (
            <button
              key={min}
              type="button"
              role="radio"
              aria-checked={settings.idleUnloadMinutes === min}
              className={settings.idleUnloadMinutes === min ? 'is-active' : ''}
              onClick={() => void patchSettings({ idleUnloadMinutes: min })}
            >
              {min} 分钟
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>降低后台优先级并限制线程</strong>
          <p>开启后将推理线程限制为 {hardware.recommendedThreads} 核（总计 {hardware.cpuCores} 核的一半）并降低进程优先级，避免前台操作掉帧。</p>
        </div>
        <button
          type="button"
          className={`switch ${settings.lowPriority ? 'is-on' : ''}`}
          aria-pressed={settings.lowPriority}
          aria-label="切换降低后台优先级"
          onClick={() => void patchSettings({ lowPriority: !settings.lowPriority })}
        >
          <span />
        </button>
      </div>

      <div className="local-ai-tier-grid">
        {models.map((model) => {
          const isVl = model.tier === 'vl'
          const downloading = model.status === 'downloading'
          const installed = model.status === 'installed'
          return (
            <article key={model.tier} className={`local-ai-tier-card ${installed ? 'is-installed' : ''}`}>
              <div className="local-ai-tier-head">
                <div>
                  <strong>{model.displayName}</strong>
                  <span className="local-ai-tier-tag">
                    {isVl ? '深度识图 · 可选' : '默认轻量 · 推荐'}
                  </span>
                </div>
                <span className="local-ai-tier-size">
                  {installed ? `已占用 ${formatBytes(model.installedBytes)}` : `约 ${model.approxDiskMb} MB`}
                </span>
              </div>
              <p className="local-ai-tier-desc">{model.summary}</p>
              {isVl && !hardware.vlRecommended && (
                <p className="local-ai-tier-warn">
                  当前可用总内存低于 16 GB，仅建议在需要识别无文字图片时按需下载，日常保持使用默认轻量档 + RapidOCR 即可。
                </p>
              )}
              {downloading && (
                <div className="local-ai-progress">
                  <div className="local-ai-progress-bar">
                    <i style={{ width: `${model.progressPercent}%` }} />
                  </div>
                  <span>
                    {model.stageText ?? '下载中…'} {model.progressPercent}%
                    {model.totalBytes > 0 ? `（${formatBytes(model.downloadedBytes)} / ${formatBytes(model.totalBytes)}）` : ''}
                  </span>
                </div>
              )}
              {model.status === 'error' && model.errorText && (
                <p className="settings-note is-danger">下载未完成：{model.errorText}</p>
              )}
              <div className="local-ai-tier-actions">
                {downloading ? (
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => void cancelDownload(model.tier)}
                  >
                    取消下载
                  </button>
                ) : installed ? (
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm is-danger-text"
                    disabled={busyTier === model.tier}
                    onClick={() => void removeModel(model.tier)}
                  >
                    删除模型
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyTier === model.tier}
                    onClick={() => void downloadModel(model.tier)}
                  >
                    {model.status === 'error' ? '继续下载' : '一键下载'}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>本地图片解析策略</strong>
          <p>
            {vlInstalled
              ? '默认仅用 RapidOCR（~150 MB）提字再交 1.5B 整理；切为“智能按需”可在无文字图片时自动唤醒 VL-3B。'
              : '未下载 VL-3B 时自动走 RapidOCR 提字 + 1.5B / 本地规则整理（约 0.5 秒出字，极省内存）。'}
          </p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="本地图片解析策略">
          {VISION_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={settings.visionMode === opt.value}
              className={settings.visionMode === opt.value ? 'is-active' : ''}
              disabled={opt.value !== 'ocr_then_lite' && !vlInstalled}
              onClick={() => void patchSettings({ visionMode: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {vlInstalled && settings.visionMode !== 'ocr_then_lite' && (
        <div className="settings-row">
          <div className="settings-row-copy">
            <strong>VL-3B 识图分辨率上限</strong>
            <p>推理前自动将图片长边压缩至此尺寸内，可显著降低内存峰值与推理耗时。</p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="VL-3B 图片压缩尺寸">
            {IMAGE_EDGE_OPTIONS.map((edge) => (
              <button
                key={edge}
                type="button"
                role="radio"
                aria-checked={settings.maxImageEdgePx === edge}
                className={settings.maxImageEdgePx === edge ? 'is-active' : ''}
                onClick={() => void patchSettings({ maxImageEdgePx: edge })}
              >
                {edge} px
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
