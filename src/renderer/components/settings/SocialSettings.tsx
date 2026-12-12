import { useEffect, useState } from 'react'
import type { SocialAction } from '@shared/social'
import { errorText } from '../friends/Common'
import './social.css'

type ConnectionAction = Extract<SocialAction, { op: 'view' | 'start' | 'stop' }>

export default function SocialSettings() {
  const [connection, setConnection] = useState<{ online: boolean; nickname: string; address: string }>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  async function run(action: ConnectionAction) {
    setBusy(true)
    setError('')
    try {
      const { online, me, error } = await window.pa.social(action)
      setConnection({ online, nickname: me.nickname, address: me.address })
      setError(error ?? '')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { void run({ op: 'view' }) }, [])

  const online = connection?.online
  const local = connection?.address.trim().startsWith('http://127.')
  return <section className="settings-card social-panel">
    <header className="settings-head">
      <h2>好友互联</h2>
      {connection && <span className="social-status" data-online={online} role="status">
        {online ? '已开启' : '未开启'}
      </span>}
    </header>
    {error && <p role="alert" className="settings-note is-danger">{error}</p>}
    {!connection ? busy
      ? <p className="settings-note">正在读取连接设置…</p>
      : <button className="btn btn-ghost btn-sm" onClick={() => run({ op: 'view' })}>重新加载</button>
      : <form onSubmit={e => {
        e.preventDefault()
        if (busy) return
        void run(online ? { op: 'stop' } : {
          op: 'start', nickname: connection.nickname.trim(), address: connection.address.trim()
        })
      }}>
        <div className="social-fields">
          <label>我的昵称
            <input name="nickname" required maxLength={40} pattern=".*\S.*" readOnly={online || busy}
              value={connection.nickname} onChange={e => setConnection({ ...connection, nickname: e.target.value })}/>
          </label>
          <label>本机地址
            <input name="address" required readOnly={online || busy} spellCheck={false}
              placeholder="http://192.168.1.20:47821" value={connection.address}
              onChange={e => setConnection({ ...connection, address: e.target.value })}/>
          </label>
        </div>
        {local && <p className="settings-note">当前地址仅限本机。跨设备连接请使用本机的局域网或虚拟局域网 IP。</p>}
        <footer>
          <p className="settings-note">HTTP 消息明文传输，请仅在可信网络中使用。好友可查询空闲时段。</p>
          <button type="submit" disabled={busy} className={online ? 'btn btn-ghost' : 'btn btn-secondary'}>
            {online ? '关闭连接' : '开启连接'}
          </button>
        </footer>
      </form>}
  </section>
}
