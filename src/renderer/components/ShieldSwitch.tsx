import { useShieldStore } from '../stores/shield-store'
import Icon from './Icon'

interface ShieldSwitchProps {
  placement: 'sidebar' | 'focus'
  onResult: (error: string) => void
}

export default function ShieldSwitch({ placement, onResult }: ShieldSwitchProps) {
  const shield = useShieldStore(s => s.view)
  const busy = useShieldStore(s => s.busy)
  const act = useShieldStore(s => s.act)
  if (!shield) return null

  const checked = shield.enabled && !shield.pausedUntil
  const focus = placement === 'focus'
  return (
    <button type="button" role="switch" aria-label="专注护盾" aria-checked={checked} disabled={busy}
      className={focus ? 'focus-button focus-shield' : 'side-tool side-shield-switch'}
      title={shield.pausedUntil ? '恢复专注护盾' : checked ? '关闭专注护盾' : '开启专注护盾'}
      onClick={async () => {
        const ok = await act(shield.pausedUntil ? { kind: 'resume' } : { kind: 'enabled', value: !checked })
        onResult(ok ? '' : useShieldStore.getState().error ?? '护盾操作失败，请重试。')
      }}>
      {focus ? <>
        <Icon name="shield" size={17} />
        {shield.pausedUntil ? '恢复护盾' : checked ? '护盾已开' : '专注护盾'}
      </> : <span aria-hidden="true" />}
    </button>
  )
}
