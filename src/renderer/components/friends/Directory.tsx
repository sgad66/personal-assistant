import { useEffect, useRef, useState } from 'react'
import type { Contact, SocialView } from '@shared/social'
import { useNavigationStore } from '../../stores/navigation-store'
import Icon from '../Icon'
import type { Run } from './Messages'
import { Avatar, Search, Tool, clock, day, myState, nameOf, preview, states } from './Common'

export default function Directory({ view, pick, add, account, run }: {
  view: SocialView; pick: (peer: string) => void; add: () => void; account: () => void; run: Run
}) {
  const [showStatus, setShowStatus] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!showStatus) return
    const outside = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setShowStatus(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowStatus(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [showStatus])
  const [query, change] = useState('')
  const [filter, setFilter] = useState('全部')
  const friends = view.friends.filter(f => {
    if (filter === '在线' && f.state !== 'online') return false
    if (filter === '特别关心' && !f.pinned) return false
    return [f.nickname, f.remark, states[f.state], f.bio, ...f.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  const select = (f: Contact) => pick(f.pubkey)
  return <aside className="fr-directory" aria-label="好友列表">
    <header className="fr-head">
      <div className="fr-self" ref={menu}>
        <button className="fr-identity" title="我的状态与连接" aria-expanded={showStatus}
          onClick={() => view.online ? setShowStatus(!showStatus) : account()}>
          <Avatar person={view.me} state={myState(view)} size={36}/>
          <span><b>{view.me.nickname}</b><small>{states[myState(view)]} <Icon name="arrowDown" size={12}/></small></span>
        </button>
        {showStatus && <div className="fr-status-menu">
          {(['online','busy','away'] as const).map(state => <button key={state} onClick={() => {
            setShowStatus(false)
            void run({ op: 'status', state, bio: view.bio })
          }}>
            <i className="fr-dot" data-state={state}/>{state === 'busy' ? '忙碌 · 勿扰 25 分钟' : states[state]}
            {view.state === state && <Icon name="check" size={14}/>}
          </button>)}
          <button onClick={() => { setShowStatus(false); account() }}><Icon name="settings" size={15}/>签名与连接设置</button>
        </div>}
      </div>
      <Tool icon="plus" label="添加好友" onClick={add}/>
    </header>
    <button className="fr-invite" type="button" aria-haspopup="dialog" onClick={() => useNavigationStore.getState().showPanel('gather')}>
      <Icon name="friends" size={17} />多人邀约<Icon name="chevronRight" size={14} />
    </button>
    <div className="fr-filters">
      <Search placeholder="搜索昵称、备注或状态" value={query} change={change}/>
      <div>{['全部','在线','特别关心'].map(tab => <button key={tab} aria-pressed={tab === filter}
        onClick={() => setFilter(tab)}>{tab}</button>)}</div>
    </div>
    <div className="fr-people">
      {friends.map(f => {
        const ts = f.latest?.timestamp
        return <button key={f.pubkey} className="fr-person" onClick={() => select(f)}
          aria-current={view.selected === f.pubkey ? 'true' : undefined} title={nameOf(f) + ' · ' + states[f.state]}>
          <Avatar person={f} state={f.state}/>
          <span className="fr-summary">
            <span><b>{nameOf(f)}</b>{f.pinned && <Icon name="thumbtack" size={13}/>}
              <time>{ts && (day(ts) === '今天' ? clock(ts) : day(ts))}</time></span>
            <span><span>{f.typing ? '正在输入…' : f.latest ? preview(f.latest) : f.bio || states[f.state]}</span>
              {f.muted && <Icon name="muted" size={14}/>}
              {f.unread > 0 && <em className={f.muted ? 'quiet' : ''}>{f.unread > 99 ? '99+' : f.unread}</em>}</span>
          </span>
        </button>
      })}
      {!friends.length && <div className="fr-none">
        {view.friends.length ? '未找到匹配的好友' : '还没有好友'}
        {view.friends.length === 0 && <button className="fr-primary" onClick={add}><Icon name="plus" size={16}/>添加好友</button>}
      </div>}
    </div>
    {!view.online && <button className="fr-connect" onClick={account}><Icon name="globe" size={15}/>开启连接</button>}
  </aside>
}
