import React, { useEffect, useRef } from 'react'
import type { Contact, Envelope, Friend, SocialView } from '@shared/social'
import Icon, { type IconName } from '../Icon'
import { describe } from '../settings/SocialSettings'

export const states = { online: '在线', busy: '忙碌', away: '离开', offline: '离线' }
export const nameOf = (c: Contact) => c.remark || c.nickname
export const clock = (ts: number) => new Date(ts).toLocaleTimeString('zh-CN', {
  hour: '2-digit', minute: '2-digit', hour12: false
})
export function day(ts: number) {
  const today = new Date()
  const date = new Date(ts)
  if (today.toDateString() === date.toDateString()) return '今天'
  today.setDate(today.getDate()-1)
  return today.toDateString() === date.toDateString() ? '昨天' : date.toLocaleDateString('zh-CN')
}

export function preview(m?: Envelope) {
  if (!m) return '暂无聊天记录'
  if (m.type === 'reaction') return m.payload.emoji + ' 表情回应'
  if (m.type === 'chat') return m.payload.file ? '文件 · ' + m.payload.file.name : m.payload.text
  if (m.type === 'skill_config') return '配置 · ' + m.payload.name
  if (m.type === 'knowledge_capsule') return '知识胶囊 · ' + m.payload.title
  return describe(m, []).split('\n')[0]
}

export function Avatar({ person, state, size = 40 }: {
  person: Friend & { avatar?: string }; state?: Contact['state']; size?: number
}) {
  const hash = Array.from(person.pubkey).reduce((h, c) => (h*31 + c.charCodeAt(0)) >>> 0, 0)
  const hue = [205, 264, 155, 31, 342, 182, 226][hash%7]
  return <span className="fr-avatar" style={{ width: size, height: size, fontSize: size*.39, '--hue': hue } as React.CSSProperties}>
    {person.avatar ? <img src={person.avatar} alt=""/> : <span aria-hidden="true">{Array.from(person.nickname.trim())[0]?.toUpperCase()}</span>}
    {state && <i className="fr-dot" data-state={state} role="img" aria-label={states[state]} title={states[state]} />}
  </span>
}

export function Tool({ label, icon, onClick, active = false }: {
  label: string; icon: IconName; onClick: () => void; active?: boolean
}) {
  return <button type="button" className={'fr-tool' + (active ? ' active' : '')} title={label}
    aria-label={label} onClick={onClick}><Icon name={icon} size={18}/></button>
}

export function Search({ value, change, placeholder }: {
  value: string; change: (s: string) => void; placeholder: string
}) {
  return <div className="fr-search">
    <Icon name="search" size={16}/><input aria-label={placeholder} placeholder={placeholder} value={value}
      onChange={e => change(e.target.value)} />
    {value && <Tool label="清空搜索" icon="close" onClick={() => change('')}/>}
  </div>
}

export function Modal({ title, close, children }: React.PropsWithChildren<{ title: string; close: () => void }>) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="fr-modal" aria-label={title} onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div><header><h2>{title}</h2><Tool label="关闭" icon="close" onClick={close}/></header>
      {children}
    </div>
  </dialog>
}

export function myState(view: SocialView) {
  return view.online ? view.state : 'offline'
}

export function errorText(error: unknown) {
  return String(error).replace(/^.*?Error invoking remote method 'social:action': Error: /, '').slice(0,180)
}

export function FileLink({ m }: { m: Envelope }) {
  if (m.type !== 'chat' || !m.payload.file) return null
  const { name, data } = m.payload.file
  const bytes = atob(data)
  function save() {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))]))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return <button className="fr-file" onClick={save} title="保存文件">
    <Icon name="attach" size={16}/><span>{name}</span><small>{Math.ceil(bytes.length/1024)} KB</small>
  </button>
}
