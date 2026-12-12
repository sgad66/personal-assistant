import { useState } from 'react'
import type { Contact, SocialView } from '@shared/social'
import Icon from '../Icon'
import { Avatar, Search, Tool, clock, day, myState, nameOf, preview, states } from './Common'

export default function Directory({ view, pick, add, account }: {
  view: SocialView; pick: (peer: string) => void; add: () => void; account: () => void
}) {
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
      <button className="fr-identity" title="我的状态与连接" onClick={account}>
        <Avatar person={view.me} state={myState(view)} size={36}/>
        <span><b>{view.me.nickname}</b><small>{states[myState(view)]} <Icon name="arrowDown" size={12}/></small></span>
      </button>
      <Tool icon="plus" label="添加好友" onClick={add}/>
    </header>
    <div className="fr-filters">
      <Search placeholder="搜索昵称、备注或状态..." value={query} change={change}/>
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
            <span><b>{nameOf(f)}</b>{f.pinned && <Icon name="pin" size={13}/>}
              <time>{ts && (day(ts) === '今天' ? clock(ts) : day(ts))}</time></span>
            <span><span>{f.typing ? '正在输入…' : f.latest ? preview(f.latest) : f.bio || states[f.state]}</span>
              {f.muted && <Icon name="muted" size={14}/>}
              {f.unread > 0 && <em className={f.muted ? 'quiet' : ''}>{f.unread > 99 ? '99+' : f.unread}</em>}</span>
          </span>
        </button>
      })}
      {!friends.length && <div className="fr-none">{view.friends.length ? '未找到匹配的好友' : '还没有好友'}</div>}
    </div>
    {!view.online && <button className="fr-connect" onClick={account}><Icon name="globe" size={15}/>开启连接</button>}
  </aside>
}
