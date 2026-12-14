import React, { useEffect, useRef, useState } from 'react'
import { hasOpenModal } from '../modal'
import Icon, { type IconName } from './Icon'

const sections = {
  all: ['全部', 'more'], sites: ['网站', 'globe'], sources: ['仓库与订阅', 'code'],
  publishers: ['公众号', 'bubble'], messages: ['邮件', 'mail'], plugins: ['插件', 'panel']
} as const
export type StationSection = keyof typeof sections

export function StationTextModel() {
  const [model, setModel] = useState('')
  useEffect(() => {
    let active = true
    void window.pa.app.getAiConfig().then(({ view }) => {
      const channel = view?.channels.text
      if (!active || !channel) return
      setModel(channel.mode === 'local' ? '本机' : channel.availability === 'available' ? channel.model : '暂不可用')
    }).catch(() => {})
    return () => { active = false }
  }, [])
  return model ? <>助手文字模型 · {model}。</> : null
}

export function StationToolbar({ section, select, plugins, query, search }: {
  section: StationSection; select: (section: StationSection) => void
  plugins: boolean; query: string; search: (text: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function focus(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || hasOpenModal()) return
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [])
  const clear = () => { search(''); input.current?.focus() }
  return <div className="station-toolbar">
    <div className="station-filters" role="group" aria-label="监控分类">
      {(Object.keys(sections) as StationSection[]).map(key => (key !== 'plugins' || plugins) &&
        <button key={key} aria-pressed={key === section} onClick={() => select(key)}>
          <Icon name={sections[key][1]} size={16}/>{sections[key][0]}
        </button>)}
    </div>
    <div className="station-search" role="search">
      <Icon name="search" size={17}/>
      <input ref={input} type="search" aria-label="搜索监控" placeholder="搜索来源、标题或发件人"
        aria-keyshortcuts="Control+f Meta+f" autoComplete="off" value={query} onChange={e => search(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); clear() }
        }}/>
      {query ? <button aria-label="清空搜索" onClick={clear}><Icon name="close" size={16}/></button> : <kbd>Ctrl F</kbd>}
    </div>
  </div>
}

export function StationHeading({ icon, children, count }: {
  icon: IconName; children: React.ReactNode; count: number
}) {
  return <h2><i><Icon name={icon} size={21}/></i>{children}<span className="station-count">{count}<span className="sr-only"> 个来源</span></span></h2>
}

export function StationAdd({ label, open, disabled, toggle }: {
  label: string; open: boolean; disabled: boolean; toggle: () => void
}) {
  const title = (open ? '收起添加' : '添加') + label
  return <button type="button" className="icon-button station-add" title={title} aria-label={title}
    aria-expanded={open} disabled={disabled} onClick={toggle}>
    <Icon name={open ? 'close' : 'plus'} size={17}/>{open ? '收起' : '添加'}
  </button>
}

export function StationManage({ name, editLabel, editTitle, removeLabel = '移除', editing, removing, disabled, removeDisabled = disabled, edit, remove }: {
  name: string; editLabel: string; editTitle?: string; removeLabel?: string; editing: boolean; removing: boolean
  disabled: boolean; removeDisabled?: boolean; edit: () => void; remove: () => void
}) {
  return <div className="station-manage" role="group" aria-label={'管理 ' + name}>
    <button type="button" className="icon-button" title={editTitle ?? editLabel} aria-label={editLabel + ' ' + name}
      aria-expanded={editing} disabled={disabled} onClick={edit}><Icon name="pencil" size={16}/></button>
    <button type="button" className="icon-button" title={'移除 ' + name}
      aria-label={removeLabel + ' ' + name}
      aria-expanded={removing} disabled={removeDisabled} onClick={remove}><Icon name="trash" size={16}/></button>
  </div>
}

export function StationConfirm({ children, label, disabled, cancel, confirm }: {
  children: React.ReactNode; label: string; disabled: boolean; cancel: () => void; confirm: () => void
}) {
  return <div className="station-confirm-action" role="group" aria-label={label}>
    <p>{children}</p>
    <div className="station-actions">
      <button type="button" className="btn btn-quiet btn-sm" disabled={disabled} onClick={cancel}>取消</button>
      <button type="button" className="btn btn-danger btn-sm" disabled={disabled} onClick={confirm}>{label}</button>
    </div>
  </div>
}
