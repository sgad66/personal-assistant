import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AI_CHANNELS, type AiChannelKind } from '@shared/ai/preset-catalog'
import { keyId } from '@shared/ai/endpoint-guard'
import { useAiSettingsStore } from '../../stores/ai-settings-store'
import Icon from '../Icon'
import PageHelp from '../PageHelp'
import Toggle from '../settings/Toggle'
import ConnectionForm from './ConnectionForm'
import { channelInfo, selectionLabel } from './connection-info'

export default function AiSettingsDialog({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  const { draft, loading, saving, dirty, issues, saveError, loadError, hydrate, dismiss,
    setPrivacySandbox, removeKey, save } = useAiSettingsStore()
  const [active, setActive] = useState<AiChannelKind>('text')
  const [confirm, setConfirm] = useState<'discard' | 'forget'>()
  const dialog = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLDivElement>(null)
  const resume = useRef<HTMLElement | null>(null)
  const sandbox = draft?.privacySandbox !== false
  const binding = draft?.bindings[active]
  const affected = confirm === 'forget' && binding && draft ? AI_CHANNELS.filter(channel => {
    const b = draft.bindings[channel]
    return b.mode === 'ai' && b.enabled && keyId(b.presetId, b.endpoint) === keyId(binding.presetId, binding.endpoint)
  }).map(channel => channelInfo[channel].label).join('、') : ''

  useEffect(() => {
    const previous = document.activeElement
    dialog.current?.focus()
    void hydrate()
    return () => {
      dismiss()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [hydrate, dismiss])

  // Temporarily disabling a focused button (testing/saving) drops focus to the document.
  useLayoutEffect(() => {
    if (confirm) return
    if (resume.current?.isConnected) resume.current.focus({ preventScroll: true })
    resume.current = null
    if (document.activeElement === document.body) dialog.current?.focus({ preventScroll: true })
  })

  const ask = (action: 'discard' | 'forget'): void => {
    if (document.activeElement instanceof HTMLElement) resume.current = document.activeElement
    setConfirm(action)
  }

  const requestClose = (): void => {
    if (saving || confirm) return
    if (dirty) ask('discard')
    else onClose()
  }

  const select = (channel: AiChannelKind): void => {
    setActive(channel)
    if (editor.current) editor.current.scrollTop = 0
    if (editor.current?.parentElement) editor.current.parentElement.scrollTop = 0
  }

  const handleKeys = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      event.preventDefault()
      if (confirm) setConfirm(undefined)
      else requestClose()
    }
    if (event.key !== 'Tab') return
    const root = confirm ? dialog.current?.querySelector('.confirm-card') : dialog.current
    const controls = root?.querySelectorAll<HTMLElement>('button:enabled:not([tabindex="-1"]), input:enabled, select:enabled')
    if (!controls?.length) return
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && (event.target === first || event.target === dialog.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const apply = async (): Promise<void> => {
    if (await save()) { onClose(); return }
    const issue = useAiSettingsStore.getState().issues[0]
    if (issue?.channel) {
      select(issue.channel)
      requestAnimationFrame(() => editor.current?.querySelector<HTMLElement>('[aria-invalid="true"]:enabled')?.focus())
    }
  }

  return <div className="modal-layer api-layer" onClick={requestClose}>
    <div className="settings-modal api-dialog" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label="连接设置"
      onClick={event => event.stopPropagation()} onKeyDown={handleKeys}>
      <header className="settings-head">
        <h2>连接设置</h2>
        <PageHelp topic="connection"/>
        <button type="button" className="icon-button" onClick={requestClose} aria-label="关闭设置" disabled={saving}>
          <Icon name="close" size={20}/>
        </button>
      </header>
      {loading || (!draft && !loadError) ? <div className="settings-loading" role="status">正在读取连接…</div>
        : loadError || !draft ? <div className="api-load-error" role="alert">
          无法读取原有配置，请重试。
          <button type="button" className="btn btn-quiet" onClick={() => void hydrate()}>重新读取</button>
        </div> : <div className="api-body">
          <aside className="api-sidebar">
            <div className="api-tabs" role="tablist" aria-label="连接通道">
              {AI_CHANNELS.map((channel, index) => {
                const info = channelInfo[channel]
                const selected = active === channel
                const problem = issues.some(issue => issue.channel === channel)
                const item = draft.bindings[channel]
                const localOverride = sandbox && channel !== 'text' && item.mode === 'ai' && item.enabled
                return <button key={channel} id={'api-tab-' + channel} type="button"
                  role="tab" tabIndex={selected ? 0 : -1} aria-selected={selected} aria-controls="api-editor"
                  onClick={() => select(channel)} onKeyDown={event => {
                    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
                    event.preventDefault()
                    const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
                    const target = event.key === 'Home' ? 'text' : event.key === 'End' ? 'asr'
                      : AI_CHANNELS[(index + delta + AI_CHANNELS.length) % AI_CHANNELS.length]
                    select(target)
                    document.getElementById('api-tab-' + target)?.focus()
                  }}>
                  <Icon name={info.icon} size={23}/>
                  <span><strong>{info.label}</strong><small className={problem ? 'api-error' : ''}>
                    {problem ? '待修正' : selectionLabel(channel, item)}{localOverride && !problem && ' · 仅本机'}
                  </small></span>
                </button>
              })}
            </div>
            <section className="api-privacy">
              <div><Icon name="shield" size={21}/><strong>隐私沙盒</strong>
                <Toggle on={sandbox} disabled={saving} label="隐私沙盒" onClick={() => setPrivacySandbox(!sandbox)}/>
              </div>
              {sandbox ? <p>图片、录音和敏感消息留在本机</p>
                : <p className="api-warning" role="alert">关闭后，原始截图、录音和对话上下文可能发往云端。</p>}
            </section>
          </aside>
          <div className="api-editor" id="api-editor" role="tabpanel" aria-labelledby={'api-tab-' + active} ref={editor}>
            <ConnectionForm key={active} channel={active} draft={draft} forget={() => ask('forget')}/>
          </div>
        </div>}
      <footer className="settings-footer">
        {saveError && !issues.length ? <span className="api-error" role="alert">保存失败，请重试。</span>
          : <span>{dirty ? draft?.keyDrafts.some(key => key.cleared) ? '保存后移除密钥' : '有未保存的更改' : ''}</span>}
        <button type="button" className="btn btn-quiet" onClick={requestClose} disabled={saving}>取消</button>
        <button type="button" className="btn btn-primary" disabled={!draft || !dirty || saving || loading || !!loadError}
          onClick={() => void apply()}>{saving ? '保存中…' : '保存并使用'}</button>
      </footer>
      {confirm && <div className="confirm-layer" role="alertdialog" aria-modal="true" aria-labelledby="api-confirm">
        <div className="confirm-card">
          <h3 id="api-confirm">{confirm === 'forget' ? '移除此密钥？' : '有未保存的更改'}</h3>
          <p>{confirm === 'forget' ? `保存后将移除此地址的密钥，${affected}将切回本机处理。`
            : '放弃后本次修改不会生效，已保存的连接保持不变。'}</p>
          <div className="confirm-actions">
            <button type="button" autoFocus className="btn btn-quiet" onClick={() => setConfirm(undefined)}>继续编辑</button>
            <button type="button" className="btn btn-danger" onClick={() => {
              if (confirm === 'discard') { onClose(); return }
              if (binding) removeKey(binding.presetId, binding.endpoint)
              setConfirm(undefined)
            }}>{confirm === 'forget' ? '移除并切回本机' : '放弃更改'}</button>
          </div>
        </div>
      </div>}
    </div>
  </div>
}
