import React, { useEffect, useState } from 'react'
import type { ConnectorActionResult, ConnectorsView } from '@shared/connectors'
import { BUPT_AUTH, BUPT_NOTICES, WEBSITE_INTERVALS, buptListAddress, type WebsiteAction, type WebsiteNotice, type WebsiteView } from '@shared/website'
import { addWebsiteAssignment, readAssignments } from './home/AssignmentTodos'
import Icon from './Icon'
import { StationAdd, StationHeading } from './StationControls'

type Submit = (action: WebsiteAction) => Promise<boolean>
const stamp = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function SiteForm({ site, initialUrl, disabled, submit, cancel }: {
  site?: WebsiteView; initialUrl?: string; disabled: boolean; submit: Submit; cancel: () => void
}) {
  const [url, setUrl] = useState(initialUrl ?? site?.url ?? '')
  const [name, setName] = useState(site?.name ?? '')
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
  const changing = site && site.url !== url.trim()
  const campus = /^http:/i.test(url.trim()) && !!buptListAddress(url)
  const campusLogin = campus && (!site || changing)
  return <form className="station-account website-form" onSubmit={e => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const fields = { name, url, confirmCampusHttp: data.has('campus'), keywords: String(data.get('keywords') ?? ''),
      details: data.has('details'), useAssistant: data.has('useAssistant'),
      intervalMinutes: Number(data.get('interval')) as WebsiteView['intervalMinutes'] }
    void submit(site ? { ...fields, action: 'edit', id: site.id } : { ...fields, action: 'add' })
      .then(ok => { if (ok) cancel() })
  }}>
    {!site && <div className="station-actions">
      <button className="btn btn-sm" type="button" disabled={disabled} onClick={() => {
        setUrl(BUPT_NOTICES)
        setName('北邮校园门户')
      }}><Icon name="book" size={16}/>填入北邮校园门户</button>
      <p>请先连接校园网或学校提供的 VPN。</p>
    </div>}
    <div className="station-fields">
      <label>通知列表网址<input type="url" required autoFocus={!site} autoComplete="off" spellCheck={false}
        disabled={disabled} maxLength={2048} placeholder="https://example.edu.cn/news/" value={url}
        onChange={e => setUrl(e.target.value)}/></label>
      <label>网站名称<input maxLength={80} value={name} disabled={disabled} placeholder="默认使用域名"
        onChange={e => setName(e.target.value)}/></label>
      <label>关注关键词<input name="keywords" disabled={disabled} defaultValue={site?.keywords.join('，')} maxLength={300}
        placeholder="考试，选课，竞赛"/></label>
      <label>网站检查频率<select name="interval" disabled={disabled} defaultValue={site?.intervalMinutes ?? 5}>
        {Object.entries(WEBSITE_INTERVALS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select></label>
    </div>
    <p>关键词用逗号分隔，匹配任一词，留空接收全部。只提醒新增的匹配通知。</p>
    <label className="website-details"><input type="checkbox" name="details" disabled={disabled} defaultChecked={site?.details ?? true}/>
      读取正文和同站 PDF、DOCX 附件，为匹配的新通知生成摘要</label>
    <label className="website-details"><input key={changing ? url : 'current'} type="checkbox" name="useAssistant"
      disabled={disabled} defaultChecked={!changing && !!site?.useAssistant}/>
      使用助手当前的文字 AI 筛选标题和生成摘要</label>
    <p>{model && '助手文字模型 · ' + model + '。'}开启后立即重筛列表，关注“竞赛”也可匹配“挑战杯校内选拔赛”。</p>
    <p>云端模型会收到脱敏后的关注词、候选标题和摘要所需的正文及附件节选。登录凭据和原文件留在本机。关闭后仅在本机处理。</p>
    {campus ? <>
      <p>北邮门户使用 HTTP，网页和会话信息可能以明文传输。仅在 {BUPT_AUTH} 输入账号、密码或验证码。</p>
      {campusLogin && <label className="website-details"><input name="campus" required type="checkbox" disabled={disabled}/>
        我已连接可信校园网或学校 VPN，同意访问北邮 HTTP 门户</label>}
    </> : <p>请填写 HTTPS 列表网址，勿粘贴含登录票据的地址。登录状态仅在本机加密保存。</p>}
    {changing && !!site.updates.length && <label className="website-details"><input type="checkbox" required/>
      更换网址后清空此来源的通知记录，重新记录当前列表</label>}
    <div className="station-actions website-submit">
      <button type="submit" className="btn btn-primary btn-sm" disabled={disabled}>{campusLogin ? '保存并登录' : site ? '保存设置' : '添加并检查'}</button>
      <button type="button" className="btn btn-quiet btn-sm" onClick={cancel} disabled={disabled}>取消</button>
    </div>
  </form>
}

// Leave an incomplete date for the user rather than inventing a year or a time.
function deadlineInput(value?: string): string {
  const fields = value?.match(/^(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})[日号]?\s*(\d{1,2})[:：时点](\d{1,2})分?$/)
  if (!fields) return ''
  const [, year, month, day, hour, minute] = fields.map(v => v.padStart(2, '0'))
  return year + '-' + month + '-' + day + 'T' + hour + ':' + minute
}

function Notice({ item, open, summarize, disabled }: {
  item: WebsiteNotice; open: () => void; summarize?: () => void; disabled: boolean
}) {
  const taskId = 'website-' + item.id
  const [added, setAdded] = useState(() => readAssignments().some(task => task.id === taskId))
  const [editing, setEditing] = useState(false)
  const [failed, setFailed] = useState(false)
  return <article className="website-notice">
    <button className="station-link" onClick={open} disabled={disabled}>{item.title} ↗</button>
    {item.summary && <p>{item.assistantSummary ? '助手 AI 摘要' : item.analyzed ? '本机摘要' : '原文摘录'} · {item.summary}</p>}
    {item.deadline && <p className="website-deadline">截止时间参考 · {item.deadline}</p>}
    {!!item.attachments?.length && <p>已读附件 · {item.attachments.join('、')}</p>}
    {item.partial && <p>部分正文或附件未能读取，请打开原文核对。</p>}
    <div className="station-foot">
      <p>{[item.date, item.important && '重要', item.semantic && 'AI 匹配', item.baseline && '已有通知'].filter(Boolean).join(' · ')}</p>
      {!editing && <div className="station-actions">
        {summarize && !item.assistantSummary && <button className="btn btn-quiet btn-sm" disabled={disabled} onClick={summarize}>
          <Icon name="spark" size={15}/>AI 摘要
        </button>}
        <button className="btn btn-quiet btn-sm" disabled={added} onClick={() => setEditing(true)}>
          <Icon name={added ? 'check' : 'plus'} size={15}/>{added ? '已加入待办' : '加入待办'}
        </button>
      </div>}
    </div>
    {editing && <form className="station-fields" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const title = String(data.get('title') ?? '').trim()
      if (!title) return
      try {
        addWebsiteAssignment(taskId, title, String(data.get('due') ?? ''))
        setAdded(true)
        setEditing(false)
      } catch { setFailed(true) }
    }}>
      <label>待办标题<input required autoFocus name="title" maxLength={120} defaultValue={item.title.slice(0, 120)}/></label>
      <label>截止时间（可选）<input type="datetime-local" name="due" defaultValue={deadlineInput(item.deadline)}/></label>
      <div className="station-actions">
        <button className="btn btn-primary btn-sm">确认加入待办</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing(false)}>取消</button>
      </div>
      {failed && <p role="alert">待办未能保存，请重试。</p>}
    </form>}
  </article>
}

function Site({ site, disabled, submit, check, notices, searching }: {
  site: WebsiteView; disabled: boolean; submit: Submit; check: () => void
  notices?: readonly WebsiteNotice[]; searching: boolean
}) {
  const { id, browsing, checking, updates, recent, session } = site
  const [panel, setPanel] = useState<'edit' | 'campus' | 'clear' | 'remove'>()
  const campusAddress = buptListAddress(site.url)
  const canSwitch = campusAddress && site.url !== campusAddress && site.lastError &&
    !site.lastSyncAt && !site.requiresLogin && session === 'none'
  const [expanded, setExpanded] = useState(false)
  const busy = disabled || checking || browsing
  const toggleForm = () => setPanel(panel === 'edit' || panel === 'campus' ? undefined : 'edit')
  const renderNotice = (item: WebsiteNotice) => <Notice key={item.id} item={item} disabled={busy}
    open={() => submit({ action: 'open', id, itemId: item.id })}
    summarize={site.useAssistant && site.details && !site.requiresLogin
      ? () => submit({ action: 'summarize', id, itemId: item.id }) : undefined}/>
  const status = browsing ? '窗口已打开' : checking ? '正在检查…' : site.requiresLogin ? '待登录' :
    site.lastError ? '检查失败' : site.intervalMinutes ? '监听中' : ''
  return <section className="station-account website-source" aria-label={site.name} hidden={!notices}>
    <div className="station-foot">
      <h3>{site.name}{status && <small className={site.lastError || site.requiresLogin ? 'is-error' : 'is-on'}>{status}</small>}</h3>
      <div className="station-actions">
        <button className={'btn btn-sm ' + (site.requiresLogin ? 'btn-primary' : 'btn-quiet')} disabled={busy}
          onClick={() => submit({ action: 'login', id })}>
          <Icon name="shield" size={16}/>{session === 'none' ? '打开网站登录' : site.requiresLogin ? '重新登录' : '打开网站'}
        </button>
        <button className="btn btn-quiet btn-sm" disabled={busy} onClick={check}><Icon name="refresh" size={16}/>检查网站</button>
        <button className="icon-button" title="编辑网站" aria-label={'编辑网站 ' + site.name} disabled={busy}
          onClick={toggleForm}><Icon name="pencil" size={16}/></button>
        <button className="icon-button" title="移除网站" aria-label={'移除网站 ' + site.name} disabled={disabled}
          onClick={() => setPanel('remove')}><Icon name="trash" size={16}/></button>
      </div>
    </div>
    <p>{new URL(site.url).hostname} · {WEBSITE_INTERVALS[site.intervalMinutes]}
      {site.lastSyncAt ? ' · 最近检查 ' + stamp.format(site.lastSyncAt) : ''}
      {recent ? ' · 读取 ' + recent.count + ' 条通知' : ''}
      {site.keywords.length ? ' · 关注关键词 ' + site.keywords.join('、') : ''}</p>
    <div className="station-actions">
      {session !== 'none' && <p>{session === 'saved' ? '登录状态已在本机加密保存' : '登录仅在此次运行期间保留，重启后可能需要重新登录'}</p>}
      {(session !== 'none' || site.requiresLogin || browsing) && <button className="btn btn-sm btn-quiet" disabled={disabled}
        onClick={() => setPanel('clear')}>清除本机登录</button>}
      <button className="btn btn-sm btn-quiet" disabled={busy} onClick={toggleForm} aria-expanded={panel === 'edit' || panel === 'campus'}>
        <Icon name="spark" size={15}/>{site.useAssistant ? '助手 AI 已开启' : '设置助手 AI'}
      </button>
    </div>
    {site.useAssistant && site.aiWarning && !checking && !browsing && <p role="status">{site.aiWarning}</p>}
    {browsing ? <p role="status">{session !== 'none' && !site.requiresLogin ? '网站窗口打开期间暂停监听，请关闭网站窗口以继续。' :
      '请核对窗口顶部的域名。登录完成后关闭网站窗口，助手会重新检查列表。'}</p>
      : site.lastError && !checking && <p role="alert">{site.lastError}</p>}
    {canSwitch && panel !== 'campus' && <button className="btn btn-primary btn-sm" disabled={busy}
      onClick={() => setPanel('campus')}>改用北邮原网址</button>}
    {(panel === 'edit' || panel === 'campus') && <SiteForm key={panel} site={site}
      initialUrl={panel === 'campus' ? campusAddress : undefined} disabled={busy} cancel={() => setPanel(undefined)} submit={submit}/>}
    {(panel === 'remove' || panel === 'clear') && <div className="station-actions">
      <p>{panel === 'remove' ? '将删除本站的登录、设置和通知记录。' : '将清除本站登录并暂停自动检查，保留已收通知。'}</p>
      <button className="btn btn-quiet btn-sm" disabled={disabled} onClick={() => setPanel(undefined)}>取消</button>
      <button className="btn btn-primary btn-sm" disabled={disabled} onClick={() => {
        submit({ action: panel, id })
        setPanel(undefined)
      }}>{panel === 'remove' ? '确认移除网站' : '确认清除登录'}</button>
    </div>}
    {!updates.length && site.lastSyncAt && <p>暂无匹配的通知。</p>}
    {!updates.length && !!recent?.notices.length && <p>最近读取的通知</p>}
    {(searching || expanded ? notices : notices?.slice(0, 3))?.map(renderNotice)}
    {!searching && updates.length > 3 && <button className="btn btn-sm btn-quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? '收起通知' : '查看最近 ' + updates.length + ' 条通知'}</button>}
  </section>
}

export default function WebsiteMonitor({ view, disabled, onView, hidden, matches, searching }: {
  view: ConnectorsView; disabled: boolean; onView: (view: ConnectorsView) => void
  hidden: boolean; matches: ReadonlyMap<string, readonly WebsiteNotice[]>; searching: boolean
}): React.ReactElement {
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const sites = view.websites ?? []
  const busy = pending || disabled
  async function run(action: () => Promise<ConnectorActionResult>, added = false, checkedId?: string) {
    setPending(true)
    setError('')
    try {
      const result = await action()
      onView(result.view)
      if (!result.ok && !result.view.websites?.some(site => site.id === checkedId && site.lastError)) setError(result.message)
      if (added && result.ok) setAdding(false)
      return result.ok
    } catch { setError('网站操作失败，请稍后重试。'); return false }
    finally { setPending(false) }
  }
  const submit: Submit = action => run(() => window.pa.connectors.website(action), action.action === 'add')
  return <section className="station-box station-websites" aria-label="网站监听" hidden={hidden}>
    <div className="station-foot">
      <StationHeading icon="globe" count={matches.size}>网站监听</StationHeading>
      <StationAdd label="网站" open={adding} disabled={busy} toggle={() => { setAdding(!adding); setError('') }}/>
    </div>
    {!sites.length && !adding && <p className="station-empty">添加北邮校园门户或其他网站，跟踪通知列表的更新。</p>}
    {view.websiteWarning && <p role="alert">{view.websiteWarning}</p>}
    {adding && <SiteForm disabled={busy} cancel={() => { setAdding(false); setError('') }} submit={submit}/>}
    {error && <p role="alert">{error}</p>}
    {sites.map(site => <Site key={site.id} site={site} disabled={busy} submit={submit} searching={searching} notices={matches.get(site.id)}
      check={() => void run(() => window.pa.connectors.checkFeeds(site.id), false, site.id)}/>)}
  </section>
}
