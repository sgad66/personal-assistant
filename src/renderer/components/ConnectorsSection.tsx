import React, { useEffect, useState } from 'react'
import type {
  ConnectorActionResult,
  ConnectorId,
  ConnectorStatusView,
  ConnectorsView,
  EmailProviderId
} from '@shared/ipc-contracts'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import Icon from './Icon'

const STATE_LABEL: Readonly<Record<ConnectorStatusView['state'], string>> = {
  off: '未连接',
  connecting: '连接中…',
  on: '已连接',
  error: '需要检查'
}

const FEISHU_STEPS: readonly string[] = [
  '打开飞书开放平台 → 开发者后台 → 创建「企业自建应用」。',
  '在「添加应用能力」里开启机器人；在「事件与回调」里订阅「接收消息 im.message.receive_v1」，订阅方式选「使用长连接接收事件」。',
  '把应用发布上线（或先加自己为测试用户），回到这里粘贴 App ID 与 App Secret。'
]

export default function ConnectorsSection(): React.ReactElement {
  const [view, setView] = useState<ConnectorsView | undefined>(undefined)
  const [busy, setBusy] = useState<'email' | 'feishu' | 'feed' | 'email-test' | 'feishu-test' | 'feed-add' | undefined>(
    undefined
  )
  const [dialog, setDialog] = useState<'email' | 'feishu' | 'feed' | null>(null)
  const [tip, setTip] = useState<{ readonly text: string; readonly ok: boolean } | undefined>(undefined)
  const [noteOpen, setNoteOpen] = useState<ConnectorId | null>(null)

  const [provider, setProvider] = useState<EmailProviderId>('qq')
  const [emailAddress, setEmailAddress] = useState('')
  const [emailSecret, setEmailSecret] = useState('')
  const [customHost, setCustomHost] = useState('')
  const [customPort, setCustomPort] = useState('993')
  const [feishuAppId, setFeishuAppId] = useState('')
  const [feishuSecret, setFeishuSecret] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [feedName, setFeedName] = useState('')
  const [feedKeywords, setFeedKeywords] = useState('')
  const [formError, setFormError] = useState<string | undefined>(undefined)

  useEffect(() => {
    void window.pa?.connectors
      ?.getView?.()
      .then((next) => setView(next))
      .catch(() => undefined)
    return window.pa?.connectors?.onChanged?.((next) => setView(next))
  }, [])

  const preset = view?.emailPresets.find((item) => item.id === provider)

  const applyResult = (res: ConnectorActionResult | undefined): void => {
    if (!res) return
    setView(res.view)
    setTip({ text: res.message, ok: res.ok })
    if (res.ok) {
      setDialog(null)
      setFormError(undefined)
      setEmailSecret('')
      setFeishuSecret('')
    } else {
      setFormError(res.message)
    }
  }

  const connectEmail = async (): Promise<void> => {
    setFormError(undefined)
    setBusy('email-test')
    try {
      applyResult(
        await window.pa.connectors.connectEmail({
          provider,
          email: emailAddress.trim(),
          password: emailSecret,
          ...(provider === 'custom'
            ? { host: customHost.trim(), port: Number(customPort) || 993 }
            : {})
        })
      )
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '连接失败，请稍后重试')
    } finally {
      setBusy(undefined)
    }
  }

  const connectFeishu = async (): Promise<void> => {
    setFormError(undefined)
    setBusy('feishu-test')
    try {
      applyResult(
        await window.pa.connectors.connectFeishu({
          appId: feishuAppId.trim(),
          appSecret: feishuSecret.trim()
        })
      )
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '连接失败，请稍后重试')
    } finally {
      setBusy(undefined)
    }
  }

  const addFeed = async (): Promise<void> => {
    setFormError(undefined)
    setBusy('feed-add')
    try {
      const res = await window.pa.connectors.addFeed({
        url: feedUrl.trim(),
        name: feedName.trim(),
        keywords: feedKeywords.trim()
      })
      applyResult(res)
      if (res.ok) {
        setFeedUrl('')
        setFeedName('')
        setFeedKeywords('')
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '添加失败，请稍后重试')
    } finally {
      setBusy(undefined)
    }
  }

  const removeFeed = async (feedId: string): Promise<void> => {
    setBusy('feed')
    try {
      applyResult(await window.pa.connectors.removeFeed(feedId))
    } catch (error) {
      setTip({ text: error instanceof Error ? error.message : '删除失败', ok: false })
    } finally {
      setBusy(undefined)
    }
  }

  const checkFeeds = async (): Promise<void> => {
    setBusy('feed')
    try {
      applyResult(await window.pa.connectors.checkFeeds())
    } catch (error) {
      setTip({ text: error instanceof Error ? error.message : '检查失败', ok: false })
    } finally {
      setBusy(undefined)
    }
  }

  const disconnect = async (id: 'email' | 'feishu'): Promise<void> => {
    setBusy(id)
    try {
      applyResult(await window.pa.connectors.disconnect(id))
    } catch (error) {
      setTip({ text: error instanceof Error ? error.message : '断开失败', ok: false })
    } finally {
      setBusy(undefined)
    }
  }

  const items = view?.items ?? []

  return (
    <section className="settings-card connector-card">
      <header className="settings-head">
        <h2>消息接入</h2>
        <p>
          像登录第三方应用一样：点「连接」，按提示填一次登录信息，之后新邮件、飞书消息和订阅推文会自动进入助手收件箱，
          不用再自己写脚本或配回调地址。
        </p>
      </header>

      {tip && (
        <p className={`settings-note ${tip.ok ? '' : 'is-danger'}`}>
          {tip.text}
        </p>
      )}

      <ul className="connector-list" aria-label="消息来源">
        {items.map((item) => {
          const since = item.lastSyncAt
            ? `最近收取 ${formatDateLabel(item.lastSyncAt)} ${formatTime(item.lastSyncAt)}`
            : undefined
          return (
            <li key={item.id} className="connector-item">
              <div className="connector-main">
                <div className="connector-title">
                  <strong>{item.name}</strong>
                  <span className={`connector-badge is-${item.state}`}>
                    {item.id === 'feed' && item.state === 'on' ? '已订阅' : STATE_LABEL[item.state]}
                  </span>
                  {item.received > 0 && <span className="connector-count">已收 {item.received} 条</span>}
                </div>
                <p>{item.detail}</p>
                {item.account && <p className="connector-account">{item.account}</p>}
                {item.lastError && <p className="connector-error">{item.lastError}</p>}
                {since && <p className="connector-since">{since}</p>}
              </div>
              <div className="connector-actions">
                {item.id === 'feed' ? (
                  <>
                    {view && view.feeds.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        disabled={busy === 'feed'}
                        onClick={() => void checkFeeds()}
                      >
                        {busy === 'feed' ? '检查中…' : '立即检查'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setDialog('feed')
                        setFormError(undefined)
                      }}
                    >
                      添加订阅
                    </button>
                  </>
                ) : item.canConnect ? (
                  item.state === 'on' ? (
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      disabled={busy === item.id}
                      onClick={() => void disconnect(item.id === 'feishu' ? 'feishu' : 'email')}
                    >
                      {busy === item.id ? '正在断开…' : '断开'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setDialog(item.id === 'email' ? 'email' : 'feishu')
                        setFormError(undefined)
                      }}
                    >
                      连接
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setNoteOpen((current) => (current === item.id ? null : item.id))}
                  >
                    {noteOpen === item.id ? '收起' : '为什么不能登录'}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {view && view.feeds.length > 0 && (
        <div className="feed-list">
          <div className="feed-list-head">
            <span>已订阅 {view.feeds.length} 个源</span>
            <span>每 15 分钟自动检查</span>
          </div>
          {view.feeds.map((feed) => (
            <div key={feed.id} className="feed-item">
              <div className="feed-main">
                <div className="feed-title">
                  <strong>{feed.name}</strong>
                  {feed.keywords.length > 0 && (
                    <span className="feed-tags">{feed.keywords.map((keyword) => `#${keyword}`).join(' ')}</span>
                  )}
                </div>
                <p className="feed-url">{feed.url}</p>
                <p className="feed-meta">
                  {feed.lastSyncAt
                    ? `最近检查 ${formatDateLabel(feed.lastSyncAt)} ${formatTime(feed.lastSyncAt)}`
                    : '尚未检查'}
                  {feed.received > 0 ? ` · 已收 ${feed.received} 条` : ''}
                </p>
                {feed.lastError && <p className="connector-error">{feed.lastError}</p>}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy === 'feed'}
                onClick={() => void removeFeed(feed.id)}
              >
                删除
              </button>
            </div>
          ))}
        </div>
      )}

      {noteOpen && (
        <p className="settings-note connector-explain">
          {noteOpen === 'wechat'
            ? '微信官方没有开放「读取聊天记录」的接口，任何应用都无法像邮箱那样让你登录一次就同步消息。助手改用本机的桌面监听：屏幕上出现新消息时自动识别并归档；也可以把重要消息复制后按 Ctrl+Shift+V 直接丢进收件箱。'
            : 'QQ 同样没有开放个人聊天读取接口。日常使用可以开启桌面监听，或在聊天窗口复制消息后用 Ctrl+Shift+V 转发进来。'}
        </p>
      )}

      <details className="connector-advanced">
        <summary>高级：开发者接口（可选）</summary>
        <p>
          已配对的手机端仍可 POST <code>/api/v1/inbox/receive</code>，使用设备的 <code>x-pa-device</code> 与
          Bearer 凭证投递消息；相同设备、平台与 messageId 只接收一次。普通使用不需要关心这一节。
        </p>
      </details>

      {dialog && (
        <div className="connector-overlay" role="presentation" onClick={() => setDialog(null)}>
          <div
            className="connector-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={dialog === 'email' ? '连接邮箱' : dialog === 'feishu' ? '连接飞书' : '添加订阅源'}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="connector-dialog-head">
              <div>
                <h3>{dialog === 'email' ? '连接邮箱' : dialog === 'feishu' ? '连接飞书' : '添加订阅源'}</h3>
                <p>
                  {dialog === 'email'
                    ? '填一次授权码，之后应用在后台每 2 分钟检查新邮件。'
                    : dialog === 'feishu'
                      ? '填应用凭证后，应用会用长连接实时接收消息，不需要公网地址。'
                      : '公众号先转成 RSS 地址再填进来；博客、资讯站的原生 RSS / Atom 可以直接填。'}
                </p>
              </div>
              <button type="button" className="nebula-icon-btn" aria-label="关闭" onClick={() => setDialog(null)}>
                <Icon name="close" size={14} />
              </button>
            </header>

            {dialog === 'email' ? (
              <div className="connector-form">
                <label className="connector-field">
                  <span>邮箱类型</span>
                  <select
                    value={provider}
                    onChange={(event) => {
                      setProvider(event.target.value as EmailProviderId)
                      setFormError(undefined)
                    }}
                  >
                    {(view?.emailPresets ?? []).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="connector-field">
                  <span>邮箱地址</span>
                  <input
                    type="email"
                    value={emailAddress}
                    placeholder="you@qq.com"
                    autoComplete="username"
                    onChange={(event) => setEmailAddress(event.target.value)}
                  />
                </label>

                <label className="connector-field">
                  <span>授权码 / 应用密码</span>
                  <input
                    type="password"
                    value={emailSecret}
                    placeholder="不是登录密码"
                    autoComplete="current-password"
                    onChange={(event) => setEmailSecret(event.target.value)}
                  />
                </label>

                {provider === 'custom' && (
                  <div className="connector-field-row">
                    <label className="connector-field">
                      <span>IMAP 服务器</span>
                      <input
                        value={customHost}
                        placeholder="imap.school.edu.cn"
                        onChange={(event) => setCustomHost(event.target.value)}
                      />
                    </label>
                    <label className="connector-field is-narrow">
                      <span>端口</span>
                      <input
                        value={customPort}
                        inputMode="numeric"
                        onChange={(event) => setCustomPort(event.target.value)}
                      />
                    </label>
                  </div>
                )}

                {preset && <p className="connector-hint">{preset.hint}</p>}
              </div>
            ) : dialog === 'feishu' ? (
              <div className="connector-form">
                <ol className="connector-steps">
                  {FEISHU_STEPS.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <label className="connector-field">
                  <span>App ID</span>
                  <input
                    value={feishuAppId}
                    placeholder="cli_xxxxxxxxxxxxxxxx"
                    onChange={(event) => setFeishuAppId(event.target.value)}
                  />
                </label>
                <label className="connector-field">
                  <span>App Secret</span>
                  <input
                    type="password"
                    value={feishuSecret}
                    placeholder="应用的 App Secret"
                    onChange={(event) => setFeishuSecret(event.target.value)}
                  />
                </label>
              </div>
            ) : (
              <div className="connector-form">
                <label className="connector-field">
                  <span>订阅地址（RSS / Atom / JSON Feed）</span>
                  <input
                    value={feedUrl}
                    placeholder="https://example.com/feed.xml"
                    onChange={(event) => setFeedUrl(event.target.value)}
                  />
                </label>
                <label className="connector-field">
                  <span>名称（可选）</span>
                  <input
                    value={feedName}
                    placeholder="例如：学院通知 / 某公众号"
                    onChange={(event) => setFeedName(event.target.value)}
                  />
                </label>
                <label className="connector-field">
                  <span>只看含这些关键词的推文（可选，逗号分隔）</span>
                  <input
                    value={feedKeywords}
                    placeholder="招聘, 保研, 竞赛"
                    onChange={(event) => setFeedKeywords(event.target.value)}
                  />
                </label>
                <p className="connector-hint">
                  公众号本身没有开放接口，需要先用 RSS 桥（自建 WeRSS 或第三方公众号 RSS 服务）生成订阅地址；博客、学院通知站一般直接有 RSS。
                  首次添加只收最近 3 天的推文，避免把历史文章一次性灌进来。
                </p>
              </div>
            )}

            {formError && <p className="settings-note is-danger">{formError}</p>}

            <footer className="connector-dialog-actions">
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy === 'email-test' || busy === 'feishu-test' || busy === 'feed-add'}
                onClick={() =>
                  void (dialog === 'email' ? connectEmail() : dialog === 'feishu' ? connectFeishu() : addFeed())
                }
              >
                {busy === 'email-test' || busy === 'feishu-test' || busy === 'feed-add'
                  ? dialog === 'feed'
                    ? '正在添加…'
                    : '正在连接…'
                  : dialog === 'feed'
                    ? '添加'
                    : '连接'}
              </button>
            </footer>
          </div>
        </div>
      )}
    </section>
  )
}
