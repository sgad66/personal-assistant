import React, { useState } from 'react'
import {
  emailSender, emailSenders, splitEmailSenders, type ConnectorActionResult, type ConnectorsView,
  type EmailSearchInput, type EmailSearchResult, type EmailUpdate
} from '@shared/connectors'
import EmailConnectForm from './EmailConnectForm'
import { StationAdd, StationHeading, StationTextModel } from './StationControls'
import Icon from './Icon'

const date = (time: number) => new Date(time).toLocaleString('zh-CN', {
  year: new Date(time).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
})
const aiNote = '开启后只整理匹配的新邮件，提取要点、行动和截止时间。云端模型会收到脱敏后的主题和正文节选，可能消耗额度。附件不会发送。'
const issues = {
  private: '可能含登录信息，已跳过 AI 整理',
  noText: '未找到可整理的正文',
  unavailable: '文字模型不可用，请检查助手的 AI 设置',
  failed: '正文读取或 AI 整理失败，请查看原邮件'
}

function Digest({ mail }: { mail: EmailUpdate }) {
  const { digest, summarizing, aiIssue } = mail
  if (summarizing || aiIssue) return <p className="mail-ai-note">{aiIssue ? issues[aiIssue] : 'AI 正在整理…'}</p>
  if (!digest) return null
  return <div className="mail-digest">
    <p><span><Icon name="spark" size={13}/>AI · {digest.category}</span>{digest.summary}</p>
    {!!digest.actions.length && <ul>{digest.actions.map((action, i) => <li key={i}>{action}</li>)}</ul>}
    {digest.deadline && <p className="mail-deadline"><Icon name="clock" size={13}/>截止时间参考 · {digest.deadline}</p>}
  </div>
}

interface ListProps {
  selected: readonly string[]
  add: (address: string) => void
  disabled: boolean
}

function MailList({ updates, selected, add, disabled }: ListProps & { updates: readonly EmailUpdate[] }) {
  return <div className="station-mail-list">
    {updates.map((mail, i) => {
      const { subject, sender, senderAddress, time } = mail
      const address = emailSender.safeParse(senderAddress)
      return <article key={i}>
        <div>
          <strong>{subject}</strong>
          <div className="mail-byline">
            <p>{sender}{senderAddress && senderAddress !== sender && <span>〈{senderAddress}〉</span>}</p>
            {address.success && !selected.includes(address.data) &&
              <button className="station-link" disabled={disabled} aria-label={'监测发件人 ' + address.data}
                onClick={() => add(address.data)}><Icon name="plus" size={12}/>监测此人</button>}
          </div>
        </div>
        <time>{date(time)}</time>
        <Digest mail={mail}/>
      </article>
    })}
  </div>
}

function InboxSearch({ account, ...list }: ListProps & { account: string }) {
  const [result, setResult] = useState<EmailSearchResult>()
  const [pending, setPending] = useState(false)
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || list.disabled) return
    const data = new FormData(event.currentTarget)
    const query = String(data.get('query')).trim()
    if (!query) return setResult({ ok: false, message: '请输入发件人或主题' })
    setPending(true)
    setResult(undefined)
    try {
      const field = data.get('field') as EmailSearchInput['field']
      setResult(await window.pa.connectors.searchEmail({ account, query, field }))
    } catch {
      setResult({ ok: false, message: '检索失败，请稍后重试' })
    } finally {
      setPending(false)
    }
  }
  return <div className="station-editor mail-search">
    <form role="search" aria-label="检索邮箱" onSubmit={submit} onChange={() => setResult(undefined)}>
      <div className="station-fields">
        <select name="field" aria-label="检索范围" disabled={pending}>
          <option value="all">发件人或主题</option><option value="from">发件人</option><option value="subject">主题</option>
        </select>
        <input name="query" type="search" required autoFocus maxLength={120} autoComplete="off"
          aria-label="邮件关键词" placeholder="姓名、邮箱或主题" disabled={pending}/>
        <button className="btn btn-primary btn-sm" disabled={pending || list.disabled}>{pending ? '检索中…' : '检索收件箱'}</button>
      </div>
    </form>
    {!result && <p>可查连接前的邮件，不限监测发件人。只读主题、发件人和时间。</p>}
    {result && (result.ok ? <>
      <p aria-live="polite">{!result.total ? '收件箱中没有匹配的邮件' :
        '找到 ' + result.total + ' 封' + (result.total > result.updates.length ? '，显示最近 ' + result.updates.length + ' 封' : '')}</p>
      <MailList updates={result.updates} {...list}/>
    </> : <p role="alert">{result.message}</p>)}
  </div>
}

type Panel = 'remove' | 'password' | 'senders' | 'ai'

export default function EmailMonitor({ view, disabled, onView, hidden, updates, searching }: {
  view: ConnectorsView
  hidden: boolean
  updates: readonly EmailUpdate[]
  searching: boolean
  disabled: boolean
  onView: (view: ConnectorsView) => void
}): React.ReactElement {
  const [adding, setAdding] = useState(false)
  const [panel, setPanel] = useState<Panel>()
  const [draft, setDraft] = useState('')
  const [lookup, setLookup] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; message: string; checkedAt?: number }>()
  const mail = view.items.find(item => item.id === 'email')
  const account = mail?.account ?? ''
  const senders = view.emailSenders ?? []
  const ai = !!view.emailUseAssistant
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
        setPanel(undefined)
      }
    } catch {
      setNotice({ ok: false, message: '邮箱操作失败，请稍后重试。', checkedAt: mail?.lastSyncAt })
    } finally {
      setPending(false)
    }
  }

  function toggle(next?: Panel) {
    setPanel(next === panel ? undefined : next)
    if (next === 'senders') setDraft(senders.join('\n'))
    setNotice(undefined)
  }
  const selected = panel === 'senders' ? splitEmailSenders(draft.toLowerCase()) : senders
  const list: ListProps = {
    disabled: busy || panel === 'remove' || panel === 'password' || panel === 'ai', selected,
    add(address) {
      setPanel('senders')
      setNotice(undefined)
      setDraft([...selected, address].join('\n'))
    }
  }
  function save(addresses: readonly string[], useAssistant: boolean) {
    const parsed = emailSenders.safeParse(addresses)
    if (!parsed.success) {
      setNotice({ ok: false, message: '请填写完整的发件人邮箱，最多 50 个', checkedAt: mail?.lastSyncAt })
      return
    }
    void run(() => api.editSource({ kind: 'emailMonitoring', account, senders: parsed.data, useAssistant }))
  }
  const cancel = <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => toggle()}>取消</button>

  return <section className="station-box station-email" aria-label="邮件监测" hidden={hidden}>
    <div className="station-foot mail-heading">
      <StationHeading icon="mail" count={account ? 1 : 0}>邮件监测</StationHeading>
      {account ? <div className="mail-actions" role="group" aria-label="收件箱操作">
        <button className="btn btn-ghost btn-sm" aria-expanded={lookup} disabled={busy}
          onClick={() => { setLookup(!lookup); setNotice(undefined) }}>
          <Icon name={lookup ? 'close' : 'search'} size={16}/>{lookup ? '收起检索' : '检索邮件'}
        </button>
        <button className="btn btn-primary btn-sm" disabled={busy || !!panel} aria-busy={pending && !panel}
          onClick={() => void run(() => api.checkFeeds('email'))}>
          <Icon name="refresh" size={16}/>{pending && !panel ? '检查中…' : '检查新邮件'}
        </button>
      </div> : <StationAdd label="邮箱" open={adding} disabled={busy}
        toggle={() => { setAdding(!adding); setNotice(undefined) }}/>}
    </div>
    {mail?.account && <div className="station-account">
      <div className="mail-overview">
        <div className="mail-identity">
          <h3>{account}</h3>
          <small className={mail.lastError ? 'is-error' : 'is-on'}>{mail.lastError ? '检查失败' : '已连接'}</small>
          <div className="mail-account-tools" role="group" aria-label="邮箱管理">
            <button className="icon-button" title="更新邮箱授权码" aria-label="更新邮箱授权码" disabled={busy}
              aria-expanded={panel === 'password'} onClick={() => toggle('password')}><Icon name="key" size={15}/>授权码</button>
            <button className="icon-button" title="断开邮箱" aria-label="断开邮箱" disabled={busy}
              aria-expanded={panel === 'remove'} onClick={() => toggle('remove')}><Icon name="unlink" size={15}/>断开</button>
          </div>
        </div>
        <div className="mail-meta">
          <p>{mail.detail}</p>
          <p>{mail.lastSyncAt ? '最近检查 ' + date(mail.lastSyncAt) : '尚未检查'} · 累计收录 {view.emailStationReceived ?? mail.received} 封</p>
        </div>
        <div className="mail-options" role="group" aria-label="邮件监测设置">
          <button className="btn btn-sm" title={senders.join('\n') || '当前监测全部发件人'}
            aria-label={senders.length ? '已指定 ' + senders.length + ' 位发件人' : undefined}
            aria-expanded={panel === 'senders'} disabled={busy || panel === 'remove'}
            onClick={() => toggle('senders')}>
            <Icon name="friends" size={16}/>{senders.length ? <>发件人<span>{senders.length}</span></> : '指定发件人'}
          </button>
          <button className="btn btn-sm mail-ai" aria-expanded={panel === 'ai'} disabled={busy || panel === 'remove'}
            aria-label={ai ? 'AI 整理已开启' : undefined} onClick={() => toggle('ai')}>
            <Icon name="spark" size={16}/>AI 整理{ai && <span>已开</span>}
          </button>
        </div>
      </div>
      {mail.lastError && <p role="alert">{mail.lastError}</p>}
      {panel === 'password' && <form className="station-editor" onSubmit={event => {
        event.preventDefault()
        const password = String(new FormData(event.currentTarget).get('password') ?? '')
        void run(() => api.editSource({ kind: 'email', account, password }))
      }}>
        <div className="station-fields">
          <label>新授权码 / 应用密码<input autoFocus required name="password" type="password" maxLength={1024}
            disabled={busy} autoComplete="new-password" placeholder="验证成功后替换，保留已收记录"/></label>
          <div className="station-actions">
            <button className="btn btn-primary btn-sm" disabled={busy}><Icon name="check" size={15}/>{pending ? '验证中…' : '验证并保存'}</button>
            {cancel}
          </div>
        </div>
      </form>}
      {panel === 'senders' && <form className="station-editor" onSubmit={e => { e.preventDefault(); save(selected, ai) }}>
        <div className="station-fields">
          <label>监测发件人<textarea name="senders" autoFocus value={draft} autoComplete="off" disabled={busy} maxLength={12800}
            rows={Math.max(2, Math.min(6, selected.length))} spellCheck={false}
            onChange={e => { setDraft(e.target.value); setNotice(undefined) }} placeholder="每行一个完整邮箱，也可用逗号分隔"/></label>
        </div>
        <p>留空监测全部。也可从下方邮件或检索结果中选择。此设置只影响监控站。</p>
        <div className="station-actions">
          <button className="btn btn-primary btn-sm" disabled={busy}><Icon name="check" size={15}/>保存发件人</button>
          {!!draft && <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
            onClick={() => { setDraft(''); setNotice(undefined) }}>清空名单</button>}
          {cancel}
        </div>
      </form>}
      {panel === 'ai' && <div className="station-editor">
        <p><StationTextModel/>{ai ? '关闭后停止整理后续新邮件，已生成的摘要会保留。' : aiNote}</p>
        <div className="station-actions">
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save(senders, !ai)}>
            <Icon name="spark" size={15}/>{ai ? '关闭 AI 整理' : '开启 AI 整理'}
          </button>
          {cancel}
        </div>
      </div>}
      {panel === 'remove' && <div className="station-editor mail-disconnect">
        <p>断开后会停止收信并清除本站的发件人设置和邮件摘要，原邮箱中的邮件会保留。</p>
        <div className="station-actions">
          {cancel}
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void run(() => api.disconnect('email'))}>确认断开邮箱</button>
        </div>
      </div>}
    </div>}
    {!account && !adding && <p className="station-empty">连接邮箱，可指定发件人、检索收件箱或让 AI 整理新邮件。</p>}
    {!account && adding && <div className="station-account">
      <p>按监控站设置检查连接后的新邮件，保留最近 20 封匹配摘要。默认只读主题、发件人和时间。</p>
      <EmailConnectForm presets={view.emailPresets} disabled={busy}
        onConnect={input => void run(() => api.connectEmail({ ...input, stationOnly: true }))}>
        <label className="connector-field mail-connect-senders">
          <span>指定发件人（可选）</span>
          <input name="senders" disabled={busy} autoComplete="off" maxLength={12800} placeholder="完整邮箱，多个用逗号分隔，留空监测全部"/>
        </label>
        <div className="mail-connect-ai">
          <label><input name="useAssistant" type="checkbox" disabled={busy}/>AI 整理新邮件</label>
          <p><StationTextModel/>{aiNote}</p>
        </div>
        <button className="btn btn-primary" disabled={busy}>{pending ? '正在连接…' : '连接邮箱'}</button>
      </EmailConnectForm>
    </div>}
    {notice && notice.checkedAt === mail?.lastSyncAt && (!mail?.lastError || !notice.ok || panel) &&
      <p role={notice.ok ? 'status' : 'alert'}>{notice.message}</p>}
    {lookup && account && <InboxSearch account={account} {...list}/>}
    {lookup && !!updates.length && <h3>监测记录</h3>}
    {!!updates.length && <>
      <MailList updates={searching || expanded ? updates : updates.slice(0, 2)} {...list}/>
      {!searching && updates.length > 2 && <button className="btn btn-quiet btn-sm mail-expand" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}><Icon name={expanded ? 'arrowUp' : 'arrowDown'} size={15}/>{expanded ? '收起' : '查看最近 ' + updates.length + ' 封'}</button>}
    </>}
    {!!senders.length && !updates.length && !lookup && <p>暂无所选发件人的监测记录，可用「检索邮件」查找历史邮件。</p>}
  </section>
}
