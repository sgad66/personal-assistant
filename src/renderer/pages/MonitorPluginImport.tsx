import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ConnectorActionResult } from '@shared/connectors'
import { MAX_PLUGIN_BYTES, parseMonitorFile, type MonitorManifest, type MonitorPluginView } from '@shared/monitor-plugin'
import guide from '../../../docs/monitor-plugin.md?raw'
import example from '../../../examples/typescript.monitor.js?raw'
import Icon from '../components/Icon'

export async function readPluginFile(file: File) {
  if (!/\.monitor\.js$/i.test(file.name)) throw new Error('请选择扩展名为 .monitor.js 的插件文件')
  if (file.size > MAX_PLUGIN_BYTES) throw new Error('插件不能超过 64 KiB')
  const bytes = await file.arrayBuffer()
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new Error('请将文件保存为 UTF-8 编码') }
}

interface Props {
  plugins?: readonly MonitorPluginView[]
  disabled?: boolean
  sharedSource?: string
  onInstalled: (result: ConnectorActionResult) => void
}

export default function MonitorPluginImport({ plugins, disabled, sharedSource, onInstalled }: Props): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  const picker = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<{ source: string; manifest: MonitorManifest }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copy, setCopy] = useState<'copied' | 'manual'>()
  const [installed, setInstalled] = useState<readonly MonitorPluginView[]>([])
  const previous = (plugins ?? installed).find(plugin => plugin.id === draft?.manifest.id)

  async function choose(file?: File) {
    setDraft(undefined)
    setError('')
    setBusy(true)
    try {
      const source = file ? await readPluginFile(file) : sharedSource ?? example
      if (sharedSource) setInstalled((await window.pa.connectors.getView()).plugins)
      setDraft({ source, manifest: parseMonitorFile(source).manifest })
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
    <dialog ref={dialog} className="station-import station-box" aria-label="导入监控插件"
      onCancel={event => { event.stopPropagation(); if (busy) event.preventDefault() }}
      onClose={() => { setOpen(false); setDraft(undefined); setError(''); setCopy(undefined); setInstalled([]) }}>
      <div className="station-foot">
        <h2>导入监控插件</h2>
        <button className="icon-button" aria-label="关闭" disabled={busy} onClick={() => dialog.current?.close()}>
          <Icon name="close" size={17}/>
        </button>
      </div>
      <input ref={picker} type="file" hidden accept=".js" aria-label="插件文件" onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void choose(file)
      }}/>
      {!draft && sharedSource && busy && <p>正在核对已安装的插件…</p>}
      {!draft && !sharedSource && <>
        <p>把开发文档和你的监测需求发给 AI，再导入它生成的 .monitor.js 文件。</p>
        <div className="station-actions">
          <button className="btn btn-primary" disabled={busy} onClick={() => picker.current?.click()}>
            <Icon name="attach" size={16}/>选择插件文件
          </button>
          <button className="btn btn-ghost" onClick={() => void copyGuide()}>
            <Icon name="copy" size={16}/>{copy === 'copied' ? '已复制开发文档' : '复制开发文档'}
          </button>
        </div>
        {copy === 'manual' && <label>请手动复制下方文档<textarea readOnly value={guide} onFocus={event => event.target.select()}/></label>}
        <div className="station-foot station-example">
          <div><p>示例插件</p><h3>TypeScript 最新版本</h3></div>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void choose()}>
            预览示例<Icon name="arrowRight" size={15}/>
          </button>
        </div>
      </>}
      {draft && <>
        <div className="station-preview">
          <h3>{draft.manifest.name}<small>v{draft.manifest.version}</small></h3>
          <p>{draft.manifest.id}</p>
          {draft.manifest.description && <p>{draft.manifest.description}</p>}
          <strong>监测时访问</strong>
          <p>{draft.manifest.url}</p>
        </div>
        <p>仅导入可信文件。插件按监控站的频率读取上述网址的公开内容。导入时不会联网。</p>
        {previous && <p role="alert">将替换「{previous.name}」v{previous.version} 并清空旧结果，保留启用或暂停状态。</p>}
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
    <button type="button" className={sharedSource ? 'fw-apply' : 'btn btn-ghost'} disabled={disabled} aria-haspopup="dialog"
      onClick={() => {
        setOpen(true)
        if (sharedSource) void choose()
      }}>
      <Icon name="download" size={16}/>{sharedSource ? '导入监控站' : '导入插件'}
    </button>
    {open && (sharedSource ? createPortal(<div className="station">{modal}</div>, document.body) : modal)}
  </>
}
