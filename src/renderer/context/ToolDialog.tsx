import { useEffect, useRef } from 'react'
import Icon from '../components/Icon'
import PageHelp from '../components/PageHelp'
import { useNavigationStore, type Panel } from '../stores/navigation-store'
import { ShieldPanel } from './ShieldPanel'
import { TripPanel } from './TripPanel'
import { WeatherPanel } from './Weather'
import { GatherPanel } from './GatherPanel'
import './context.css'

const titles = { trip: '顺路安排', gather: '多人邀约', shield: '专注护盾', buffer: '节奏缓冲', weather: '天气提醒' }

export default function ToolDialog({ panel }: { panel: Panel }) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => useNavigationStore.getState().showPanel()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="tool-dialog" data-panel={panel} aria-label={titles[panel]} onCancel={close}
    onClick={event => { if (event.target === ref.current) close() }}>
    <header>
      <h2>{titles[panel]}</h2>
      <PageHelp topic={panel}/>
      <button type="button" className="icon-button" aria-label={'关闭' + titles[panel]} onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </header>
    <div className="tool-dialog-body">
      {panel === 'gather' && <GatherPanel />}
      {panel === 'weather' && <WeatherPanel />}
      {panel === 'trip' && <TripPanel />}
      {(panel === 'shield' || panel === 'buffer') && <ShieldPanel rhythm={panel === 'buffer'} />}
    </div>
  </dialog>
}
