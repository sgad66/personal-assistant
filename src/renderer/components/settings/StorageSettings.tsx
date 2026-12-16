import { useEffect, useState } from 'react'
import type { StorageAction, StorageInfo } from '@shared/ipc-contracts'
import Icon from '../Icon'
import './storage-settings.css'

function formatSize(bytes: number | null): string {
  if (bytes === null) return '暂时无法统计'
  if (bytes < 1024) return bytes + ' B'
  const index = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))
  return Number((bytes / 1024 ** index).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB'][index]
}

export default function StorageSettings() {
  const [info, setInfo] = useState<StorageInfo>()
  const [proposal, setProposal] = useState<{ directory: string; token: string }>()
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function run(action: StorageAction) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await window.pa.app.storage(action)
      if (!result.ok) { setError(result.message); return }
      setInfo(result.info)
      if (action.type !== 'open') setProposal(result.proposal)
      if (action.type === 'clearCache') setNotice('已清理网页缓存。')
      if (action.type === 'cancel' && info?.pending) setNotice('已取消迁移，资料位置不变。')
    } catch {
      setError('存储管理暂时不可用，请稍后重试。')
    } finally {
      setBusy(false)
      setClearing(false)
      if (action.type === 'schedule') setProposal(undefined)
    }
  }

  useEffect(() => { void run({ type: 'info' }) }, [])

  const target = proposal?.directory || info?.pending
  return <section className="settings-card storage-card" aria-label="存储管理" aria-busy={busy}>
    <header className="settings-head">
      <h2>存储管理</h2>
      <p>日程、对话、附件和偏好保存在本机。更改位置时，程序和离线模型会留在原处。</p>
    </header>
    {!info ? busy && <p role="status" className="settings-note">正在统计存储空间…</p> : <>
      <div className="storage-location">
        <div className="storage-line">
          <strong>当前存储位置</strong>
          <span className="storage-size">{info.bytes === null ? '' : '占用 '}{formatSize(info.bytes)}</span>
        </div>
        <div className="storage-path" dir="auto">{info.directory}</div>
        <div className="storage-actions">
          {!info.fixed && !target && <button type="button" className="btn btn-primary btn-sm"
            disabled={busy || clearing} onClick={() => void run({ type: 'choose' })}>更改位置</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
            onClick={() => void run({ type: 'open' })}>打开文件夹</button>
        </div>
        {info.fixed && <p className="settings-note">本次启动已通过 PA_USER_DATA 指定资料目录，无法在这里更改。</p>}
        {info.failure && !target && <p role="alert" className="settings-note is-danger">{info.failure}</p>}
        {info.previous && !target && <details className="storage-backup">
          <summary>已迁移，查看原资料位置</summary>
          <div className="storage-path">{info.previous}</div>
          <p>原件已保留，新记录只写入当前位置。旧文件夹可能包含其他版本的运行环境。</p>
        </details>}
      </div>
      {target && <div className="storage-confirm" role="group" aria-label="迁移资料">
        <strong>{proposal ? '确认迁移到以下位置？' : '将在下次启动时迁移'}</strong>
        <div className="storage-path">{target}</div>
        <p>{proposal ? '下次启动时，时屿会复制并逐个校验文件。全部通过后才会切换，原文件会保留。请确保新位置仅供本人访问。'
          : '请保持目标磁盘连接。完全退出时屿后重新打开，迁移期间请勿断电。'}</p>
        <div className="storage-actions">
          {proposal ? <button type="button" className="btn btn-primary btn-sm" disabled={busy}
            onClick={() => void run({ type: 'schedule', token: proposal.token })}>确认迁移</button>
            : info.canRestart && <button type="button" className="btn btn-primary btn-sm" disabled={busy}
              onClick={() => void run({ type: 'restart' })}>立即重启</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
            onClick={() => void run({ type: 'cancel' })}>{proposal ? '取消' : '取消迁移'}</button>
        </div>
      </div>}
      <div className="settings-row storage-cache">
        <div className="settings-row-copy">
          <strong>网页缓存 <span className="storage-size">{formatSize(info.cacheBytes)}</span></strong>
          <p>{clearing ? '确认清理网页缓存？下次访问时可能需要重新加载资源。' : '仅清除临时网页资源，保留登录状态、日程、对话和截图。'}</p>
        </div>
        <div className="storage-actions">
          {clearing ? <>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy}
              onClick={() => void run({ type: 'clearCache' })}>确认清理</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
              onClick={() => setClearing(false)}>取消</button>
          </> : <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !!proposal}
            onClick={() => { setClearing(true); setNotice(''); setError('') }}>清理缓存</button>}
        </div>
      </div>
    </>}
    {notice && <p role="status" className="settings-note">{notice}</p>}
    {error && <div role="alert" className="settings-note is-danger">{error}
      {!info && <button type="button" className="btn btn-quiet btn-sm" onClick={() => void run({ type: 'info' })}>
        <Icon name="refresh" size={14} />重试
      </button>}
    </div>}
  </section>
}
