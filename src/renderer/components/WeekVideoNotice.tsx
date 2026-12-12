import React from 'react'
import { translate, UI_TEXT } from '@shared/message-catalog'
import Icon from './Icon'
import ScheduleDrawer from './ScheduleDrawer'

export default function WeekVideoNotice({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  const title = translate('import.videoUnsupported')
  return (
    <ScheduleDrawer label={title} busy={false} onDismiss={onClose}>
      <div className="confirm-card week-video-notice">
        <h3>{title}</h3>
        <ul className="gap-consequences">
          <li>{translate('import.videoAltAudio')}</li>
          <li>{translate('import.videoAltShot')}</li>
        </ul>
        <div className="confirm-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            <Icon name="close" size={14} />
            {UI_TEXT.close}
          </button>
        </div>
      </div>
    </ScheduleDrawer>
  )
}
