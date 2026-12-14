import React, { useState } from 'react'
import type { EventFeedback, WeekItem } from '@shared/domain/types'
import { LIMITS } from '@shared/schemas'
import { eventWhen } from '../schedule-display'
import DrawerLayer from './DrawerLayer'
import PageHelp from './PageHelp'
import Icon from './Icon'

const choices = [
  { status: 'done', label: '已完成', mark: '✓' },
  { status: 'partial', label: '部分完成', mark: '◐' },
  { status: 'unfinished', label: '未完成', mark: '○' }
] as const

export function weekEventTitle(item: WeekItem): string {
  const choice = choices.find(choice => choice.status === item.feedback?.status)
  return choice ? choice.mark + ' ' + item.title : item.title
}

export function useWeekFeedback(openDetail: (eventId: string) => void) {
  const [selected, setSelected] = useState<WeekItem>()

  function eventProps(item: WeekItem, closePicker?: () => void) {
    const status = choices.find(choice => choice.status === item.feedback?.status)?.label
    const hint = (status ? status + ' · ' : '') + '左键反馈完成情况，右键查看和编辑'
    return {
      title: item.title + ' · ' + eventWhen(item) + '\n' + hint,
      'aria-description': hint,
      onClick: () => {
        closePicker?.()
        setSelected(item)
      },
      onContextMenu: (event: React.MouseEvent) => {
        event.preventDefault()
        closePicker?.()
        openDetail(item.eventId)
      }
    }
  }

  const drawer = selected && <WeekFeedback item={selected} onClose={() => setSelected(undefined)}
    onDetail={() => { setSelected(undefined); openDetail(selected.eventId) }} />
  return { eventProps, drawer }
}

function WeekFeedback({ item, onClose, onDetail }: {
  item: WeekItem
  onClose: () => void
  onDetail: () => void
}): React.ReactElement {
  const [status, setStatus] = useState(item.feedback?.status)
  const [note, setNote] = useState(item.feedback?.note ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  async function save(feedback: EventFeedback | null): Promise<void> {
    setSaving(true)
    setError(undefined)
    try {
      await window.pa.schedule.feedback({ eventId: item.eventId, feedback })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '') : '反馈保存失败，请重试')
      setSaving(false)
    }
  }

  return (
    <DrawerLayer label="完成情况" busy={saving} onDismiss={onClose}>
      <aside className="event-drawer">
        <header className="drawer-head">
          <span className="drawer-caption">完成情况</span>
          <PageHelp topic="feedback"/>
          <button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label="关闭反馈">
            <Icon name="close" size={18} />
          </button>
        </header>
        <form className="drawer-edit-form week-feedback" onSubmit={event => {
          event.preventDefault()
          if (!saving && (status || item.feedback)) void save(status ? { status, note } : null)
        }}>
          <div>
            <h2 className="drawer-title">{item.title}</h2>
            <p>{eventWhen(item)}</p>
          </div>
          <fieldset disabled={saving}>
            <legend>这项日程完成得怎么样？</legend>
            {choices.map(choice => (
              <label key={choice.status}>
                <input type="radio" name="status" checked={status === choice.status}
                  onChange={() => setStatus(choice.status)} />
                {choice.label}
              </label>
            ))}
          </fieldset>
          <label className="drawer-edit-field">
            补充说明（选填）
            <textarea rows={4} value={note} maxLength={LIMITS.textChars} disabled={saving || (!!item.feedback && !status)}
              placeholder="记下进展、遇到的问题或下一步…" onChange={event => setNote(event.target.value)} />
          </label>
          {item.feedback && (status
            ? <button type="button" className="btn btn-quiet btn-sm" disabled={saving}
                onClick={() => setStatus(undefined)}>清除反馈</button>
            : <p role="status">确认后将清除完成情况和补充说明。重新选择状态可取消清除。</p>)}
          <footer className="drawer-actions">
            {error && <p className="drawer-edit-error" role="alert">{error}</p>}
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={onDetail}>查看详情</button>
            <button type="submit" className="btn btn-primary" disabled={saving || (!status && !item.feedback)}>
              {saving ? '保存中…' : !status && item.feedback ? '确认清除' : '保存反馈'}
            </button>
          </footer>
        </form>
      </aside>
    </DrawerLayer>
  )
}
