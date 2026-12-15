import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyDraft } from '@shared/ai/draft'
import type { AiChannelKind, ChannelBindingInput } from '@shared/ipc-contracts'
import { apiBaseUrl, isOpenSpeech } from '@shared/ai/endpoint-guard'
import { connectionError, modelLabel } from './connection-info'
import Icon from '../Icon'

interface Props {
  channel: AiChannelKind
  binding: ChannelBindingInput
  credential?: KeyDraft
  invalid: boolean
  change: (model: string) => void
}

export default function ModelField({ channel, binding, credential, invalid, change }: Props): React.ReactElement {
  const { endpoint, model, presetId } = binding
  const speech = channel === 'asr' && (presetId === 'openspeech' || isOpenSpeech(endpoint))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [models, setModels] = useState<readonly string[]>([])
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [cursor, setCursor] = useState(0)
  const request = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const matches = models.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()))

  useEffect(() => {
    setLoading(false)
    setError('')
    setModels([])
    setOpen(false)
    return () => { request.current++ }
  }, [channel, endpoint, presetId, credential])

  useLayoutEffect(() => {
    const panel = list.current?.parentElement
    const editor = panel?.closest('.api-editor')
    if (!open || !panel || !editor) return
    const bounds = editor.getBoundingClientRect()
    const fieldRect = panel.parentElement!.getBoundingClientRect()
    const spaceBelow = bounds.bottom - fieldRect.bottom
    const spaceAbove = fieldRect.top - bounds.top
    if (spaceBelow < panel.offsetHeight + 6 && spaceAbove > spaceBelow) panel.dataset.above = 'true'
    panel.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  useEffect(() => {
    list.current?.children[cursor]?.scrollIntoView?.({ block: 'nearest' })
  }, [cursor, open, filter])

  const load = async (): Promise<void> => {
    if (!apiBaseUrl(endpoint)) { setError('请先填写有效的 HTTPS 地址。'); return }
    const token = ++request.current
    setLoading(true)
    setError('')
    try {
      const result = await window.pa.app.listAiModels({ channel, binding, secret: credential?.secret })
      if (token !== request.current) return
      if (!result.ok) { setError(connectionError(result.error, true)); return }
      setModels(result.models)
      setFilter('')
      setCursor(0)
      setOpen(true)
    } catch {
      if (token === request.current) setError('获取失败，可手动填写模型 ID。')
    } finally {
      if (token === request.current) setLoading(false)
    }
  }

  const close = (): void => {
    setOpen(false)
    field.current?.focus()
  }

  const choose = (name: string): void => {
    change(name)
    close()
  }

  return <div className="api-field api-model" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <div className="api-caption">
      <label htmlFor={id}>{modelLabel(speech ? 'openspeech' : presetId)}</label>
      {!speech && <button type="button" className="api-link" disabled={loading}
        onClick={() => void load()}>{loading ? '正在获取…' : '获取模型'}</button>}
    </div>
    <div className="api-control">
      <input id={id} ref={field} value={model} onChange={event => change(event.target.value)}
        aria-invalid={invalid} maxLength={150} spellCheck={false} autoComplete="off"
        placeholder={presetId === 'doubao' ? '填写模型 ID 或 ep- 开头的接入点 ID' : '填写服务商提供的模型 ID'}/>
      {models.length > 0 && <button type="button" className="api-model-count" aria-expanded={open}
        aria-label={`从 ${models.length} 个模型中选择`} onClick={() => { setFilter(''); setCursor(0); setOpen(!open) }}>
        {models.length} 个模型 <Icon name="chevronRight" size={14}/>
      </button>}
    </div>
    {error && <p className="api-warning" role="status">{error}</p>}
    {open && <div className="api-options">
      <input autoFocus role="combobox" aria-label="搜索模型" aria-autocomplete="list" aria-expanded="true"
        aria-controls={id + '-list'} aria-activedescendant={matches.length ? id + '-' + cursor : undefined}
        placeholder="搜索模型 ID，确认模型支持当前通道" value={filter}
        onChange={event => { setFilter(event.target.value); setCursor(0) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') close()
          else if (event.key === 'ArrowDown') setCursor(Math.min(cursor + 1, Math.max(0, matches.length - 1)))
          else if (event.key === 'ArrowUp') setCursor(Math.max(cursor - 1, 0))
          else if (event.key === 'Enter' && matches[cursor]) choose(matches[cursor])
          else return
          event.preventDefault()
          event.stopPropagation()
        }}/>
      <div role="listbox" ref={list} id={id + '-list'} aria-label="服务商返回的模型">
        {matches.map((name, index) => <button type="button" role="option" key={name} id={id + '-' + index}
          aria-selected={name === model} tabIndex={-1} data-current={cursor === index}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(name)}>
          {name}{name === model && <Icon name="check" size={15}/>}
        </button>)}
        {!matches.length && <p>没有匹配项，也可手动填写。</p>}
      </div>
    </div>}
  </div>
}
