import React, { useEffect, useState } from 'react'
import type { Draft, Entry, Envelope, Interval, SocialAction, SocialView } from '@shared/social'
import './social.css'

const formats = {
  chat: '文字', schedule_invite: '日程邀请', availability_query: '询问空闲',
  knowledge_capsule: '知识胶囊', pomodoro_sync: '番茄钟', skill_config: '技能配置',
  checklist_sync: '清单事项', meetup_card: '碰头卡'
}
const stamp = (t: number) => new Date(t).toLocaleString('zh-CN', { hour12: false })
const range = (r: Interval) => stamp(r.start) + ' — ' + stamp(r.end)
export const status = { accepted: '已接受', declined: '已拒绝', pending: '待确认' }

export function describe(m: Envelope, entries: Entry[]): string {
  function quote(id: string) {
    const original = entries.find(e => e.message.msg_id === id)?.message
    if (!original) return '较早的消息'
    if (original.type === 'chat') return original.payload.text.slice(0, 50)
    if ('title' in original.payload) return original.payload.title
    return formats[original.type as keyof typeof formats] || '一条消息'
  }
  switch (m.type) {
    case 'chat': return (m.payload.reply_to ? '回复「' + quote(m.payload.reply_to) + '」\n' : '') +
      (m.payload.urgent ? '【紧急】' : '') + m.payload.text
    case 'reaction': return m.payload.emoji + '  「' + quote(m.payload.target_id) + '」'
    case 'schedule_invite': return [m.payload.title, range(m.payload), m.payload.location, m.payload.note].filter(Boolean).join('\n')
    case 'schedule_reply': return status[m.payload.status] + '「' + quote(m.payload.invite_id) + '」'
    case 'availability_query': return '这段时间有空吗？\n' + range(m.payload)
    case 'availability_response': return '空闲时间\n' + (m.payload.windows.map(range).join('\n') || '没有空闲时段')
    case 'focus_status': return m.payload.until ? '勿扰至 ' + stamp(m.payload.until) : '已结束勿扰'
    case 'knowledge_capsule': return [m.payload.title, m.payload.summary, ...m.payload.points,
      m.payload.code, m.payload.tags.join(' · '), m.payload.source].filter(Boolean).join('\n')
    case 'skill_config': return '技能配置 · 仅保存，不执行\n' + JSON.stringify(m.payload, null, 2)
    case 'checklist_sync': return m.payload.action === 'delete' ? '已删除一项待办' :
      (m.payload.checked ? '☑ ' : '☐ ') + m.payload.text
    case 'pomodoro_sync': return m.payload.action === 'end' ? '打卡 · ' + m.payload.checkin :
      (m.payload.action === 'start' ? '发起' : '加入') + '专注 · ' + m.payload.duration_sec / 60 + ' 分钟'
    case 'meetup_card': return m.payload.action === 'on_way' ? '正在过去' :
      [m.payload.location, m.payload.note, stamp(m.payload.expires_at) + ' 过期'].filter(Boolean).join('\n')
  }
}

export type Run = (a: SocialAction) => Promise<boolean>
export type Send = (draft: Draft) => Promise<boolean>

export function Actions({ entry, send, run }: { entry: Entry; send: Send; run: Run }) {
  const { incoming, message: m } = entry
  const p = m.payload
  if (m.type === 'schedule_invite' && incoming && entry.status === 'pending') {
    return <>
      {entry.conflict && <strong className="is-danger-text">与本地日程冲突</strong>}
      <button onClick={() => run({ op: 'decide', id: m.msg_id, accept: true })}>{entry.conflict ? '仍然接受' : '接受'}</button>
      <button onClick={() => run({ op: 'decide', id: m.msg_id, accept: false })}>拒绝</button>
    </>
  }
  if (m.type === 'skill_config') {
    return <>
      {incoming && <button disabled={entry.imported} onClick={() => run({ op: 'import', id: m.msg_id })}>
        {entry.imported ? '已导入' : '导入配置'}</button>}
      <button onClick={() => send({ type: 'skill_config', payload: m.payload })}>再次分享</button>
    </>
  }
  if ('action' in p && p.action === 'create' && incoming && !entry.onWay) {
    return <button onClick={() => send({ type: 'meetup_card', payload: { action: 'on_way', card_id: m.msg_id } })}>正在过去</button>
  }
  if ('action' in p && p.action === 'upsert' && entry.currentItem) {
    return <>
      <button onClick={() => send({ type: 'checklist_sync', payload: { ...p, checked: !p.checked, updated_at: Date.now() } })}>
        {p.checked ? '撤销勾选' : '勾选'}</button>
      <button onClick={() => send({ type: 'checklist_sync', payload: {
        action: 'delete', item_id: p.item_id, list_id: p.list_id, updated_at: Date.now()
      } })}>删除</button>
    </>
  }
  if ('action' in p && p.action === 'start' && entry.timerState !== 'end') {
    const seconds = Math.max(0, Math.ceil((p.started_at + p.duration_sec*1000 - Date.now())/1000))
    return <>
      <strong>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</strong>
      {incoming && seconds > 0 && entry.timerState !== 'join' &&
        <button onClick={() => send({ type: 'pomodoro_sync', payload: { ...p, action: 'join' } })}>加入</button>}
      <form className="social-line" onSubmit={e => {
        e.preventDefault()
        const checkin = String(new FormData(e.currentTarget).get('checkin'))
        void send({ type: 'pomodoro_sync', payload: { ...p, action: 'end', checkin } })
      }}>
        <input name="checkin" required maxLength={300} placeholder="完成了什么？" /><button>结束并打卡</button>
      </form>
    </>
  }
  return null
}

export function Composer({ send, entries, reply, clear, initial = 'chat' }: {
  send: Send; entries: Entry[]; reply?: string; clear: () => void; initial?: keyof typeof formats
}) {
  const [kind, setKind] = useState<keyof typeof formats>(initial)
  const [error, setError] = useState('')
  const mode = reply ? 'chat' : kind
  async function submit(form: HTMLFormElement) {
    setError('')
    const data = new FormData(form)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const lines = (name: string) => value(name).split('\n').map(x => x.trim()).filter(Boolean)
    const start = Date.parse(value('start'))
    const end = Date.parse(value('end'))
    const minutes = Number(value('minutes'))
    const title = value('title')
    const location = value('location')
    const note = value('note') || undefined
    let draft: Draft
    switch (mode) {
      case 'chat': draft = { type: mode, payload: { text: value('text'), reply_to: reply, urgent: data.has('urgent') } }; break
      case 'schedule_invite': draft = { type: mode, payload: { title, start, end, location: location || undefined, note } }; break
      case 'availability_query': draft = { type: mode, payload: { start, end } }; break
      case 'knowledge_capsule': draft = { type: mode, payload: { title, summary: value('summary'), source: value('source'),
        tags: value('tags').split(/[,，]/).map(x => x.trim()).filter(Boolean), points: lines('points'), code: value('code') || undefined } }; break
      case 'pomodoro_sync': draft = { type: mode, payload: {
        action: 'start', session_id: crypto.randomUUID(), started_at: Date.now(), duration_sec: minutes*60
      } }; break
      case 'skill_config':
        try { draft = { type: mode, payload: JSON.parse(value('config')) } }
        catch { setError('请检查 JSON 配置格式'); return }
        break
      case 'checklist_sync': {
        const list = entries.find(e => e.message.type === 'checklist_sync')?.message
        draft = { type: mode, payload: { action: 'upsert', item_id: crypto.randomUUID(),
          list_id: list?.type === 'checklist_sync' ? list.payload.list_id : crypto.randomUUID(),
          text: value('text'), checked: false, updated_at: Date.now() } }
        break
      }
      case 'meetup_card': draft = { type: mode, payload: {
        action: 'create', location, note, expires_at: Date.now() + minutes*60000
      } }; break
    }
    if (await send(draft)) { form.reset(); clear() }
  }
  return <form className="social-stack" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }}>
    <div className="social-line">
      <select aria-label="消息类型" disabled={!!reply} value={mode} onChange={e => setKind(e.target.value as keyof typeof formats)}>
        {Object.entries(formats).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
      </select>
      {reply && <button type="button" onClick={clear}>取消引用</button>}
      {mode === 'chat' && <label><input name="urgent" type="checkbox" /> 紧急</label>}
      <button type="submit" className="btn btn-primary btn-sm">发送</button>
    </div>
    <div key={mode} className="social-stack">
      {(mode === 'chat' || mode === 'checklist_sync') && <textarea required name="text" rows={2}
        placeholder={mode === 'chat' ? '输入消息或表情' : '要一起完成的事'} />}
      {(mode === 'schedule_invite' || mode === 'knowledge_capsule') && <input required name="title" placeholder="标题" />}
      {(mode === 'schedule_invite' || mode === 'availability_query') && <div className="social-line">
        <label>从 <input required name="start" type="datetime-local" /></label>
        <label>至 <input required name="end" type="datetime-local" /></label>
      </div>}
      {(mode === 'schedule_invite' || mode === 'meetup_card') && <>
        <input required={mode === 'meetup_card'} name="location" placeholder="地点" /><input name="note" placeholder="备注" />
      </>}
      {(mode === 'pomodoro_sync' || mode === 'meetup_card') && <label>时长（分钟）
        <input required name="minutes" type="number" min={1} max={240} defaultValue={25} /></label>}
      {mode === 'knowledge_capsule' && <>
        <textarea required name="summary" placeholder="核心摘要" /><textarea name="points" placeholder="每行一个要点" />
        <textarea name="code" placeholder="代码片段" /><input name="tags" placeholder="标签，用逗号分隔" />
        <input required name="source" placeholder="来源" />
      </>}
      {mode === 'skill_config' && <textarea name="config" rows={5} required
        defaultValue={JSON.stringify({ kind: 'prompt', name: '提炼', template: '列出三个要点' }, null, 2)} />}
      {error && <span role="alert">{error}</span>}
    </div>
  </form>
}

function Conversation({ peer, view, run }: { peer: string; view: SocialView; run: Run }) {
  const [reply, setReply] = useState<string>()
  const entries = view.history.filter(e => (e.incoming ? e.message.sender_pubkey : e.message.recipient_pubkey) === peer)
  const send: Send = draft => run({ op: 'send', peer, draft })
  return <>
    <Composer reply={reply} send={send} entries={entries} clear={() => setReply(undefined)} />
    {entries.slice().reverse().map(entry => {
      const m = entry.message
      return <article key={m.msg_id} className="social-stack">
        <small>{entry.incoming ? '对方' : '我'} · {stamp(m.timestamp)} {entry.pending ? ' · 待送达' : ''}
          {entry.status && ' · ' + status[entry.status]} {entry.onWay && ' · 正在过去'}</small>
        <div className="social-body">{describe(m, entries)}</div>
        <div className="social-line">
          <Actions entry={entry} send={send} run={run} />
          <button onClick={() => setReply(m.msg_id)}>{reply === m.msg_id ? '引用中' : '引用'}</button>
          {['👍','❤️','👌'].map(emoji => <button key={emoji} onClick={() =>
            send({ type: 'reaction', payload: { target_id: m.msg_id, emoji } })}>{emoji}</button>)}
        </div>
      </article>
    })}
  </>
}

export default function SocialSettings(): React.ReactElement {
  const [view, setView] = useState<SocialView>()
  const [error, setError] = useState('')
  const [selection, select] = useState('')
  const [matches, setMatches] = useState<SocialView['matches']>()
  async function run(action: SocialAction) {
    try {
      const result = await window.pa.social(action)
      setView(result)
      if (result.matches) setMatches(result.matches)
      if (action.op !== 'view') setError('')
      return true
    } catch (err) {
      setError(String(err).slice(0, 300))
      return false
    }
  }
  useEffect(() => {
    void run({ op: 'view' })
    const timer = window.setInterval(() => void run({ op: 'view' }), 1500)
    return () => window.clearInterval(timer)
  }, [])
  const friend = view?.friends.find(f => f.pubkey === selection) ?? view?.friends[0]
  const focus = (view?.me.focus_until ?? 0) > Date.now()
  return <section className="settings-card social-panel social-stack">
    <header className="settings-head"><h2>好友互联</h2>
      <p>只与核对过公钥的熟人交换名片。使用可信内网或加密虚拟局域网，HTTP 正文明文传输。好友可查询空闲时段。</p>
    </header>
    {(error || view?.error) && <p role="alert" className="settings-note is-danger">{error || view?.error}</p>}
    {view && <>
      {view.online ? <div className="social-line"><strong>{view.me.nickname}</strong>{view.me.address}
        <button onClick={() => run({ op: 'stop' })}>关闭连接</button>
        <button onClick={() => run({ op: 'focus', payload: focus ? { status: 'available', until: 0 } :
          { status: 'focus', until: Date.now()+1500000 } })}>{focus ? '结束专注' : '专注 25 分钟'}</button>
      </div> : <form className="social-line" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        void run({ op: 'start', address: String(data.get('address')).trim(), nickname: String(data.get('nickname')).trim() })
      }}>
        <input required name="nickname" aria-label="我的昵称" defaultValue={view.me.nickname} maxLength={40} />
        <input required name="address" aria-label="本机地址" defaultValue={view.me.address} />
        <button className="btn btn-primary btn-sm">开启连接</button>
      </form>}
      {view.me.address.startsWith('http://127.') && <p className="settings-note">当前仅限本机。跨设备请填本机的局域网或虚拟 IP 并开启连接。</p>}
      <details open={!view.friends.length}><summary>交换名片</summary>
        <textarea readOnly aria-label="我的名片" value={view.card} onFocus={e => e.target.select()} />
        <small>我的公钥 · {view.me.pubkey}</small>
        <form className="social-line" onSubmit={async e => {
          e.preventDefault()
          const form = e.currentTarget
          if (await run({ op: 'add', card: String(new FormData(form).get('card')) })) form.reset()
        }}><input name="card" required placeholder="粘贴好友名片" /><button>添加或更新好友</button></form>
      </details>
      <details><summary>检索知识胶囊</summary>
        <form className="social-line" onSubmit={e => {
          e.preventDefault()
          void run({ op: 'search', query: String(new FormData(e.currentTarget).get('query')) })
        }}><input name="query" placeholder="标题、正文、代码或标签" /><button>搜索</button></form>
        {matches?.length === 0 && '没有匹配的胶囊'}
        {matches?.map((item,i) => <div key={i} className="social-body">{JSON.stringify(item,null,2)}</div>)}
      </details>
      {friend && <>
        <div className="social-line"><select aria-label="选择好友" value={friend.pubkey} onChange={e => select(e.target.value)}>
          {view.friends.map(f => <option key={f.pubkey} value={f.pubkey}>{f.nickname} · {f.pubkey.slice(0,8)}</option>)}
        </select>
        {friend.focus_until > Date.now() && <small>专注至 {stamp(friend.focus_until)}</small>}
        <button onClick={() => {
          if (window.confirm('移除好友并取消未送达消息？')) void run({ op: 'remove', peer: friend.pubkey })
        }}>移除</button></div>
        <small>{friend.pubkey} · {friend.address}</small>
        <Conversation key={friend.pubkey} peer={friend.pubkey} view={view} run={run} />
      </>}
    </>}
  </section>
}
