import { useState } from 'react'
import type { CommunityConfig } from '@shared/forum'
import { useAgentStore } from '../../stores/agent-store'
import { useForumStore } from '../../stores/forum-store'
import { useNavigationStore } from '../../stores/navigation-store'
import { isApplied } from '../../services/communityConfig'
import Icon from '../Icon'

export function ConfigAttachment({ payload, detail = false }: { payload: CommunityConfig; detail?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const { active, imports, apply, applying, notify } = useForumStore()
  const applied = isApplied(payload, imports, active)
  const json = JSON.stringify(payload, null, 2)
  async function copy() {
    try { await navigator.clipboard.writeText(json); notify('已复制 JSON') }
    catch { setExpanded(true); notify('无法访问剪贴板，请选中配置手动复制', true) }
  }
  return <div className="fw-attachment">
    <div className="fw-row">
      <button className="fw-config-title" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className="fw-code-icon"><Icon name="code" size={18}/></span>
        <span><b>{payload.name}</b><small>JSON · {expanded ? '收起配置' : '查看配置'} <Icon name={expanded ? 'arrowUp' : 'arrowDown'} size={12}/></small></span>
      </button>
      <div className="fw-config-actions">
        <button className="fw-text" onClick={copy}><Icon name="copy" size={14}/>复制 JSON</button>
        <button className="fw-apply" data-applied={applied} disabled={applying || applied} onClick={() => apply(payload)}>
          <Icon name={applied ? 'check' : 'download'} size={15}/>{applied ? '已应用' : '一键导入应用'}
        </button>
      </div>
    </div>
    {expanded && <pre tabIndex={0}><code>{json}</code></pre>}
    {payload.type === 'modelTuning' && (expanded || detail || applied) && <small className="fw-explain">
      {payload.timeouts ? '超时偏好会直接生效，' : ''}采样参数仅保存为本地预设。
    </small>}
    {applied && payload.type === 'prompt' && <button className="fw-text fw-follow" onClick={() => {
      useAgentStore.getState().setSeedPrompt(payload.template)
      useNavigationStore.getState().navigate('agent')
    }}>在助手中使用<Icon name="arrowRight" size={15}/></button>}
    {applied && payload.type === 'orbSkin' && <button className="fw-text fw-follow"
      onClick={() => void window.pa.desktop.showOrb().catch(() => notify('无法打开悬浮球', true))}>
      查看悬浮球<Icon name="arrowRight" size={15}/></button>}
  </div>
}
