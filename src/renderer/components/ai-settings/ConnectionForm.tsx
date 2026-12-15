import React, { useId, useState } from 'react'
import { keyFor, type AiDraft } from '@shared/ai/draft'
import { apiBaseUrl, apiOrigin, isOpenSpeech, keyId } from '@shared/ai/endpoint-guard'
import { AI_CHANNELS, findPreset, orderedPresets, supportsChannel, type AiChannelKind, type PresetId } from '@shared/ai/preset-catalog'
import { issueFor, useAiSettingsStore } from '../../stores/ai-settings-store'
import { channelInfo, connectionError, issueText, providerName } from './connection-info'
import ModelField from './ModelField'
import Icon from '../Icon'

interface Props {
  draft: AiDraft
  channel: AiChannelKind
  forget: () => void
}

export default function ConnectionForm({ draft, channel, forget }: Props): React.ReactElement {
  const { catalog, view, saving, pickPreset, changeMode, overrideBinding, setKey, test, testing,
    testResults, testErrors, issues } = useAiSettingsStore()
  const [reveal, setReveal] = useState(false)
  const id = useId()
  const binding = draft.bindings[channel]
  const { presetId, endpoint, model } = binding
  const info = channelInfo[channel]
  const local = binding.mode === 'local' || !binding.enabled
  const custom = presetId === 'custom'
  const speech = channel === 'asr' && (presetId === 'openspeech' || isOpenSpeech(endpoint))
  const presets = orderedPresets(catalog).filter(preset => supportsChannel(preset, channel))
  const preset = findPreset(presetId, catalog)
  const key = keyFor(draft, binding)
  const stored = key?.hasStoredKey && !key.cleared
  const needsReentry = !stored && !key?.secret && view?.connections?.some(c => c.presetId === presetId && c.origin === '')
  const sharing = AI_CHANNELS.filter(other => {
    const b = draft.bindings[other]
    return other !== channel && b.mode === 'ai' && b.enabled && keyId(b.presetId, b.endpoint) === keyId(presetId, endpoint)
  })
  const issue = issueFor(issues, channel)
  const result = testResults[channel]
  const failure = testErrors[channel] || (result?.error && connectionError(result.error))
  const sandbox = draft.privacySandbox !== false && channel !== 'text'
  const sharedPresets = !custom && preset && AI_CHANNELS.every(kind => supportsChannel(preset, kind))
  const savedHosts = view?.connections?.filter(connection => connection.presetId === presetId && connection.origin &&
    !draft.keyDrafts.some(item => item.cleared && item.presetId === presetId && item.origin === connection.origin)) ?? []

  const choose = (value: string): void => {
    setReveal(false)
    if (value === 'local') changeMode(channel, 'local')
    else pickPreset(channel, value as PresetId)
  }

  const applyAll = (): void => {
    if (!preset) return
    for (const other of AI_CHANNELS) {
      if (other === channel) continue
      pickPreset(other, presetId)
      overrideBinding(other, { endpoint, model: presetId === 'doubao' ? model : preset.models[other] })
    }
  }

  const address = <div className="api-field">
    <div className="api-caption">
      <label htmlFor={id + '-url'}>{speech ? '识别接口地址' : 'API 地址'}</label>
      {custom ? <span>OpenAI 兼容 · HTTPS</span> : preset && <button type="button" className="api-link"
        title="恢复此服务商的默认地址和模型" onClick={() => {
          setReveal(false)
          overrideBinding(channel, { endpoint: preset.endpoint, model: preset.models[channel] })
        }}>恢复默认</button>}
    </div>
    <input type="url" id={id + '-url'} spellCheck={false} autoComplete="off" maxLength={300}
      aria-invalid={issue?.field === 'endpoint'} value={endpoint}
      placeholder="https://api.example.com/v1" onChange={event => {
        setReveal(false)
        overrideBinding(channel, { endpoint: event.target.value })
      }}/>
    {savedHosts.some(c => c.origin !== apiOrigin(endpoint)) && <div className="api-hosts">
      <span>已保存</span>
      {savedHosts.map(c => <button className="api-link" key={c.origin} type="button"
        onClick={() => {
          const profile = c.profiles?.[channel]
          setReveal(false)
          overrideBinding(channel, { endpoint: profile?.endpoint ?? Object.values(c.profiles ?? {})[0]?.endpoint ?? c.origin,
            model: profile?.model ?? (custom ? '' : preset?.models[channel]) })
        }}>{c.origin?.slice(8)}</button>)}
    </div>}
    {!custom && preset && apiOrigin(endpoint) && apiOrigin(endpoint) !== apiOrigin(preset.endpoint) &&
      <p className="api-warning">地址已改为其他域名，请核对后填写该地址的专用密钥。</p>}
  </div>

  return <fieldset className="api-form" disabled={saving} aria-label={info.label}>
    <div className="api-field">
      <div className="api-caption">
        <label htmlFor={id + '-provider'}>服务商</label>
        {!local && sharedPresets && sharing.length < 2 &&
          <button className="api-link" type="button" onClick={applyAll}
            title="使用同一服务商和密钥配置文字、图片和语音">三项都用{presetId === 'doubao' ? '豆包' : providerName(preset)}</button>}
      </div>
      <select value={local ? 'local' : presetId} id={id + '-provider'}
        onChange={event => choose(event.target.value)}>
        <option value="local">{info.local}（离线）</option>
        {presets.map(entry => <option key={entry.presetId} value={entry.presetId}>{providerName(entry)}</option>)}
      </select>
      {!local && sandbox && <p className="api-warning">沙盒开启，日常{channel === 'vision' ? '图片' : '录音'}仍在本机识别。仅发送测试样例。</p>}
    </div>

    {local ? <>
      <p className="api-local-description">{info.detail}</p>
      <div className="api-shortcuts">
        <h3>快速接入</h3>
        {info.quick.map(value => {
          const item = presets.find(entry => entry.presetId === value)
          if (!item) return null
          const saved = draft.keyDrafts.some(k => k.presetId === value && k.hasStoredKey && !k.cleared)
          return <button type="button" key={value} onClick={() => choose(value)}>
            <strong>{providerName(item)}</strong>
            <span>{saved ? '已有密钥' : value === 'custom' ? '填写地址' : item.models[channel]}</span>
            <Icon name="chevronRight" size={16}/>
          </button>
        })}
      </div>
    </> : <>
      {custom && address}
      <div className="api-field">
        <div className="api-caption">
          <label htmlFor={id + '-key'}>API Key</label>
          {stored && <button type="button" className="api-link" onClick={forget}>移除密钥</button>}
          {sharing.length > 0 && <span>与{sharing.map(other => channelInfo[other].label.slice(0, 2)).join('、')}共用</span>}
        </div>
        <div className="api-control">
          <input id={id + '-key'} type={reveal ? 'text' : 'password'} value={key?.secret ?? ''}
            autoComplete="off" spellCheck={false} maxLength={400} aria-invalid={issue?.field === 'apiKey'}
            disabled={!apiBaseUrl(endpoint)} onChange={event => setKey(presetId, event.target.value, endpoint)}
            placeholder={!apiBaseUrl(endpoint) ? '先填写有效的 API 地址' : stored ? `已保存 ${key.storedMask}，留空保留，输入新值替换`
              : speech ? '输入极速版 API Key 或 AppID:AccessToken' : '粘贴此服务商的 API Key'}/>
          <button className="api-reveal" type="button" disabled={!key?.secret} aria-label={reveal ? '隐藏新密钥' : '显示新密钥'}
            title="只能查看本次输入的密钥" onClick={() => setReveal(!reveal)}>
            <Icon name={reveal ? 'eyeOff' : 'eye'} size={19}/>
          </button>
        </div>
        {needsReentry && <p className="api-warning">旧密钥对应的地址不明确，请核对地址后重新输入。</p>}
        {view?.keyStorage === 'plain' && <p className="api-warning">系统加密不可用，密钥将在本机以可还原的形式保存。</p>}
      </div>
      <ModelField channel={channel} binding={binding} credential={key} invalid={issue?.field === 'model'}
        change={value => overrideBinding(channel, { model: value })}/>
      {!custom && address}
      <div className="api-test-row">
        <button type="button" className="btn btn-quiet" disabled={testing[channel]} onClick={() => void test(channel)}>
          <Icon name={testing[channel] ? 'refresh' : 'pulse'} size={19}/>{testing[channel] ? '测试中…' : '测试连接'}
        </button>
        {issue || failure ? <span className="api-error" role="alert">{issue ? issueText(issue) : failure}</span>
          : result?.resultStatus === 'success' ? <span role="status" className="api-success">
            <Icon name="checkCircle" size={18}/>连接成功 · {result.durationMs} ms
          </span> : <span role="status">{testing[channel] ? '正在核对模型返回的结果…' : '发送内置样例，可能消耗额度。'}</span>}
      </div>
    </>}
  </fieldset>
}
