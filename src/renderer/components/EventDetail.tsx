import React, { useEffect, useRef, useState } from 'react'
import { DEADLINE_INTERVAL_PRESETS } from '@shared/reminder/deadline-reminder'
import { formatDateLabel, formatTime, isSameDay } from '@shared/time-kit'
import { useScheduleStore } from '../stores/schedule-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useAgentStore } from '../stores/agent-store'
import { formatDuration } from '../schedule-insights'
import { dateWithWeekday, dateWithYear, eventWeekStart, eventWhen } from '../schedule-display'
import { useImportStore } from '../stores/import-store'
import { resolveMediaPreviewUrl } from '../media-preview-cache'
import EventForm from './EventForm'
import SourceProof from './SourceProof'
import Icon from './Icon'
import DrawerLayer from './DrawerLayer'
import PageHelp from './PageHelp'

interface EventDetailProps {
  readonly onClose: () => void
}

export default function EventDetail({ onClose }: EventDetailProps): React.ReactElement | null {
  const detail = useScheduleStore((state) => state.detail)
  const expandEvidence = useScheduleStore((state) => state.expandEvidence)
  const updateEvent = useScheduleStore((state) => state.updateEvent)
  const cancelEvent = useScheduleStore((state) => state.cancelEvent)
  const navigate = useNavigationStore((state) => state.navigate)
  const setSeedPrompt = useAgentStore((state) => state.setSeedPrompt)
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle')
  const [detailCopied, setDetailCopied] = useState<'idle' | 'ok' | 'fail'>('idle')
  const [actionError, setActionError] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [conflictTip, setConflictTip] = useState<string | undefined>(undefined)
  const [shotUrl, setShotUrl] = useState<string | null>(null)
  const [shotLoaded, setShotLoaded] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editButtonRef.current?.focus({ preventScroll: true })
    wasEditing.current = editing
  }, [editing])

  useEffect(() => {
    if (copied === 'idle') return
    const timer = window.setTimeout(() => setCopied('idle'), 2_000)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (detailCopied === 'idle') return
    const timer = window.setTimeout(() => setDetailCopied('idle'), 2_000)
    return () => window.clearTimeout(timer)
  }, [detailCopied])

  useEffect(() => {
    setEditing(false)
    setConfirmDelete(false)
    setConflictTip(undefined)
    setActionError(undefined)
    setLightboxOpen(false)
    setDetailCopied('idle')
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
      eventWhen(detail),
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

  const copyDetailOnly = async (): Promise<void> => {
    const text = detail.note?.trim()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setDetailCopied('ok')
    } catch {
      setDetailCopied('fail')
    }
  }

  const trimmedNote = detail.note?.trim() ?? ''

  const handleDelete = async (): Promise<void> => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    const deleted = await cancelEvent(detail.eventId)
    if (!deleted) {
      setConfirmDelete(false)
      setActionError(useScheduleStore.getState().error ?? '删除失败，请重试')
    }
    setSaving(false)
  }

  const edit = (): void => {
    setActionError(undefined)
    setConfirmDelete(false)
    setEditing(true)
  }

  return (
    <DrawerLayer label={editing ? '编辑日程' : '事项详情'} busy={saving} onDismiss={onClose}
      onEscape={() => {
        if (lightboxOpen) setLightboxOpen(false)
        else if (editing) setEditing(false)
        else if (confirmDelete) setConfirmDelete(false)
        else onClose()
      }}>
      <aside className="event-drawer">
        <header className="drawer-head">
          {editing ? <h2 className="drawer-title">编辑日程</h2> : <span className="drawer-caption">事项详情</span>}
          <PageHelp topic="event"/>
          <button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label="关闭详情">
            <Icon name="close" size={18} />
          </button>
        </header>

        {editing ? (
          <>
            <EventForm
              initial={{
                title: detail.title,
                startAt: detail.startAt,
                endAt: detail.endAt,
                location: detail.location ?? '',
                note: detail.note ?? '',
                ...(detail.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
                ...(detail.deadlineAt !== undefined ? { deadlineAt: detail.deadlineAt } : {}),
                ...(detail.deadlineReminderIntervalHours !== undefined
                  ? { deadlineReminderIntervalHours: detail.deadlineReminderIntervalHours }
                  : {})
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
                  note: values.note ?? '',
                  ...(values.isDeadlineOnly !== undefined ? { isDeadlineOnly: values.isDeadlineOnly } : {}),
                  ...(values.deadlineAt !== undefined ? { deadlineAt: values.deadlineAt } : {}),
                  ...(values.deadlineReminderIntervalHours !== undefined
                    ? { deadlineReminderIntervalHours: values.deadlineReminderIntervalHours }
                    : {})
                })
                setSaving(false)
                if (!outcome) {
                  return useScheduleStore.getState().error ?? '保存失败，请重试'
                }
                if (useNavigationStore.getState().page === 'week' &&
                    (detail.startAt !== outcome.event.startAt || detail.endAt !== outcome.event.endAt)) {
                  const { week, load } = useScheduleStore.getState()
                  if (week && (outcome.event.startAt >= week.weekEndExclusive || outcome.event.endAt <= week.weekStart)) {
                    void load(eventWeekStart(outcome.event))
                  }
                  useImportStore.getState().setHighlight(outcome.eventId, Date.now() + 3_000)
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
              {detail.isDeadlineOnly ? (
                <>
                  <span className="drawer-date">
                    截止 {dateWithWeekday(detail.deadlineAt ?? detail.endAt)}
                  </span>
                  <span className="drawer-range">
                    {formatTime(detail.deadlineAt ?? detail.endAt)}
                  </span>
                </>
              ) : (
                <>
                  <span className="drawer-date">{dateWithWeekday(detail.startAt)}</span>
                  <span className="drawer-range">
                    {formatTime(detail.startAt)} – {!isSameDay(detail.startAt, detail.endAt) && `${dateWithYear(detail.endAt)} `}{formatTime(detail.endAt)}
                  </span>
                  <span className="drawer-duration">{formatDuration(detail.endAt - detail.startAt)}</span>
                </>
              )}
            </div>

            <div className="drawer-chips">
              {detail.isDeadlineOnly && <span className="chip is-warn">截止事项</span>}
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

            {trimmedNote.length > 0 && (
              <section className="drawer-detail-card" aria-label="安排详细内容">
                <header className="drawer-detail-head">
                  <span className="drawer-detail-title">
                    <Icon name="note" size={14} />
                    <strong>详细内容</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => void copyDetailOnly()}
                  >
                    {detailCopied === 'ok' ? '已复制 ✓' : detailCopied === 'fail' ? '复制失败' : '复制详情'}
                  </button>
                </header>
                <div className="drawer-detail-body">
                  {trimmedNote.split(/\r?\n/).map((line, lineIdx) => (
                    <p
                      key={lineIdx}
                      className={`drawer-detail-line ${isBulletLine(line) ? 'is-bullet' : ''}`}
                    >
                      {line.trim().length > 0 ? renderTextWithLinks(line) : '\u00A0'}
                    </p>
                  ))}
                </div>
              </section>
            )}

            <dl className="drawer-fields">
              {detail.isDeadlineOnly && (
                <div>
                  <dt>
                    <Icon name="clock" size={15} />
                    提醒频率
                  </dt>
                  <dd>
                    <select
                      className="drawer-inline-select"
                      aria-label="调整截止提醒频率"
                      disabled={saving}
                      value={
                        detail.deadlineReminderIntervalHours !== undefined
                          ? String(detail.deadlineReminderIntervalHours)
                          : ''
                      }
                      onChange={(event) => {
                        const val = event.target.value
                        void (async () => {
                          setSaving(true)
                          setActionError(undefined)
                          const result = await updateEvent({
                            eventId: detail.eventId,
                            deadlineReminderIntervalHours: val === '' ? null : Number(val)
                          })
                          if (!result) setActionError(useScheduleStore.getState().error ?? '提醒频率修改失败')
                          setSaving(false)
                        })()
                      }}
                    >
                      <option value="">跟随全局设置</option>
                      {DEADLINE_INTERVAL_PRESETS.map((preset) => (
                        <option key={preset.hours} value={String(preset.hours)}>
                          {preset.label}
                        </option>
                      ))}
                      <option value="0">仅截止前 10 分钟提醒一次</option>
                    </select>
                  </dd>
                </div>
              )}
              <div>
                <dt>
                  <Icon name="pin" size={15} />
                  地点
                </dt>
                <dd>{detail.location || '未填写'}</dd>
              </div>
              {trimmedNote.length === 0 && (
                <div>
                  <dt>
                    <Icon name="note" size={15} />
                    详细内容
                  </dt>
                  <dd className="drawer-empty-detail">
                    <span>未填写</span>
                    <button type="button" className="drawer-inline-add" disabled={saving} onClick={edit}>
                      添加
                    </button>
                  </dd>
                </div>
              )}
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

            <SourceProof key={detail.eventId} evidence={detail.evidence} mediaId={detail.sourceMediaId} expanded={expandEvidence} />
            {expandEvidence && !detail.evidence && !detail.sourceMediaId && (
              <p className="drawer-shot-expired">原消息已移除，或这条旧日程没有来源记录。</p>
            )}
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

            {actionError && <p className="drawer-edit-error" role="alert">{actionError}</p>}
            <footer className="drawer-actions">
              <button
                type="button"
                className={confirmDelete ? 'btn btn-danger btn-sm' : 'btn btn-quiet btn-sm is-danger-text'}
                disabled={saving}
                onClick={() => void handleDelete()}
              >
                <Icon name="trash" size={15} />
                {confirmDelete ? '确认删除' : '删除'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" ref={editButtonRef} disabled={saving} onClick={edit}>
                <Icon name="pencil" size={15} />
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
              <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={adjust}>
                <Icon name="bubble" size={15} />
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
                <Icon name="close" size={16} />
              </button>
            </div>
            <img src={shotUrl} alt="事项关联的原始截图" />
          </div>
        </div>
      )}
    </DrawerLayer>
  )
}

function isBulletLine(line: string): boolean {
  return /^\s*(?:[-*•·]|\d+[.)、])\s+/.test(line)
}

function renderTextWithLinks(line: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s<>"')\]]+)/gi
  const parts = line.split(urlRegex)
  if (parts.length <= 1) return line
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <button
          key={idx}
          type="button"
          className="drawer-detail-link"
          onClick={() => void window.pa.desktop?.openExternal?.(part)}
        >
          {part}
        </button>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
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
