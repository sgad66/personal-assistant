import { useEffect, useRef, useState } from 'react'
import type { Contact, ContactPrefs, Entry } from '@shared/social'
import Icon from '../Icon'
import { describe, type Run } from './Messages'
import { parseTags } from './Account'
import { Avatar, FileLink, Modal, Search, Tool, clock, day, errorText, nameOf, preview, states } from './Common'

async function photoOf(file: File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('请选择不超过 10 MB 的 JPG、PNG 或 WebP 图片')
  }
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 160
    const side = Math.min(image.width, image.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0,0,160,160)
    ctx.drawImage(image, (image.width-side)/2, (image.height-side)/2, side, side, 0, 0, 160, 160)
    return canvas.toDataURL('image/jpeg', .86)
  } finally { image.close() }
}

function EditDetails({ friend, save, close }: {
  friend: Contact; save: (change: Partial<ContactPrefs>) => Promise<boolean>; close: () => void
}) {
  const [invalid, setInvalid] = useState(false)
  return <form className="fr-form" onSubmit={async e => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const tags = parseTags(String(data.get('tags')))
    if (tags.length > 12 || tags.some(t => t.length > 24)) { setInvalid(true); return }
    if (await save({ remark: String(data.get('remark')), tags })) close()
  }}>
    <label>备注名<input autoFocus name="remark" placeholder="输入备注名" maxLength={40} defaultValue={friend.remark}/></label>
    <label>好友标签<input name="tags" defaultValue={friend.tags.join('，')} placeholder="用逗号分隔"/></label>
    {invalid && <p role="alert">最多 12 个标签，每个不超过 24 个字。</p>}
    <div className="fr-end"><button type="button" onClick={close}>取消</button><button className="fr-primary">保存</button></div>
  </form>
}

export function Profile({ friend: f, run, close, history, drawer }: {
  friend: Contact; run: Run; close: () => void; history: (shared: boolean) => void; drawer: boolean
}) {
  const [editing, edit] = useState(false)
  const [shared, setShared] = useState<Entry[]>([])
  const [confirm, setConfirm] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const peer = f.pubkey
  useEffect(() => {
    let active = true
    void window.pa.social({ op: 'history', options: { peer, shared: true } })
      .then(v => { if (active) setShared(v.history.slice(-3).reverse()) })
      .catch(err => { if (active) setError(errorText(err)) })
    return () => { active = false }
  }, [peer, f.latest?.msg_id])
  const save = (change: Partial<ContactPrefs>) => run({ op: 'preferences', peer, prefs: {
    pinned: f.pinned, muted: f.muted, remark: f.remark, tags: f.tags, ...change
  } })
  return <aside className="fr-profile" aria-label="好友资料">
    {drawer && <div className="fr-between"><b>好友名片</b><Tool label="关闭资料" icon="close" onClick={close}/></div>}
    <div className="fr-hero">
      <button className="fr-photo" title="设置本地好友头像" aria-label="设置本地好友头像" onClick={() => upload.current?.click()}>
        <Avatar person={f} state={f.state} size={72}/>
      </button>
      <input ref={upload} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={async e => {
        const image = e.target.files?.[0]
        e.target.value = ''
        if (!image) return
        setError('')
        try { await run({ op: 'avatar', peer, photo: await photoOf(image) }) }
        catch (err) { setError(errorText(err)) }
      }}/>
      {f.avatar && <button className="fr-link fr-reset" onClick={() => run({ op: 'avatar', peer, photo: null })}>恢复默认头像</button>}
      <h2>{nameOf(f)}</h2>
      {f.remark && <small>昵称 · {f.nickname}</small>}
      {f.bio && <p>{f.bio}</p>}
      <span className="fr-badge"><i className="fr-dot" data-state={f.state}/>桌面端 · {states[f.state]}</span>
    </div>
    <button className="fr-history-btn" onClick={() => history(false)}>
      <Icon name="history" size={16}/>聊天记录<Icon name="chevronRight" size={15}/>
    </button>
    <div className="fr-card">
      {(['pinned','muted'] as const).map(key => <button role="switch" aria-checked={f[key]} key={key}
        className="fr-switch" onClick={() => save({ [key]: !f[key] })}>
        <Icon name={key === 'pinned' ? 'thumbtack' : 'muted'} size={16}/>
        {key === 'pinned' ? '置顶聊天' : '消息免打扰'}<i/>
      </button>)}
    </div>
    <div className="fr-card">
      {editing ? <EditDetails friend={f} save={save} close={() => edit(false)}/> : <>
        <div className="fr-between"><small>备注名</small><button className="fr-link" onClick={() => edit(true)}>编辑</button></div>
        <button className="fr-remark" onClick={() => edit(true)}>{f.remark || '点击设置备注名'}</button>
        <div className="fr-tags"><small>好友标签</small>
          {f.tags.length ? f.tags.map(t => <span key={t}>{t}</span>) : <button onClick={() => edit(true)}>添加标签</button>}
        </div>
      </>}
    </div>
    <div>
      <button className="fr-between fr-shared" onClick={() => history(true)}>
        共同文件与媒体<Icon name="chevronRight" size={14}/>
      </button>
      {error && <p role="alert">{error}</p>}
      {shared.length ? shared.map(({ message: m }) => <button key={m.msg_id} className="fr-file" onClick={() => history(true)}>
        <Icon name={m.type === 'chat' ? 'attach' : 'note'} size={16}/>
        <span>{preview(m)}</span><small>{day(m.timestamp)}</small>
      </button>) : <small>暂无共同文件记录</small>}
    </div>
    <details><summary>连接信息</summary><p>{f.address}</p><small>公钥 · {peer}</small></details>
    <button type="button" className="fr-danger fr-remove" onClick={() => setConfirm(true)}>
      <Icon name="trash" size={15}/>移除好友
    </button>
    {confirm && <Modal title="移除好友" close={() => setConfirm(false)}>
      <div className="fr-form">
        <p>确定要移除好友「{nameOf(f)}」吗？未送达的消息将被取消。</p>
        <div className="fr-end">
          <button className="fr-secondary" onClick={() => setConfirm(false)}>取消</button>
          <button className="fr-danger" onClick={() => {
            setConfirm(false)
            void run({ op: 'remove', peer })
          }}>确认移除</button>
        </div>
      </div>
    </Modal>}
  </aside>
}

export function History({ friend, shared, close }: { friend: Contact; shared: boolean; close: () => void }) {
  const [query, change] = useState('')
  const [items, setItems] = useState<Entry[]>([])
  const [before, setBefore] = useState<number>()
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const peer = friend.pubkey
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const delay = window.setTimeout(() => {
      void window.pa.social({ op: 'history', options: { peer, query, before, shared } }).then(v => {
        if (!active) return
        const page = v.history.slice().reverse()
        setItems(old => before ? [...old, ...page] : page)
        setMore(!!v.more)
      }).catch(e => { if (active) setError(errorText(e)) })
        .finally(() => { if (active) setLoading(false) })
    }, query && !before ? 220 : 0)
    return () => { active = false; window.clearTimeout(delay) }
  }, [peer, query, shared, before])
  return <Modal title={(shared ? '共同文件与媒体' : '聊天记录') + ' · ' + nameOf(friend)} close={close}>
    <Search value={query} change={q => { change(q); setBefore(undefined); setItems([]) }} placeholder="搜索聊天记录"/>
    <div className="fr-archive">
      {items.map(({ message: m, incoming }) => <article key={m.msg_id}>
        <div className="fr-between"><b>{incoming ? nameOf(friend) : '我'}</b><small>{day(m.timestamp)} {clock(m.timestamp)}</small></div>
        <p>{describe(m, items)}</p><FileLink m={m}/>
      </article>)}
      {error ? <p role="alert">{error}</p> : loading ? <p className="fr-none">正在读取…</p>
        : more && items.length ? <button className="fr-link" onClick={() => setBefore(items[items.length-1].seq)}>查看更早记录</button>
        : !items.length && <p className="fr-none">{query ? '没有匹配的记录' : '暂无记录'}</p>}
    </div>
  </Modal>
}
