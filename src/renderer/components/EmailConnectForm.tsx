import React, { useState } from 'react'
import { splitEmailSenders, type EmailConnectInput, type EmailProviderPreset } from '@shared/connectors'

export default function EmailConnectForm({ presets, disabled, onConnect, children }: {
  presets: readonly EmailProviderPreset[]
  disabled: boolean
  onConnect: (input: EmailConnectInput) => void
  children?: React.ReactNode
}): React.ReactElement {
  const [provider, setProvider] = useState('qq')
  const preset = presets.find(item => item.id === provider)

  return <form id="connect-email" onSubmit={event => {
    event.preventDefault()
    if (!preset || disabled) return
    const data = new FormData(event.currentTarget)
    onConnect({
      provider: preset.id,
      email: String(data.get('email')).trim(),
      password: String(data.get('password')),
      ...(data.has('senders') ? { senders: splitEmailSenders(String(data.get('senders'))), useAssistant: data.has('useAssistant') } : {}),
      ...(preset.custom ? { host: String(data.get('host')).trim(), port: Number(data.get('port')) } : {})
    })
  }}>
    <div className="connector-form">
      <label className="connector-field">
        <span>邮箱类型</span>
        <select disabled={disabled} value={provider} onChange={event => setProvider(event.target.value)}>
          {presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="connector-field">
        <span>邮箱地址</span>
        <input required disabled={disabled} type="email" name="email" autoComplete="username" placeholder="you@example.com"/>
      </label>
      <label className="connector-field">
        <span>授权码 / 应用密码</span>
        <input key={provider} required disabled={disabled} type="password" name="password" autoComplete="current-password" placeholder="请输入授权码或应用密码"/>
      </label>
      {preset?.custom && <div className="connector-field-row">
        <label className="connector-field">
          <span>IMAP 服务器</span>
          <input required disabled={disabled} name="host" placeholder="imap.school.edu.cn"/>
        </label>
        <label className="connector-field is-narrow">
          <span>端口</span>
          <input required disabled={disabled} type="number" min="1" max="65535" name="port" defaultValue={preset.port}/>
        </label>
      </div>}
      {children}
    </div>
    {preset && <p className="connector-hint">{preset.hint}</p>}
  </form>
}
