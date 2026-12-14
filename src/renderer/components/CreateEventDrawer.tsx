import React, { useState } from 'react'
import type { CreateOutcome } from '@shared/domain/types'
import { useScheduleStore } from '../stores/schedule-store'
import EventForm from './EventForm'
import Icon from './Icon'
import DrawerLayer from './DrawerLayer'
import PageHelp from './PageHelp'

interface CreateEventDrawerProps {
  readonly startAt: number
  readonly onClose: () => void
  readonly onCreated: (outcome: CreateOutcome) => void
}

export default function CreateEventDrawer({ startAt, onClose, onCreated }: CreateEventDrawerProps): React.ReactElement {
  const createEvent = useScheduleStore((state) => state.createEvent)
  const [creating, setCreating] = useState(false)

  return (
    <DrawerLayer label="手动新建日程" busy={creating} onDismiss={onClose}>
      <aside className="event-drawer">
        <header className="drawer-head">
          <h2 className="drawer-title">手动新建日程</h2>
          <PageHelp topic="newEvent"/>
          <button type="button" className="icon-button" onClick={onClose} disabled={creating} aria-label="关闭新建日程">
            <Icon name="close" size={18} />
          </button>
        </header>
        <EventForm
          initial={{ startAt }}
          submitLabel="创建日程"
          busy={creating}
          onCancel={onClose}
          onSubmit={async ({ deadlineReminderIntervalHours, location, note, ...values }) => {
            setCreating(true)
            try {
              const outcome = await createEvent({
                ...values,
                ...(location ? { location } : {}),
                ...(note ? { note } : {}),
                ...(deadlineReminderIntervalHours != null ? { deadlineReminderIntervalHours } : {})
              })
              if (!outcome) return useScheduleStore.getState().error ?? '创建失败，请重试'
              onCreated(outcome)
              return undefined
            } finally {
              setCreating(false)
            }
          }}
        />
      </aside>
    </DrawerLayer>
  )
}
