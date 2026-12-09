import React, { useEffect, useRef, useState } from 'react'
import { formatDateLabel, formatRange } from '@shared/time-kit'
import { useScheduleStore } from '../stores/schedule-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useAgentStore } from '../stores/agent-store'
import { formatDuration } from '../schedule-insights'
import { resolveMediaPreviewUrl } from '../media-preview-cache'
import EventForm from './EventForm'
import Icon from './Icon'

interface EventDetailProps {
  readonly onClose: () => void
}

export default function EventDetail({ onClose }: EventDetailProps): React.ReactElement | null {
  const detail = useScheduleStore((state) => state.detail)
  const updateEvent = useScheduleStore((state) => state.updateEvent)
  const cancelEvent = useScheduleStore((state) => state.cancelEvent)
  const navigate = useNavigationStore((state) => state.navigate)
  const setSeedPrompt = useAgentStore((state) => state.setSeedPrompt)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [conflictTip, setConflictTip] = useState<string | undefined>(undefined)
  const [shotUrl, setShotUrl] = useState<string | null>(null)
  const [shotLoaded, setShotLoaded] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [onClose])

  useEffect(() => {
    if (copied === 'idle') return
    const timer = window.setTimeout(() => setCopied('idle'), 2_000)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    setEditing(false)
    setConfirmDelete(false)
    setConflictTip(undefined)
    setLightboxOpen(false)
  }, [detail?.eventId])

  useEffect(() => {
    const mediaId = detail?.sourceMediaId
    if (!mediaId) {
      setShotUrl(null)
      setShotLoaded(false)
      return
    }
    let active = true
    setShotLoaded(false)
    void resolveMediaPreviewUrl(mediaId).then((url) => {
      if (!active) return
      setShotUrl(url)
      setShotLoaded(true)
    })
    return () => {
      active = false
    }
  }, [detail?.sourceMediaId])

  useEffect(() => {
    if (!confirmDelete) return undefined
    const timer = window.setTimeout(() => setConfirmDelete(false), 3_500)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  if (!detail) return null

  const adjust = (): void => {
    setSeedPrompt(`把《${detail.title}》调整为 `)
    navigate('agent')
    onClose()
  }

  const copy = async (): Promise<void> => {
    const lines = [
      detail.title,
      `${formatDateLabel(detail.startAt)} ${formatRange(detail.startAt, detail.endAt)}`,
      detail.location ? `地点：${detail.location}` : '',
      detail.note ? `备注：${detail.note}` : ''
    ].filter((line) => line.length > 0)
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    await cancelEvent(detail.eventId)
    setSaving(false)
  }

  return (
    <div className="drawer-layer" onClick={onClose}>
      <aside
        className="event-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="事项详情"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="drawer-head">
          <span className="eyebrow">{editing ? 'EDIT EVENT' : 'EVENT'}</span>
          <button type="button" className="icon-button" ref={closeButtonRef} onClick={onClose} aria-label="关闭详情">
            <Icon name="close" size={18} />
          </button>
        </header>

        {editing ? (
          <>
            <h2 className="drawer-title">编辑日程</h2>
            <EventForm
              initial={{
                title: detail.title,
                startAt: detail.startAt,
                endAt: detail.endAt,
                location: detail.location ?? '',
                note: detail.note ?? ''
              }}
              submitLabel="保存修改"
              busy={saving}
              onCancel={() => setEditing(false)}
              onSubmit={async (values) => {
                setSaving(true)
                const outcome = await updateEvent({
                  eventId: detail.eventId,
                  title: values.title,
                  startAt: values.startAt,
                  endAt: values.endAt,
                  location: values.location ?? '',
                  note: values.note ?? ''
                })
                setSaving(false)
                if (!outcome) {
                  return useScheduleStore.getState().error ?? '保存失败，请重试'
                }
                setEditing(false)
                setConflictTip(
                  outcome.conflicts.length > 0 ? `与 ${outcome.conflicts.length} 项时间重叠` : undefined
                )
                return undefined
              }}
            />
          </>
        ) : (
          <>
            <h2 className="drawer-title">{detail.title}</h2>

            {conflictTip && <p className="drawer-conflict-tip">{conflictTip}</p>}

            <div className="drawer-time">
              <span className="drawer-date">{formatDateLabel(detail.startAt)}</span>
              <span className="drawer-range">{formatRange(detail.startAt, detail.endAt)}</span>
              <span className="drawer-duration">{formatDuration(detail.endAt - detail.startAt)}</span>
            </div>

            <div className="drawer-chips">
              <span className={`chip ${detail.hasConflict ? 'is-warn' : 'is-ok'}`}>
                {detail.hasConflict ? '时间重叠' : '无冲突'}
              </span>
              <span className="chip">{reminderText(detail.reminderStatus)}</span>
              <span className="chip">{modalityText(detail.sourceModality)}</span>
              {detail.importSourceLabel && (
                <span className="chip" title={detail.importSourceLabel}>
                  {detail.importSourceLabel}
                </span>
              )}
            </div>

            <dl className="drawer-fields">
              <div>
                <dt>
                  <Icon name="pin" size={15} />
                  地点
                </dt>
                <dd>{detail.location || '未填写'}</dd>
              </div>
              <div>
                <dt>
                  <Icon name="note" size={15} />
                  备注
                </dt>
                <dd>{detail.note || '未填写'}</dd>
              </div>
              <div>
                <dt>
                  <Icon name="clock" size={15} />
                  记录时间
                </dt>
                <dd>{formatDateLabel(detail.createdAt)} 创建</dd>
              </div>
              <div>
                <dt>
                  <Icon name="refresh" size={15} />
                  最近更新
                </dt>
                <dd>{formatDateLabel(detail.updatedAt)}</dd>
              </div>
            </dl>

            {detail.sourceMediaId && (
              <div className="drawer-shot-card">
                <div className="drawer-shot-head">
                  <strong>原始截图</strong>
                  <div className="drawer-shot-actions">
                    {shotUrl && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => setLightboxOpen(true)}
                      >
                        查看大图
                      </button>
                    )}
                    {shotUrl && detail.sourceMediaId.startsWith('img_shot_') && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => void window.pa.screenshots?.openInFolder?.(detail.sourceMediaId!)}
                      >
                        定位原文件
                      </button>
                    )}
                  </div>
                </div>
                {shotUrl ? (
                  <button
                    type="button"
                    className="drawer-shot-thumb-btn"
                    title="点击放大查看原始截图"
                    onClick={() => setLightboxOpen(true)}
                  >
                    <img src={shotUrl} alt="事项关联的原始截图" />
                  </button>
                ) : (
                  <p className="drawer-shot-expired">
                    {shotLoaded ? '关联的原始截图已过期，系统已自动清理' : '正在加载原始截图…'}
                  </p>
                )}
              </div>
            )}

            <footer className="drawer-actions">
              <button
                type="button"
                className="btn btn-quiet btn-sm is-danger-text"
                disabled={saving}
                onClick={() => void handleDelete()}
              >
                <Icon name="trash" size={15} />
                {confirmDelete ? '确认删除' : '删除'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                编辑
              </button>
              <button
                type="button"
                className={`btn btn-ghost btn-sm ${copied === 'fail' ? 'is-danger-text' : ''}`}
                onClick={() => void copy()}
              >
                <Icon name={copied === 'ok' ? 'check' : 'note'} size={15} />
                {copied === 'ok' ? '已复制' : copied === 'fail' ? '复制失败' : '复制'}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={adjust}>
                <Icon name="spark" size={15} />
                让助理调整
              </button>
            </footer>
          </>
        )}
      </aside>

      {lightboxOpen && shotUrl && (
        <div
          className="px-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="原始截图放大预览"
          onClick={(e) => {
            e.stopPropagation()
            setLightboxOpen(false)
          }}
        >
          <div className="px-lightbox-inner pixel-panel" onClick={(e) => e.stopPropagation()}>
            <div className="px-lightbox-bar">
              {detail.sourceMediaId?.startsWith('img_shot_') && (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => void window.pa.screenshots?.openInFolder?.(detail.sourceMediaId!)}
                >
                  定位原文件
                </button>
              )}
              <button
                type="button"
                className="pixel-btn px-chip-close px-lightbox-close"
                aria-label="关闭预览"
                onClick={() => setLightboxOpen(false)}
              >
                ✕
              </button>
            </div>
            <img src={shotUrl} alt="事项关联的原始截图" />
          </div>
        </div>
      )}
    </div>
  )
}

function modalityText(modality: string): string {
  if (modality === 'voice') return '语音录入'
  if (modality === 'image') return '图片识别'
  if (modality === 'composite') return '组合输入'
  return '文字录入'
}

function reminderText(status: string): string {
  if (status === 'reminded') return '已提醒'
  if (status === 'ignored') return '已忽略提醒'
  return '等待提醒'
}
