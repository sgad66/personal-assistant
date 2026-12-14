import { useEffect, useState, type ReactNode } from 'react'
import type { AmapKeyStatus } from '@shared/context/travel'
import { readableError } from './planner'

const guide = 'https://lbs.amap.com/api/webservice/create-project-and-key'

export function AmapControls({ children, setError }: { children: ReactNode; setError: (message: string) => void }) {
  const [status, setStatus] = useState<AmapKeyStatus | null>()
  const [action, setAction] = useState<'view' | 'edit' | 'remove'>('view')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const value = await window.pa.schedule.amapKeyStatus()
        if (active) setStatus(value)
      } catch {
        if (active) setStatus(null)
      }
    }
    void load()
    return () => { active = false }
  }, [])

  function changeAction(next: typeof action) {
    setDraft('')
    setError('')
    setAction(next)
  }

  async function update(key: string | null) {
    if (saving || key === '') return
    setSaving(true)
    setError('')
    try {
      setStatus(await window.pa.schedule.setAmapKey(key))
      changeAction('view')
    } catch (err) { setError(readableError(err)) }
    finally { setSaving(false) }
  }

  async function openGuide() {
    const result = await window.pa.desktop.openExternal(guide).catch(() => null)
    if (!result?.opened) setError('请在浏览器打开高德官方指引：' + guide)
  }

  if (status === undefined) return <small>正在读取高德配置…</small>
  if (!status) return <p role="alert">无法读取高德配置，请完全退出应用后重新打开。</p>
  const { source, canSave } = status
  const configured = source === 'local' || source === 'environment'
  const editing = source === 'none' || action === 'edit'

  return <>
    {source === 'unreadable' && <p role="alert">无法读取本机保存的高德 Key，请重新保存或移除。</p>}
    {!canSave && <p>系统加密不可用，暂时无法保存 Key。可用手填路线或设置环境变量 PA_AMAP_KEY。</p>}
    {editing && canSave && <>
      <div className="ctx-row">
        <label htmlFor="amap-key">高德 Web 服务 Key</label>
        <button type="button" className="ctx-link" onClick={openGuide}>如何申请 Key？</button>
      </div>
      <input id="amap-key" type="password" autoComplete="off" spellCheck={false} placeholder="粘贴 Web 服务 Key"
        value={draft} disabled={saving} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!e.nativeEvent.isComposing) void update(draft.trim())
          }
        }} />
      <small>Key 只在本机加密保存。保存时不会发送地点，查询时才会验证 Key。</small>
      <button type="button" className="btn btn-primary" disabled={!draft.trim() || saving}
        onClick={() => void update(draft.trim())}>{saving ? '正在保存…' : '保存 Key'}</button>
      {action === 'edit' && <button type="button" className="ctx-link" disabled={saving} onClick={() => changeAction('view')}>取消更换</button>}
    </>}
    {action === 'remove' && <div className="ctx-row">
      <p>移除本机保存的高德 Key？已存路线会保留。</p>
      <div className="ctx-actions">
        <button type="button" className="ctx-link" disabled={saving} onClick={() => void update(null)}>确认移除</button>
        <button type="button" className="ctx-link" disabled={saving} onClick={() => changeAction('view')}>取消</button>
      </div>
    </div>}
    {action === 'view' && source !== 'none' && <div className="ctx-row">
      {configured && <p role="status">{source === 'local' ? '高德 Key 已加密保存在本机' : '正在使用环境变量中的高德 Key'}</p>}
      <div className="ctx-actions">
        {canSave && <button type="button" className="ctx-link" onClick={() => changeAction('edit')}>更换 Key</button>}
        {source !== 'environment' && <button type="button" className="ctx-link" onClick={() => changeAction('remove')}>移除 Key</button>}
      </div>
    </div>}
    {configured && action === 'view' && <>
      <p>查询会把城市、起终点和待查地点发给高德。请使用详细地名。</p>
      {children}
    </>}
  </>
}
