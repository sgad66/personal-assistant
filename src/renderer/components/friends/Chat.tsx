import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Contact, Entry, Payload } from '@shared/social'
import Icon from '../Icon'
import { Actions, Composer, describe, status, type Run, type Send } from '../settings/SocialSettings'
import { Avatar, FileLink, Modal, Tool, clock, day, errorText, nameOf, preview, states } from './Common'

function ChatInput({ send, peer, entries, reply, clear, error }: {
  send: Send; peer: string; entries: Entry[]; reply?: Entry; clear: () => void; error: string
}) {
  const [text, setText] = useState('')
  const [emoji, showEmoji] = useState(false)
  const [card, showCard] = useState(false)
  const [file, setFile] = useState<Payload<'chat'>['file']>()
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const lastTyping = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reply) input.current?.focus()
  }, [reply])
  useEffect(() => {
    if (!emoji) return
    const click = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) showEmoji(false) }
    document.addEventListener('pointerdown', click)
    return () => document.removeEventListener('pointerdown', click)
  }, [emoji])
  function typing(active: boolean) {
    if (active && Date.now() - lastTyping.current < 1500) return
    if (!active && !lastTyping.current) return
    lastTyping.current = active ? Date.now() : 0
    void window.pa.social({ op: 'typing', peer, active }).catch(() => {})
  }
  async function attach(f: File) {
    setIssue('')
    setFile(undefined)
    if (f.size > 81920 || !f.size) { setIssue('请选择不超过 80 KB 的非空文件'); return }
    setBusy(true)
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      let raw = ''
      for (const b of bytes) raw += String.fromCharCode(b)
      setFile({ name: f.name, data: btoa(raw) })
    } catch (err) { setIssue(errorText(err)) }
    finally { setBusy(false) }
  }
  async function submit() {
    if ((!text.trim() && !file) || busy) return
    setBusy(true)
    showEmoji(false)
    const sent = await send({ type: 'chat', payload: {
      text: text.trim() || file!.name, reply_to: reply?.message.msg_id, file
    } })
    if (sent) {
      setText('')
      setFile(undefined)
      typing(false)
      clear()
      setIssue('')
    }
    setBusy(false)
    input.current?.focus()
  }
  return <div className="fr-compose" ref={root}>
    {reply && <div className="fr-context"><span>回复 · {preview(reply.message)}</span><Tool label="取消引用" icon="close" onClick={clear}/></div>}
    {file && <div className="fr-context"><span>{file.name}</span><Tool label="移除文件" icon="close" onClick={() => setFile(undefined)}/></div>}
    {issue && <div className="fr-context" role="alert">{issue}<Tool label="关闭提示" icon="close" onClick={() => setIssue('')}/></div>}
    {emoji && <div className="fr-emojis">{['😊','👌','☕️','🎧','✨','👍','😂','🤝','💻','🌙','🎉','🙏'].map(char =>
      <button key={char} onClick={() => {
        const el = input.current!
        const pos = el.selectionStart ?? text.length
        const next = text.slice(0,pos) + char + text.slice(el.selectionEnd ?? pos)
        if (next.length <= 4000) setText(next)
        showEmoji(false)
        el.focus()
        requestAnimationFrame(() => el.setSelectionRange(pos+char.length,pos+char.length))
      }}>{char}</button>)}</div>}
    <form className="fr-input" onSubmit={e => { e.preventDefault(); void submit() }}>
      <Tool label="快捷表情" icon="smile" active={emoji} onClick={() => showEmoji(!emoji)}/>
      <Tool label="发送文件（最大 80 KB）" icon="attach" onClick={() => upload.current?.click()}/>
      <input type="file" ref={upload} hidden onChange={e => {
        const f = e.target.files?.[0]
        if (f) void attach(f)
        e.target.value = ''
      }}/>
      <Tool label="发送卡片或紧急消息" icon="plus" onClick={() => { showEmoji(false); showCard(true) }}/>
      <input ref={input} aria-label="输入消息" value={text} readOnly={busy} maxLength={4000} autoComplete="off"
        onKeyDown={e => { if (e.key === 'Escape') showEmoji(false) }}
        onChange={e => { setText(e.target.value); typing(!!e.target.value) }}
        onBlur={() => typing(false)} placeholder="输入消息，按 Enter 发送..."/>
      <button className="fr-primary" disabled={busy || (!text.trim() && !file)} title="发送消息">发送<Icon name="send" size={15}/></button>
    </form>
    {card && <Modal title="发送卡片或紧急消息" close={() => showCard(false)}>
      <div className="social-panel">
        <Composer entries={entries} send={send} initial="schedule_invite" clear={() => showCard(false)}/>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>}
  </div>
}

export function Chat({ friend, entries, run, back, history, toggle, open, more, visible, error }: {
  friend: Contact; entries: Entry[]; run: Run; back?: () => void; history: () => void
  toggle: () => void; open: boolean; more?: boolean; visible: boolean; error: string
}) {
  const [reply, setReply] = useState<Entry>()
  const [bottom, setBottom] = useState(true)
  const [focused, setFocused] = useState(document.hasFocus())
  const list = useRef<HTMLDivElement>(null)
  const latest = useRef<number>()
  const last = entries[entries.length-1]
  const received = entries.slice().reverse().find(e => e.incoming)?.seq
  const peer = friend.pubkey
  const send: Send = draft => run({ op: 'send', peer, draft })
  useEffect(() => {
    const focus = () => setFocused(document.hasFocus())
    window.addEventListener('focus', focus)
    window.addEventListener('blur', focus)
    return () => {
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', focus)
    }
  }, [])
  useLayoutEffect(() => {
    const el = list.current
    const justSent = !last?.incoming && latest.current !== last?.seq
    if (visible && el && (bottom || justSent)) el.scrollTop = el.scrollHeight
    latest.current = last?.seq
  }, [visible, last?.seq, last?.incoming, friend.typing, bottom])
  useEffect(() => {
    if (visible && focused && bottom && received && friend.unread) {
      void window.pa.social({ op: 'seen', peer, seq: received }).catch(() => {})
    }
  }, [visible, focused, bottom, peer, received, friend.unread])
  return <section className="fr-chat" aria-label="好友会话">
    <header className="fr-head">
      {back && <Tool icon="chevronLeft" label="返回好友列表" onClick={back}/>}
      <div className="fr-identity">
        <Avatar person={friend} state={friend.state} size={36}/>
        <span><b>{nameOf(friend)}{friend.pinned && <em>置顶</em>}</b>
          <small>{states[friend.state]}{friend.bio && ' · ' + friend.bio}</small></span>
      </div>
      <Tool icon="history" label="查看聊天记录" onClick={history}/>
      <Tool icon="panel" label="好友资料卡" active={open} onClick={toggle}/>
    </header>
    <div className="fr-messages" ref={list} role="log" onScroll={e => {
      const el = e.currentTarget
      setBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 36)
    }}>
      {more && <button className="fr-earlier fr-link" onClick={history}>查看更早记录</button>}
      {!entries.length && <div className="fr-none">和 {nameOf(friend)} 打个招呼吧</div>}
      {entries.map((entry, index) => {
        const { message: m, incoming } = entry
        const label = day(m.timestamp)
        return <React.Fragment key={m.msg_id}>
          {(!index || label !== day(entries[index-1].message.timestamp)) && <div className="fr-day"><span>{label}</span></div>}
          <article className={'fr-msg' + (incoming ? '' : ' mine')}>
            {incoming && <Avatar person={friend} size={28}/>}
            <div className="fr-content">
              <div className="fr-bubble">
                <div>{describe(m, entries)}</div>
                <FileLink m={m}/>
                <div className="fr-actions">
                  {entry.status && <b>{status[entry.status]}</b>}{entry.onWay && <b>正在过去</b>}
                  <Actions run={run} send={send} entry={entry}/>
                </div>
              </div>
              <div className="fr-meta"><time>{clock(m.timestamp)}</time>
                {!incoming && <span>{entry.pending ? '待送达' : entry.seq <= friend.readThrough ? '已读' : '已送达'}</span>}
                <div className="fr-react">
                  <Tool label="引用回复" icon="reply" onClick={() => setReply(entry)}/>
                  {['👍','❤️','👌'].map(emoji => <button key={emoji} onClick={() =>
                    send({ type: 'reaction', payload: { target_id: m.msg_id, emoji } })}>{emoji}</button>)}
                </div>
              </div>
            </div>
          </article>
        </React.Fragment>
      })}
    </div>
    {!bottom && <button className="fr-new" onClick={() => setBottom(true)}>回到最新消息 ↓</button>}
    {friend.typing && <small className="fr-typing">•••　对方正在输入…</small>}
    <ChatInput send={send} peer={peer} entries={entries} reply={reply} clear={() => setReply(undefined)} error={error}/>
  </section>
}
