import { useState } from 'react'
import Icon from './Icon'
import type { ConnectorActionResult, FeedStatusView, WeReadAccount } from '@shared/connectors'
import { events, repoEvent, repositoryFeed, type RepoEvent } from '@shared/monitor-source'

type Source = FeedStatusView | WeReadAccount

export default function StationSourceEditor({ source, disabled, onSaved, cancel }: {
  source: Source; disabled: boolean; onSaved: (result: ConnectorActionResult) => void; cancel: () => void
}) {
  const feed = 'url' in source ? source : undefined
  const originalEvent = feed && repoEvent(feed.url)
  const originalAddress = feed && originalEvent ? new URL(feed.url).pathname.split('/').slice(2, 4).join('/') : feed?.url ?? ''
  const [address, setAddress] = useState(originalAddress)
  const [event, setEvent] = useState(originalEvent)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = pending || disabled
  const changed = originalAddress !== address.trim() || originalEvent !== event
  const hasKeywords = feed && !feed.wechat && event !== 'commits' && event !== 'pulls'

  async function save(form: HTMLFormElement) {
    const data = new FormData(form)
    let name = String(data.get('name') ?? '').trim()
    let url = address.trim()
    if (event) {
      try {
        const repo = repositoryFeed(address, event)
        url = repo.url
        name = changed ? repo.name : source.name
      } catch {
        setError('请输入公开仓库链接或 owner/repo')
        return
      }
    }
    setPending(true)
    setError('')
    try {
      const result = await window.pa.connectors.editSource(feed
        ? { kind: 'feed', id: source.id, url, name, reset: data.has('reset'),
            keywords: hasKeywords ? String(data.get('keywords') ?? '') : feed.keywords.join('，') }
        : { kind: 'publisher', id: source.id, alias: name })
      if (!result.ok) { setError(result.message); return }
      onSaved(result)
      cancel()
    } catch {
      setError('设置未能保存，请重试。')
    } finally {
      setPending(false)
    }
  }

  return <form className="station-editor" onSubmit={e => { e.preventDefault(); void save(e.currentTarget) }}>
    <div className="station-fields">
      {'url' in source ? <>
        <label>{event ? 'GitHub 仓库全称' : source.wechat ? '公众号 RSS 桥地址' : '订阅地址'}
          <input autoFocus required maxLength={2048} value={address} disabled={busy} onChange={e => setAddress(e.target.value)}/>
        </label>
        {event ? <label>监控事件<select value={event} disabled={busy} onChange={e => setEvent(e.target.value as RepoEvent)}>
          {Object.entries(events).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label> : <label>名称<input name="name" defaultValue={source.name} maxLength={100} disabled={busy}/></label>}
        {hasKeywords && <label>关键词（可选）<input name="keywords" defaultValue={source.keywords.join('，')}
          maxLength={1000} placeholder="逗号分隔，匹配任一词" disabled={busy}/></label>}
      </> : <label>本地备注<input name="name" autoFocus defaultValue={source.alias} disabled={busy}
        maxLength={100} placeholder="方便检索，留空清除备注"/></label>}
    </div>
    {changed && <label className="station-confirm"><input key={address + ':' + event} name="reset" type="checkbox" required disabled={busy}/>
      确认更换来源或事件，清空此订阅的旧记录</label>}
    {error && <p role="alert">{error}</p>}
    <div className="station-actions">
      <button className="btn btn-primary btn-sm" disabled={busy}><Icon name="check" size={15}/>{pending ? '保存中…' : '保存修改'}</button>
      <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={cancel}>取消</button>
    </div>
  </form>
}
