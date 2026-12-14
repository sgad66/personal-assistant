import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ConnectorActionResult } from '@shared/connectors'
import type { MonitorPluginView } from '@shared/monitor-plugin'
import { readPluginFile } from '../plugin-files'
import { parsePluginFile, pluginTypes, type PluginManifest } from '@shared/plugins'
import guide from '../../../docs/monitor-plugin.md?raw'
import example from '../../../examples/typescript.monitor.js?raw'
import Icon from '../components/Icon'
import PageHelp from '../components/PageHelp'

interface Props {
  plugins?: readonly MonitorPluginView[]
  disabled?: boolean
  sharedSource?: string
  allTypes?: boolean
  label?: string
  onInstalled: (result: ConnectorActionResult) => void
}

export default function MonitorPluginImport({ plugins, disabled, sharedSource, onInstalled, allTypes = false, label }: Props): React.ReactElement {
  const heading = allTypes ? '安装插件' : '导入监控插件'
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  const picker = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<{ source: string; manifest: PluginManifest }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copy, setCopy] = useState<'copied' | 'manual'>()
  const [installed, setInstalled] = useState<readonly Pick<PluginManifest, 'id' | 'name' | 'version'>[]>([])
  const previous = (plugins ?? installed).find(plugin => plugin.id === draft?.manifest.id)

  async function choose(file?: File) {
    setDraft(undefined)
    setExpanded(false)
    setError('')
    setBusy(true)
    try {
      const source = file ? await readPluginFile(file, allTypes) : sharedSource ?? example
      if (!plugins) {
        const view = await window.pa.connectors.getView()
        setInstalled([...view.plugins, ...(view.extensions ?? [])])
      }
      setDraft({ source, manifest: parsePluginFile(source).manifest })
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取插件')
    } finally {
      setBusy(false)
    }
  }

  async function install() {
    if (!draft) return
    setBusy(true)
    setError('')
    try {
      const result = await window.pa.connectors.installPlugin(draft.source, !!previous)
      if (!result.ok) return setError(result.message)
      onInstalled(result)
      dialog.current?.close()
    } catch {
      setError('导入失败，请确认已启动新版助手。')
    } finally {
      setBusy(false)
    }
  }

  async function copyGuide() {
    try {
      await navigator.clipboard.writeText(guide)
      setCopy('copied')
    } catch {
      setCopy('manual')
    }
  }

  const modal = (
    <dialog ref={dialog} className="station-import station-box" aria-label={heading}
      onCancel={event => { event.stopPropagation(); if (busy) event.preventDefault() }}
      onClose={() => { setOpen(false); setDraft(undefined); setError(''); setCopy(undefined); setInstalled([]) }}>
      <div className="station-foot">
        <h2>{heading}</h2>
        <PageHelp topic={allTypes ? 'plugins' : 'plugin'}/>
        <button className="icon-button" aria-label="关闭" disabled={busy} onClick={() => dialog.current?.close()}>
          <Icon name="close" size={17}/>
        </button>
      </div>
      <input ref={picker} type="file" hidden accept={allTypes ? '.js,.json' : '.js'} aria-label="插件文件" onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void choose(file)
      }}/>
      {!draft && sharedSource && busy && <p>正在核对已安装的插件…</p>}
      {!draft && !sharedSource && <>
        <p>{allTypes ? '选择 UTF-8 插件文件，最大 64 KiB。支持 .monitor.js、.plugin.js 和 .plugin.json。' : '把开发文档和你的监测需求发给 AI，再导入它生成的 .monitor.js 文件。'}</p>
        <div className="station-actions">
          <button className="btn btn-primary" disabled={busy} onClick={() => picker.current?.click()}>
            <Icon name="attach" size={16}/>选择插件文件
          </button>
          {!allTypes && <button className="btn btn-ghost" onClick={() => void copyGuide()}>
            <Icon name="copy" size={16}/>{copy === 'copied' ? '已复制开发文档' : '复制开发文档'}
          </button>}
        </div>
        {copy === 'manual' && <label>请手动复制下方文档<textarea readOnly value={guide} onFocus={event => event.target.select()}/></label>}
        {!allTypes && <div className="station-foot station-example">
          <div><p>示例插件</p><h3>TypeScript 最新版本</h3></div>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void choose()}>
            预览示例<Icon name="arrowRight" size={15}/>
          </button>
        </div>}
      </>}
      {draft && <>
        <div className="station-preview">
          <h3>{draft.manifest.name}<small>v{draft.manifest.version}</small></h3>
          <p>{draft.manifest.id}</p>
          {draft.manifest.description && <p>{draft.manifest.description}</p>}
          <strong>{pluginTypes[draft.manifest.type].label} · 所需权限</strong>
          <p>{pluginTypes[draft.manifest.type].access}</p>
          {draft.manifest.type === 'monitor' && <p>监测时访问 <bdi dir="ltr">{draft.manifest.url}</bdi></p>}
          {draft.manifest.type === 'theme' && <div className="plugin-swatches" aria-label="配色预览">
            {Object.values(draft.manifest.colors).map((color, index) => <span key={index} style={{ backgroundColor: color }} title={color}/>)}
          </div>}
          <details className="plugin-code" onToggle={e => setExpanded(e.currentTarget.open)}>
            <summary>查看源码</summary>{expanded && <pre tabIndex={0}>{draft.source}</pre>}
          </details>
        </div>
        <p>仅导入可信文件。导入时不会联网。{draft.manifest.type === 'monitor' && '插件按监控站的频率读取上述网址的公开内容。'}</p>
        {previous && <p role="alert">将替换「{previous.name}」v{previous.version}{draft.manifest.type === 'monitor' && '并清空旧结果'}，保留启用或暂停状态。</p>}
        <div className="station-actions">
          <button className="btn btn-primary" disabled={busy} onClick={() => void install()}>
            {busy ? '校验中…' : previous ? '确认替换' : '确认导入'}
          </button>
          {!sharedSource && <button className="btn btn-quiet" disabled={busy} onClick={() => picker.current?.click()}>更换文件</button>}
          <button className="btn btn-quiet" disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  )
  return <>
    <button type="button" className={label ? 'btn btn-ghost btn-sm' : sharedSource ? 'fw-apply' : allTypes ? 'btn btn-primary' : 'btn btn-ghost'} disabled={disabled} aria-haspopup="dialog"
      onClick={() => {
        setOpen(true)
        if (sharedSource) void choose()
      }}>
      <Icon name="download" size={16}/>{label || (sharedSource && !allTypes ? '导入监控站' : '导入插件')}
    </button>
    {open && (sharedSource || allTypes ? createPortal(<div className="station">{modal}</div>, document.body) : modal)}
  </>
}
