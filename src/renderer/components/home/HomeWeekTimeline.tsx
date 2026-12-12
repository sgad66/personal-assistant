import React, { useRef, useState } from 'react'
import type { WeekView } from '@shared/domain/types'
import { HOUR_MS } from '@shared/time-kit'
import { useScheduleStore } from '../../stores/schedule-store'
import EventForm from '../EventForm'
import WeekTimeline from '../WeekTimeline'

export default function HomeWeekTimeline({ week }: { readonly week?: WeekView }): React.ReactElement {
  const openDetail = useScheduleStore((state) => state.openDetail)
  const createEvent = useScheduleStore((state) => state.createEvent)
  const error = useScheduleStore((state) => state.error)
  const dialog = useRef<HTMLDialogElement>(null)
  const [date, setDate] = useState<number>()
  const [creating, setCreating] = useState(false)

  return (
    <div className="home-week-panel" aria-label="本周时间轴" role="region">
      {week ? (
        <WeekTimeline
          days={week.days}
          empty={week.totalCount === 0}
          hourHeight={40}
          onSelect={(eventId) => void openDetail(eventId)}
          onCreate={(day) => {
            setDate(day)
            dialog.current?.showModal()
          }}
        />
      ) : <p role="status">{error ?? '正在加载本周日程…'}</p>}
      <dialog ref={dialog} className="home-week-create" aria-labelledby="home-week-create-title"
        onClose={() => setDate(undefined)} onCancel={(event) => { if (creating) event.preventDefault() }}>
        <h3 id="home-week-create-title">新建日程</h3>
        {date !== undefined && (
          <EventForm
            initial={{ startAt: date + 9 * HOUR_MS, endAt: date + 10 * HOUR_MS }}
            submitLabel="创建日程"
            busy={creating}
            onCancel={() => dialog.current?.close()}
            onSubmit={async ({ deadlineReminderIntervalHours, ...values }) => {
              setCreating(true)
              const result = await createEvent({
                ...values,
                deadlineReminderIntervalHours: deadlineReminderIntervalHours ?? undefined
              })
              setCreating(false)
              if (!result) return useScheduleStore.getState().error ?? '创建失败，请重试'
              dialog.current?.close()
              return undefined
            }}
          />
        )}
      </dialog>
    </div>
  )
}
