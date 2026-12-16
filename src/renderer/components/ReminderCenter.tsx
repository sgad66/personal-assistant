import React, { useEffect, useState } from 'react'
import { formatScheduleReminderStatus } from '@shared/reminder/presentation'
import {
  DEADLINE_INTERVAL_PRESETS,
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  formatDeadlineIntervalLabel,
  formatDeadlineRemaining
} from '@shared/reminder/deadline-reminder'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import { useReminderStore } from '../stores/reminder-store'
import { useScheduleStore } from '../stores/schedule-store'
import Icon from './Icon'

export default function ReminderCenter(): React.ReactElement | null {
  const queue = useReminderStore((state) => state.queue)
  const error = useReminderStore((state) => state.error)
  const responding = useReminderStore((state) => state.responding)
  const respond = useReminderStore((state) => state.respond)
  const patchCurrent = useReminderStore((state) => state.patchCurrent)
  const clearError = useReminderStore((state) => state.clearError)
  const updateEvent = useScheduleStore((state) => state.updateEvent)
  const [updatingFreq, setUpdatingFreq] = useState(false)
  const [freqTip, setFreqTip] = useState<{ key: string; text: string } | undefined>(undefined)
  const current = queue[0]
  const currentKey = current ? `${current.eventId}@${current.plannedAt}` : ''
  const freqSavedTip = freqTip?.key === currentKey ? freqTip.text : undefined
  const [, refreshClock] = useState(0)

  useEffect(() => {
    if (!currentKey) return
    const timer = window.setInterval(() => refreshClock(tick => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [currentKey])

  if (!current) {
    return error ? (
      <div className="reminder-error" role="alert">
        <Icon name="alert" size={16} />
        <span>{error}</span>
        <button type="button" onClick={clearError} aria-label="关闭">
          <Icon name="close" size={14} />
        </button>
      </div>
    ) : null
  }

  const isDeadline = Boolean(current.isDeadlineOnly)
  const now = Date.now()
  const deadlineAt = current.deadlineAt ?? current.startAt
  const intervalValue = current.deadlineReminderIntervalHours ?? DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS

  const handleIntervalChange = async (nextHours: number): Promise<void> => {
    if (updatingFreq) return
    const target = { eventId: current.eventId, plannedAt: current.plannedAt }
    const targetKey = currentKey
    setUpdatingFreq(true)
    setFreqTip(undefined)
    try {
      const outcome = await updateEvent({
        eventId: target.eventId,
        deadlineReminderIntervalHours: nextHours
      })
      if (outcome) {
        patchCurrent({ ...target, deadlineReminderIntervalHours: nextHours })
        setFreqTip({ key: targetKey, text: `已切换为「${formatDeadlineIntervalLabel(nextHours)}」` })
      }
    } finally {
      setUpdatingFreq(false)
    }
  }

  return (
    <div className="reminder-dock" role="alertdialog" aria-live="assertive" aria-label={isDeadline ? '截止提醒' : '日程提醒'}>
      <div className="reminder-card">
        <div className="reminder-head">
          <span className="reminder-pulse" aria-hidden="true" />
          <span className="eyebrow">{isDeadline ? 'DEADLINE' : now < current.startAt ? 'UP NEXT' : '已开始'}</span>
          {queue.length > 1 && <span className="reminder-queue">1 / {queue.length}</span>}
        </div>
        <h3>{current.title}</h3>
        <p className="reminder-time">
          <Icon name="clock" size={15} />
          {isDeadline ? (
            <>
              截止 {formatDateLabel(deadlineAt)} {formatTime(deadlineAt)}
              <span>·</span>
              {formatDeadlineRemaining(deadlineAt, now)}
            </>
          ) : (
            <>
              {formatDateLabel(current.startAt)} {formatTime(current.startAt)}
              <span>·</span>
              {formatScheduleReminderStatus(current.startAt, now)}
            </>
          )}
        </p>

        {isDeadline && (
          <div className="reminder-frequency-row">
            <label>
              <span>提醒频率</span>
              <select
                aria-label="调整提醒频率"
                disabled={responding || updatingFreq}
                value={String(intervalValue)}
                onChange={(event) => void handleIntervalChange(Number(event.target.value))}
              >
                {DEADLINE_INTERVAL_PRESETS.map((preset) => (
                  <option key={preset.hours} value={String(preset.hours)}>
                    {preset.label}
                  </option>
                ))}
                <option value="0">仅截止前 10 分钟提醒一次</option>
              </select>
            </label>
            {freqSavedTip && <span className="reminder-freq-tip">{freqSavedTip}</span>}
          </div>
        )}

        <div className="reminder-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={responding || updatingFreq} onClick={() => void respond('acknowledge')}>
            知道了
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={responding || updatingFreq} onClick={() => void respond('snooze')}>
            5 分钟后再提醒
          </button>
          <button type="button" className="btn btn-quiet btn-sm" disabled={responding || updatingFreq} onClick={() => void respond('ignore')}>
            {isDeadline ? '不再提醒' : '忽略'}
          </button>
        </div>
        {error && <p className="reminder-inline-error">{error}</p>}
      </div>
    </div>
  )
}
