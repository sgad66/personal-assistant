import { useState } from 'react'
import { parseMonitorFile } from '@shared/monitor-plugin'
import MonitorPluginImport from '../../pages/MonitorPluginImport'
import { errorMessage, useForumStore } from '../../stores/forum-store'
import Icon from '../Icon'

export function PluginAttachment({ source, preview = false }: { source: string; preview?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const notify = useForumStore(s => s.notify)
  let manifest
  try { manifest = parseMonitorFile(source).manifest }
  catch (error) { return <p role="alert">插件附件不可用 · {errorMessage(error)}</p> }
  const { name, version, id, url, description } = manifest
  function save() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }))
    link.download = id + '.monitor.js'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return <div className="fw-attachment fw-plugin">
    <div className="fw-row">
      <button type="button" className="fw-config-title" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className="fw-code-icon"><Icon name="code" size={18}/></span>
        <span><b>{name} · v{version}</b>
          <small>{id} · {expanded ? '收起源码' : '查看源码'} <Icon name={expanded ? 'arrowUp' : 'arrowDown'} size={12}/></small>
        </span>
      </button>
      {!preview && <div className="fw-config-actions">
        <button type="button" className="fw-text" onClick={save} title="保存后请从监控站导入，勿双击运行">
          <Icon name="download" size={14}/>保存文件
        </button>
        <MonitorPluginImport sharedSource={source} onInstalled={result => notify(result.message)}/>
      </div>}
    </div>
    {description && <p>{description}</p>}
    <small>监测时访问 <bdi dir="ltr">{url}</bdi></small>
    {expanded && <pre tabIndex={0}><code>{source}</code></pre>}
  </div>
}
