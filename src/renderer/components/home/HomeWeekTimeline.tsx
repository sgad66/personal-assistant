import React, { useState } from 'react'
import type { WeekView } from '@shared/domain/types'
import { useScheduleStore } from '../../stores/schedule-store'
import CreateEventDrawer from '../CreateEventDrawer'
import WeekTimeline from '../WeekTimeline'

export default function HomeWeekTimeline({ week }: { readonly week?: WeekView }): React.ReactElement {
  const openDetail = useScheduleStore((state) => state.openDetail)
  const error = useScheduleStore((state) => state.error)
  const [date, setDate] = useState<number>()

  return (
    <div className="home-week-panel" aria-label="本周时间轴" role="region">
      {week ? (
        <WeekTimeline
          days={week.days}
          empty={week.totalCount === 0}
          hourHeight={40}
          onSelect={(eventId) => void openDetail(eventId)}
          onCreate={setDate}
        />
      ) : <p role="status">{error ?? '正在加载本周日程…'}</p>}
      {date !== undefined && (
        <CreateEventDrawer
          startAt={new Date(date).setHours(9, 0, 0, 0)}
          onClose={() => setDate(undefined)}
          onCreated={() => setDate(undefined)}
        />
      )}
    </div>
  )
}
