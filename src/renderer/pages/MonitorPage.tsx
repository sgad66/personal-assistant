import React, { useEffect, useMemo, useState } from 'react'
import {
  STATION_INTERVALS, STATION_NOTIFICATIONS, type ConnectorActionResult, type ConnectorsView,
  type EmailUpdate, type FeedStatusView, type WechatLatest, type WeReadAccount
} from '@shared/connectors'
import { events, repoEvent, repositoryFeed, type RepoEvent } from '@shared/monitor-source'
import Icon from '../components/Icon'
import EmailConnectForm from '../components/EmailConnectForm'
import WebsiteMonitor from '../components/WebsiteMonitor'
import { StationAdd, StationHeading, StationToolbar, type StationSection } from '../components/StationControls'
import StationSourceEditor from '../components/StationSourceEditor'
import { searchStation } from './station-search'
import MonitorPluginImport from './MonitorPluginImport'
import { PluginTools } from '../components/PluginTools'
import { useNavigationStore } from '../stores/navigation-store'
import './monitor-page.css'

const repoKinds = ['GitHub', 'RSS / Atom'] as const
const wechatKinds = ['公众号全称', '公众号 RSS'] as const
type AddKind = typeof repoKinds[number] | typeof wechatKinds[number]
const date = (time: number) => new Date(time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const beijingTime = (time: number) => new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })

function SourceHeader({ wechat, count, kind, disabled, onChange }: {
  wechat?: boolean
  count: number
  kind?: AddKind
  disabled: boolean
  onChange: (kind?: AddKind) => void
}): React.ReactElement {
  const kinds = wechat ? wechatKinds : repoKinds
  return <>
    <div className="station-foot">
      <StationHeading icon={wechat ? 'bubble' : 'code'} count={count}>
        {wechat ? '微信公众号' : 'GitHub 仓库与订阅'}
      </StationHeading>
      <StationAdd label={wechat ? '公众号' : '仓库或订阅'} open={!!kind} disabled={disabled}
        toggle={() => onChange(kind ? undefined : kinds[0])}/>
    </div>
    {kind && <div className="station-actions station-kinds">
      {kinds.map(k => <button type="button" key={k} className="btn btn-sm"
        aria-pressed={kind === k} disabled={disabled} onClick={() => onChange(k)}>{k}</button>)}
    </div>}
  </>
}

function EmailMonitor({ view, disabled, onView, hidden, updates, searching }: {
  view: ConnectorsView
  hidden: boolean
  updates: readonly EmailUpdate[]
  searching: boolean
  disabled: boolean
  onView: (view: ConnectorsView) => void
}): React.ReactElement {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState('')
  const [removing, setRemoving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; message: string; checkedAt?: number }>()
  const mail = view.items.find(item => item.id === 'email')
  const account = mail?.account ?? ''
  const busy = pending || disabled
  const api = window.pa.connectors

  async function run(action: () => Promise<ConnectorActionResult>) {
    setPending(true)
    setNotice(undefined)
    try {
      const result = await action()
      onView(result.view)
      const next = result.view.items.find(item => item.id === 'email')
      if (!result.ok || !adding) setNotice({ ok: result.ok, message: result.message, checkedAt: next?.lastSyncAt })
      if (result.ok) {
        setAdding(false)
        setEditing('')
        setRemoving(false)
        if (!next?.account) setExpanded(false)
      }
    } catch {
      setNotice({ ok: false, message: '邮箱操作失败，请稍后重试。', checkedAt: mail?.lastSyncAt })
    } finally {
      setPending(false)
    }
  }

  return <section className="station-box station-email" aria-label="邮件监测" hidden={hidden}>
    <div className="station-foot">
      <StationHeading icon="mail" count={mail?.account ? 1 : 0}>邮件监测</StationHeading>
      {!mail?.account && <StationAdd label="邮箱" open={adding} disabled={busy}
        toggle={() => { setAdding(!adding); setNotice(undefined) }}/>}
    </div>
    {mail?.account && <div className="station-account">
      <div className="station-foot">
        <h3>{mail.account}<small className={mail.lastError ? 'is-error' : 'is-on'}>{mail.lastError ? '检查失败' : '已连接'}</small></h3>
        <div className="station-actions">
          {removing ? <>
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setRemoving(false)}>取消</button>
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void run(() => api.disconnect('email'))}>确认断开邮箱</button>
          </> : <>
            <button className="btn btn-quiet btn-sm" disabled={busy || editing === account} onClick={() => void run(() => api.checkFeeds('email'))}>
              <Icon name="search" size={16}/>{pending && !editing ? '检查中…' : '检查新邮件'}
            </button>
            <button className="icon-button" title="更新邮箱授权码" aria-label="更新邮箱授权码" disabled={busy}
              aria-expanded={editing === account} onClick={() => { setEditing(editing === account ? '' : account); setNotice(undefined) }}>
              <Icon name="pencil" size={16}/>
            </button>
            <button className="icon-button" title="断开邮箱" aria-label="断开邮箱" disabled={busy}
              onClick={() => { setEditing(''); setRemoving(true); setNotice(undefined) }}><Icon name="trash" size={16}/></button>
          </>}
        </div>
      </div>
      <p>{mail.detail}</p>
      <p>{mail.lastSyncAt ? '最近检查 ' + date(mail.lastSyncAt) : '尚未检查'} · 已收 {mail.received} 封</p>
      {mail.lastError && <p role="alert">{mail.lastError}</p>}
      {editing === mail.account && <form className="station-editor" onSubmit={event => {
        event.preventDefault()
        const password = String(new FormData(event.currentTarget).get('password') ?? '')
        void run(() => api.editSource({ kind: 'email', account: editing, password }))
      }}>
        <div className="station-fields">
          <label>新授权码 / 应用密码<input autoFocus required name="password" type="password" maxLength={1024}
            disabled={busy} autoComplete="new-password" placeholder="验证成功后替换，保留已收记录"/></label>
          <div className="station-actions">
            <button className="btn btn-primary btn-sm" disabled={busy}>{pending ? '验证中…' : '验证并保存'}</button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
              onClick={() => { setEditing(''); setNotice(undefined) }}>取消</button>
          </div>
        </div>
      </form>}
      {removing && <p>断开后会停止收信并清除本站的邮件摘要，原邮箱中的邮件会保留。</p>}
    </div>}
    {!mail?.account && !adding && <p className="station-empty">连接邮箱，查看新邮件的主题、发件人和时间。</p>}
    {!mail?.account && adding && <div className="station-account">
      <p>按监控站设置检查连接后的新邮件。显示最近 20 封的主题、发件人和时间，不下载正文和附件。</p>
      <EmailConnectForm presets={view.emailPresets} disabled={busy}
        onConnect={input => void run(() => api.connectEmail({ ...input, stationOnly: true }))}>
        <button className="btn btn-primary" disabled={busy}>{pending ? '正在连接…' : '连接邮箱'}</button>
      </EmailConnectForm>
    </div>}
    {notice && notice.checkedAt === mail?.lastSyncAt && (!mail?.lastError || removing || editing) &&
      <p role={notice.ok ? 'status' : 'alert'}>{notice.message}</p>}
    {!!updates.length && <div className="station-mail-list">
      {(searching || expanded ? updates : updates.slice(0, 2)).map(({ subject, sender, time }, i) =>
        <article key={i}>
          <div><strong>{subject}</strong><p>{sender}</p></div>
          <time>{date(time)}</time>
        </article>)}
      {!searching && updates.length > 2 && <button className="btn btn-quiet btn-sm" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '查看最近 ' + updates.length + ' 封'}</button>}
    </div>}
  </section>
}

function WechatQuery({ accounts, publishers, articles, hidden, onSaved }: {
  accounts?: readonly WeReadAccount[]
  publishers: (WeReadAccount | FeedStatusView)[]
  hidden: boolean
  articles: ConnectorsView['articles']
  onSaved: (result: ConnectorActionResult) => void
}): React.ReactElement {
  const [kind, setKind] = useState<AddKind>()
  const [results, setResults] = useState<Record<string, WechatLatest | undefined>>({})
  const [loading, setLoading] = useState<string>()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState('')
  const [removing, setRemoving] = useState('')
  const [login, setLogin] = useState<'offline' | 'session' | 'saved'>('offline')
  const [panelError, setPanelError] = useState('')
  const scanning = React.useRef(false)
  async function refreshLogin() {
    if (!window.pa.connectors.weRead) return
    const [connected, saved] = await Promise.all([
      window.pa.connectors.weRead('status'), window.pa.connectors.weRead('saved')
    ])
    setLogin(connected === true ? saved === true ? 'saved' : 'session' : 'offline')
  }

  useEffect(() => {
    void refreshLogin().catch(() => {})
    return () => {
      if (scanning.current) void window.pa.connectors.weRead('cancel').catch(() => {})
    }
  }, [])

  async function remove(id: string) {
    setLoading(id)
    setPanelError('')
    try {
      if (id === 'disconnect') {
        const status = await window.pa.connectors.weRead('disconnect')
        if (typeof status !== 'boolean' && !status.ok) return setPanelError(status.message)
        setLogin('offline')
        setResults({})
      } else {
        const result = await window.pa.connectors.removeFeed(id)
        if (!result.ok) return setPanelError(result.message)
        setResults(previous => ({ ...previous, add: undefined, [id]: undefined }))
      }
      setRemoving('')
    } catch {
      setPanelError('操作失败，请稍后重试。')
    } finally {
      setLoading(undefined)
    }
  }

  async function query(id: string) {
    function setResult(value?: WechatLatest) {
      if (value?.ok && value.accountId) {
        const key = value.accountId
        setResults(previous => ({ ...previous, [id]: undefined, [key]: value }))
        setKind(undefined)
        setName('')
        return
      }
      setResults(previous => ({ ...previous, [id]: value }))
    }
    setLoading(id)
    setRemoving('')
    setPanelError('')
    setResult(undefined)
    try {
      const viaWeRead = id === 'add' || accounts?.some(account => account.id === id)
      if (viaWeRead && !window.pa.connectors.weRead) throw new Error('No handler registered')
      const response = await window.pa.connectors.latestWechat(id === 'add' ? { name } : id)
      setResult(response)
      if (!response.ok && response.qr) {
        scanning.current = true
        const final = await window.pa.connectors.weRead('confirm')
        setResult(typeof final === 'boolean' ? { ok: false, message: '扫码未完成，请重试。' } : final)
      }
      if (viaWeRead) await refreshLogin()
    } catch (error) {
      const stale = typeof window.pa.connectors.latestWechat !== 'function' || typeof window.pa.connectors.weRead !== 'function' ||
        (error instanceof Error && /No handler registered/i.test(error.message))
      setResult({ ok: false, message: stale
        ? '当前后台版本不支持公众号查询。请在系统托盘右键选择「退出」，然后重新启动助手。'
        : '公众号查询服务未响应，请稍后重试。' })
    } finally {
      scanning.current = false
      setLoading(undefined)
    }
  }

  async function saveRss(form: HTMLFormElement) {
    const data = new FormData(form)
    setLoading('add')
    setPanelError('')
    try {
      const result = await window.pa.connectors.addFeed({
        url: String(data.get('address')).trim(), name: String(data.get('name')), wechat: true
      })
      if (!result.ok) return setPanelError(result.message)
      setKind(undefined)
    } catch {
      setPanelError('公众号订阅保存失败，请稍后重试。')
    } finally {
      setLoading(undefined)
    }
  }

  return <section className="station-box station-wechat" aria-label="微信公众号" aria-live="polite" hidden={hidden}>
    <SourceHeader wechat count={publishers.length} kind={kind} disabled={!!loading} onChange={next => {
      setKind(next)
      setResults(prev => ({ ...prev, add: undefined }))
      setPanelError('')
    }}/>
    {!accounts && <p role="alert">从系统托盘退出并重新启动助手后，即可按全称添加公众号。</p>}
    {accounts && kind === '公众号全称' && <form className="station-account-form" onSubmit={event => { event.preventDefault(); void query('add') }}>
      <input aria-label="公众号全称" placeholder="输入微信公众号全称" autoFocus required maxLength={100} value={name}
        disabled={!!loading} onChange={event => { setName(event.target.value); setResults(prev => ({ ...prev, add: undefined })) }}/>
      <button className="btn btn-primary" disabled={!!loading || !name.trim()}>
        {loading === 'add' ? '正在查找…' : '添加并查询'}
      </button>
    </form>}
    {kind === '公众号 RSS' && <form className="station-fields" onSubmit={e => { e.preventDefault(); void saveRss(e.currentTarget) }}>
      <label>公众号 RSS 桥地址<input autoFocus required name="address" disabled={!!loading} placeholder="https://example.org/feed.xml"/></label>
      <label>名称<input name="name" disabled={!!loading} placeholder="默认使用域名"/></label>
      <button className="btn btn-primary" disabled={!!loading}>保存公众号</button>
    </form>}
    {results.add && <WechatResult result={results.add}/>}
    {panelError && <p role="alert">{panelError}</p>}
    {!publishers.length && !kind && <p className="station-empty">输入公众号全称或 RSS 桥地址，跟踪最新推文。</p>}
    {publishers.map(item => {
      const { id, name } = item
      const bridge = 'url' in item
      const current = results[id]
      const article = articles?.[id] ?? (current?.ok ? current : undefined)
      return <section key={id} aria-label={name} className="station-account" data-account={id}>
        <div className="station-foot">
          <h3>{name}{bridge ? <small>公众号 RSS</small> : item.alias && <small>{item.alias}</small>}</h3>
          <div className="station-actions">
            {removing === id ? <>
              <button className="btn btn-quiet btn-sm" onClick={() => setRemoving('')}>取消</button>
              <button className="btn btn-quiet btn-sm" disabled={!!loading} onClick={() => void remove(id)}>确认移除公众号</button>
            </> : <>
              <button className="btn btn-quiet btn-sm" disabled={!!loading} onClick={() => void query(id)}>
                <Icon name="search" size={16}/>{loading === id ? '查询中…' : '查询最新推文'}
              </button>
              <button className="icon-button" title={bridge ? '编辑公众号订阅' : '编辑公众号备注'} aria-label={'编辑公众号 ' + name}
                disabled={!!loading} aria-expanded={editing === id} onClick={() => setEditing(editing === id ? '' : id)}>
                <Icon name="pencil" size={16}/>
              </button>
              <button className="icon-button" aria-label={'移除 ' + name}
                disabled={!!loading} onClick={() => { setEditing(''); setRemoving(id) }}><Icon name="trash" size={16}/></button>
            </>}
          </div>
        </div>
        {editing === id && <StationSourceEditor source={item} disabled={!!loading} cancel={() => setEditing('')} onSaved={onSaved}/>}
        {bridge && !!item.keywords.length && <p>关键词 · {item.keywords.join('、')}</p>}
        {bridge && item.lastError && <p role="alert">拉取失败 · {item.lastError}</p>}
        {current && !current.ok && <WechatResult result={current}/>}
        {article && (!current || current.ok || !current.qr) && <>
          {((current && !current.ok) || (!bridge && login === 'offline')) && <p>上次查询结果</p>}
          <WechatResult key={article.link} result={article}/>
        </>}
      </section>
    })}
    <div className="station-foot station-login">
      <p>{login === 'saved' ? '微信读书 · 登录已在本机加密保存 · 目录收录可能延迟' : login === 'session'
        ? '微信读书已连接 · 无法加密保存，退出后需重新扫码' : '首次查询用手机微信扫码，所有公众号共用登录。'}</p>
      {login !== 'offline' && (removing === 'disconnect'
        ? <div className="station-actions">
          <button className="btn btn-quiet btn-sm" onClick={() => setRemoving('')}>取消</button>
          <button className="btn btn-quiet btn-sm" disabled={!!loading} onClick={() => void remove('disconnect')}>确认清除本机登录</button>
        </div>
        : <button className="btn btn-quiet btn-sm" disabled={!!loading} onClick={() => setRemoving('disconnect')}>断开登录</button>)}
    </div>
  </section>
}

function WechatResult({ result }: { result: WechatLatest }): React.ReactElement {
  const [failed, setFailed] = useState(false)
  return result.ok ? <article>
      <strong>{result.title}</strong>
      {result.time !== null ? <p>发布时间 · {beijingTime(result.time)}（北京时间）</p> : <>
        {result.directoryTime && <p>微信读书目录时间 · {beijingTime(result.directoryTime)}（北京时间）</p>}
        <p>原文发布时间暂未核实，可打开原文查看或稍后重新查询。</p>
      </>}
      <button className="station-link" onClick={() => void window.pa.desktop.openExternal(result.link)
        .then(r => setFailed(!r.opened)).catch(() => setFailed(true))}>{result.link} ↗</button>
      {failed && <p role="alert">未能打开原文，请复制链接。</p>}
    </article> : result.qr ? <div className="station-qr">
      <img width="180" height="180" src={result.qr} alt="微信读书登录二维码"/>
      <p>{result.message}</p>
      <button className="btn btn-quiet btn-sm" onClick={() => void window.pa.connectors.weRead('cancel')}>取消扫码</button>
    </div> : <p role="alert">{result.message}</p>
}

export default function MonitorPage(): React.ReactElement {
  const page = React.useRef<HTMLElement>(null)
  const [view, setView] = useState<ConnectorsView>()
  const [section, setSection] = useState<StationSection>('all')
  const [query, setQuery] = useState('')
  const [showAllUpdates, setShowAllUpdates] = useState(false)
  const [kind, setKind] = useState<AddKind>()
  const [event, setEvent] = useState<RepoEvent>('commits')
  const openSettings = useNavigationStore(state => state.openSettings)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState('')
  const [editing, setEditing] = useState('')
  const [removing, setRemoving] = useState('')
  const api = window.pa.connectors
  useEffect(() => {
    void api.getView().then(setView).catch(() => setNotice('读取订阅失败，请重新打开监控站'))
    return api.onChanged(setView)
  }, [api])

  const unread = view?.stationUnread
  useEffect(() => {
    if (!unread) return
    const markSeen = () => {
      if (!document.hidden) void api.markStationSeen(unread).catch(() => setNotice('未读状态保存失败'))
    }
    markSeen()
    document.addEventListener('visibilitychange', markSeen)
    return () => document.removeEventListener('visibilitychange', markSeen)
  }, [api, unread])

  async function run(action: () => Promise<ConnectorActionResult>, done?: () => void) {
    setBusy(true)
    setNotice('')
    try {
      const result = await action()
      setView(result.view)
      setNotice(result.message)
      if (result.ok) done?.()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '操作失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    const address = String(data.get('address')).trim()
    void run(async () => {
      const source = kind === 'GitHub' ? repositoryFeed(address, event) : { url: address, name: String(data.get('name')) }
      const saved = await api.addFeed({ ...source, keywords: String(data.get('keywords') ?? '') })
      if (!saved.ok) return saved
      setKind(undefined)
      setSelected('')
      if (kind !== 'GitHub') return saved
      const feed = saved.view.feeds.find(item => item.url.toLowerCase() === source.url.toLowerCase())
      if (!feed) return saved
      setSelected(feed.id)
      setNotice('正在查询 ' + feed.name + '…')
      const checked = await api.checkFeeds(feed.id)
      return { ...checked, message: checked.ok ? '已开启监控 · ' + feed.name : '仓库已保存。' + checked.message }
    })
  }

  function openLink(link: string) {
    void window.pa.desktop.openExternal(link)
      .then(result => { if (!result.opened) setNotice('无法打开链接') }).catch(() => setNotice('无法打开链接'))
  }

  const results = useMemo(() => view && searchStation(view, query), [view, query])
  const searching = !!query.trim()
  const sources = results?.sources ?? []
  const plugins = results?.plugins ?? []
  const hasPlugins = !!view?.plugins?.length
  const active = !hasPlugins && section === 'plugins' ? 'all' : section
  const visible = (key: StationSection, matches: boolean) =>
    (active === 'all' || active === key) && (!searching || matches)
  const sitesVisible = visible('sites', !!results?.sites.size)
  const sourcesVisible = visible('sources', !!sources.length)
  const publishersVisible = visible('publishers', !!results?.publishers.length)
  const messagesVisible = visible('messages', !!results?.messages)
  const pluginsVisible = !!plugins.length && visible('plugins', true)
  const count = [sitesVisible, sourcesVisible, publishersVisible, messagesVisible].filter(Boolean).length
  const selectedSource = sources.find(feed => feed.id === selected)
  const filtered = useMemo(() => selectedSource ? [selectedSource] : sources, [sources, selectedSource])
  const updates = useMemo(() => filtered
    .flatMap(feed => (feed.updates ?? []).map(update => ({ feed, ...update })))
    .sort((a, b) => b.time - a.time), [filtered])
  const settings = view?.station
  function select(next: StationSection) {
    setNotice('')
    setSection(next)
    page.current?.scrollTo(0, 0)
  }
  function search(text: string) {
    page.current?.scrollTo(0, 0)
    setNotice('')
    setQuery(text)
    setSelected('')
    setShowAllUpdates(false)
  }
  function reveal(next: ConnectorsView) {
    setView(next)
    setNotice('')
  }
  function savedSource(result: ConnectorActionResult) {
    setView(result.view)
    setNotice(result.message)
  }
  const previewUpdates = !searching && active === 'all' && updates.length > 3
  return <main className="page station" ref={page}>
    <header className="page-top">
      <div className="page-top-copy"><h1>监控站</h1>
        {settings && <p>{STATION_INTERVALS[settings.intervalMinutes]}{view?.websites?.length ? '（网站单独设置）' : ''} · {STATION_NOTIFICATIONS[settings.notification]}</p>}
      </div>
      <div className="station-actions">
        <button className="btn btn-quiet" data-guide="market" onClick={() => useNavigationStore.getState().navigate('plugins')}>
          <Icon name="panel" size={16}/>插件市场
        </button>
        <MonitorPluginImport plugins={view?.plugins} disabled={busy || !view} onInstalled={result => {
          setSection('plugins')
          search('')
          savedSource(result)
        }}/>
        <button className="btn btn-quiet" data-guide="interval" onClick={() => openSettings('notify')}>
          <Icon name="settings" size={16}/>监控设置
        </button>
        <button className="btn btn-primary" disabled={busy || !view} onClick={() => void run(() => api.checkFeeds(), () => setSelected(''))}>
          <Icon name="refresh" size={16}/>{busy ? '处理中…' : '立即监测'}
        </button>
      </div>
    </header>
    <StationToolbar section={active} select={select} plugins={hasPlugins} query={query} search={search}/>
    {notice && <p role="status">{notice}</p>}
    {searching && !count && !pluginsVisible && <div className="station-no-match">
      <p role="status">没有找到匹配的来源或动态</p>
      {active !== 'all' && <button className="btn btn-quiet btn-sm" onClick={() => select('all')}>搜索全部分类</button>}
      <button className="btn btn-quiet btn-sm" onClick={() => { setSection('all'); search('') }}>查看全部监控</button>
    </div>}
    {view && results && <div className="station-grid" data-split={count > 1}>
      <WebsiteMonitor view={view} hidden={!sitesVisible} matches={results.sites} searching={searching}
        disabled={busy} onView={reveal}/>
      <section className="station-box station-feeds" aria-label="仓库与订阅" hidden={!sourcesVisible}>
        <SourceHeader kind={kind} count={sources.length} disabled={busy} onChange={next => {
          setKind(next)
          setNotice('')
        }}/>
        {kind && <form onSubmit={e => { e.preventDefault(); submit(e.currentTarget) }}>
          <div className="station-fields" key={kind}>
            <label>{kind === 'GitHub' ? 'GitHub 仓库全称' : '订阅地址'}
              <input required autoFocus name="address" disabled={busy} placeholder={kind === 'GitHub' ? '所有者/仓库名，如 microsoft/vscode' : 'https://example.org/feed.xml'}/>
            </label>
            {kind === 'GitHub' ? <label>监控事件<select disabled={busy} value={event} onChange={e => setEvent(e.target.value as RepoEvent)}>
              {Object.entries(events).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label> : <label>名称<input name="name" disabled={busy} placeholder="默认使用域名"/></label>}
            {!(kind === 'GitHub' && (event === 'pulls' || event === 'commits')) &&
              <label>关键词（可选）<input name="keywords" disabled={busy} placeholder="逗号分隔，匹配任一词"/></label>}
            <button className="btn btn-primary" disabled={busy}>开启监控</button>
          </div>
          <p>{kind === 'GitHub' ? '支持公开仓库全称或 GitHub 链接。提交只看默认分支最新一条，PR 显示所有未读的开放请求。' :
            '支持公共网络的 RSS、Atom 和 JSON Feed。'}</p>
        </form>}
        {!sources.length && !kind && <p className="station-empty">添加 GitHub 仓库或 RSS 订阅，跟踪提交、PR 和新文章。</p>}
        {!!sources.length && <div className="station-columns">
          <div>
            {sources.map(feed => <article key={feed.id}>
              <div className="station-foot">
                <strong>{feed.name}</strong>
                <div className="station-actions">
                  <button className="btn btn-quiet btn-sm" disabled={busy}
                    onClick={() => void run(() => api.checkFeeds(feed.id), () => setSelected(feed.id))}>
                    <Icon name="search" size={16}/>查询
                  </button>
                  <button className="icon-button" title="编辑订阅" aria-label={'编辑订阅 ' + feed.name} disabled={busy}
                    aria-expanded={editing === feed.id} onClick={() => { setRemoving(''); setEditing(editing === feed.id ? '' : feed.id) }}>
                    <Icon name="pencil" size={16}/>
                  </button>
                  <button className="icon-button" aria-label={'移除 ' + feed.name} disabled={busy}
                    onClick={() => { setEditing(''); setRemoving(removing === feed.id ? '' : feed.id) }}><Icon name="trash" size={16}/></button>
                </div>
              </div>
              <p>{feed.lastSyncAt ? date(feed.lastSyncAt) + ' 检查' : '尚未查询'} · {repoEvent(feed.url) === 'pulls'
                ? (searching ? '匹配未读 ' : '本站未读 ') + (feed.updates?.length ?? 0) : repoEvent(feed.url) === 'commits' ? '仅最新提交' : '已收 ' + feed.received + ' 条'}</p>
              {!!feed.keywords.length && <p>关键词 · {feed.keywords.join('、')}</p>}
              {feed.lastError && <p role="alert">拉取失败 · {feed.lastError}</p>}
              {editing === feed.id && <StationSourceEditor source={feed} disabled={busy}
                cancel={() => setEditing('')} onSaved={savedSource}/>}
              {removing === feed.id && <div className="station-actions">
                <button className="btn btn-quiet btn-sm" onClick={() => setRemoving('')}>取消</button>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void run(() => api.removeFeed(feed.id), () => {
                  setRemoving('')
                  if (selected === feed.id) setSelected('')
                })}>确认移除订阅</button>
              </div>}
            </article>)}
          </div>
          <div className="station-latest">
            <div className="station-foot">
              <h3>最新动态</h3>
              {sources.length > 1 && <select aria-label="筛选监控源" value={selectedSource?.id ?? ''} onChange={e => setSelected(e.target.value)}>
                <option value="">全部来源</option>{sources.map(feed => <option key={feed.id} value={feed.id}>{feed.name}</option>)}
              </select>}
            </div>
            {!updates.length && <p>{filtered.every(feed => repoEvent(feed.url) === 'pulls' && feed.lastSyncAt)
              ? '暂无未读的开放 PR。' : '暂无匹配的更新。'}</p>}
            {(previewUpdates && !showAllUpdates ? updates.slice(0, 3) : updates).map(({feed, title, time, link}, i) => <article key={feed.id + ':' + i}>
              {link ? <button className="station-link" onClick={() => openLink(link)}>
                {title} ↗</button> : <strong>{title}</strong>}
              <div className="station-foot">
                {sources.length > 1 && <p>{feed.name}</p>}
                {!!time && <time>{date(time)}</time>}
                {link && repoEvent(feed.url) === 'pulls' && <button className="btn btn-quiet btn-sm" disabled={busy}
                  onClick={() => void run(() => api.readPull(feed.id, link, time))}>标为已读</button>}
              </div>
            </article>)}
            {previewUpdates && <button className="btn btn-quiet btn-sm" aria-expanded={showAllUpdates}
              onClick={() => setShowAllUpdates(!showAllUpdates)}>{showAllUpdates ? '收起动态' : '查看全部 ' + updates.length + ' 条动态'}</button>}
          </div>
        </div>}
      </section>
      <WechatQuery accounts={view.weReadAccounts} publishers={results.publishers} articles={view.articles} onSaved={savedSource}
        hidden={!publishersVisible}/>
      <EmailMonitor view={view} disabled={busy} onView={reveal} updates={results.messages ?? []}
        hidden={!messagesVisible} searching={searching}/>
    </div>}
    <div hidden={searching || (active !== 'all' && active !== 'plugins')}><PluginTools type="workflow"/></div>
    {pluginsVisible && <section className="station-box station-plugins" aria-label="我的插件">
      <StationHeading icon="panel" count={plugins.length}>我的插件</StationHeading>
      {plugins.map(plugin => {
        const key = 'plugin:' + plugin.id
        return <section key={key} className="station-account" aria-label={plugin.name}>
          <div className="station-foot">
            <div>
              <h3>{plugin.name}<small>v{plugin.version}</small></h3>
              <p title={plugin.url}>{new URL(plugin.url).hostname} · {!plugin.enabled ? '已暂停' :
                plugin.lastSyncAt ? date(plugin.lastSyncAt) + ' 检查' : '尚未监测'}</p>
            </div>
            <div className="station-actions">
              {removing === key ? <>
                <button className="btn btn-quiet btn-sm" onClick={() => setRemoving('')}>取消</button>
                <button className="btn btn-primary btn-sm" disabled={busy}
                  onClick={() => void run(() => api.managePlugin(plugin.id, 'remove'), () => setRemoving(''))}>确认卸载</button>
              </> : <>
                {plugin.enabled && <button className="btn btn-quiet btn-sm" disabled={busy}
                  onClick={() => void run(() => api.checkFeeds(key))}><Icon name="refresh" size={16}/>监测</button>}
                <button className="btn btn-quiet btn-sm" disabled={busy}
                  onClick={() => void run(() => api.managePlugin(plugin.id, plugin.enabled ? 'pause' : 'resume'))}>
                  {plugin.enabled ? '暂停' : '启用'}
                </button>
                <button className="icon-button" aria-label={'卸载 ' + plugin.name} disabled={busy}
                  onClick={() => setRemoving(key)}><Icon name="trash" size={16}/></button>
              </>}
            </div>
          </div>
          {plugin.lastError && <p role="alert">{plugin.lastError}{!!plugin.items.length && ' · 下方为上次结果'}</p>}
          {!plugin.items.length && !!plugin.lastSyncAt && !plugin.lastError && <p>暂无匹配的内容。</p>}
          {plugin.items.map(({ id, title, link, time }) => <article className="station-foot" key={id}>
            {link ? <button className="station-link" title={link} onClick={() => openLink(link)}>
              {title} ↗ <small>{new URL(link).hostname}</small>
            </button> : <strong>{title}</strong>}
            {time !== undefined && <time title={beijingTime(time)}>{date(time)}</time>}
          </article>)}
        </section>
      })}
    </section>}
  </main>
}
