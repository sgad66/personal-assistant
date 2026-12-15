import { useEffect, useState } from 'react'
import { addDays, getWeekStart, startOfDay } from '@shared/time-kit'
import type { DayColumn } from '@shared/domain/types'
import {
  pluginTypes, type PluginInput, type PluginResult, type ScheduleDraft, type ScriptType
} from '@shared/plugins'
import { usePlugins } from '../stores/plugin-store'
import { useAgentStore } from '../stores/agent-store'
import { useNavigationStore } from '../stores/navigation-store'
import { useScheduleStore } from '../stores/schedule-store'
import PluginDialog from './PluginDialog'
import Icon from './Icon'

function summarize({ date, items }: DayColumn) {
  const end = addDays(date, 1)
  const duration = items.reduce((ms, item) => ms + Math.max(0, Math.min(end, item.endAt) - Math.max(date, item.startAt)), 0)
  return { date, count: items.length, minutes: Math.round(duration / 60000), conflicts: items.filter(item => item.hasConflict).length }
}

const message = (error: unknown) => error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '插件运行失败'

function Draft({ draft, dismiss }: { draft: ScheduleDraft; dismiss?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(false)
  const [error, setError] = useState('')
  async function confirm(create: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (create) {
        await window.pa.schedule.create(draft)
        setAdded(true)
      }
      await dismiss?.()
    } catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }
  const date = (time: number) => new Date(time).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
  return <div className="plugin-draft">
    <b>{draft.title}</b>
    <p>{date(draft.startAt)} — {date(draft.endAt)}{draft.location && ' · ' + draft.location}</p>
    {draft.note && <p>{draft.note}</p>}
    <div className="plugin-actions">
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy || added} onClick={() => void confirm(true)}>
        {added ? '已加入日程' : '确认加入日程'}
      </button>
      {dismiss && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void confirm(false)}>忽略</button>}
    </div>
    {error && <small role="alert">{error}</small>}
  </div>
}

function Result({ result, close }: { result: PluginResult; close: () => void }) {
  if (result.type === 'import' || result.type === 'workflow') {
    return result.value.length ? <>{result.value.map((draft, i) => <Draft key={i} draft={draft}/>)}</> : <p>没有生成日程草稿。</p>
  }
  if (result.type === 'check') return result.value.length
    ? <ol className="plugin-questions">{result.value.map((text, i) => <li key={i}>{text}</li>)}</ol>
    : <p>本次没有命中检查规则，提交前仍请核对原文。</p>
  if (result.type === 'widget') return null
  return <>
    <p className="plugin-text">{result.value}</p>
    {result.type === 'ai' && <button type="button" className="btn btn-primary" onClick={() => {
      useAgentStore.getState().setSeedPrompt(result.value)
      close()
      if (useNavigationStore.getState().page !== 'agent') useNavigationStore.getState().navigate('agent')
    }}>填入对话框</button>}
  </>
}

type Tool = Exclude<ScriptType, 'widget'>
interface ToolProps {
  type: Tool
  id?: string
  weekStart?: number
  requirements?: string
  draft?: string
}

function Runner({ type, id, weekStart = getWeekStart(Date.now()), requirements = '', draft = '', close }: ToolProps & { id: string; close: () => void }) {
  const plugin = usePlugins(s => s.all.find(p => p.id === id && p.enabled))
  const [text, setText] = useState(requirements)
  const [body, setBody] = useState(draft)
  const [file, setFile] = useState<File>()
  const [result, setResult] = useState<PluginResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!plugin || plugin.type !== type) return null

  async function input(): Promise<PluginInput> {
    switch (type) {
      case 'import': {
        if (!file || !file.size || file.size > 262144) throw new Error('请选择一个 256 KiB 以内的非空 UTF-8 文本文件')
        let content: string
        try { content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) }
        catch { throw new Error('请将文件保存为 UTF-8 编码') }
        return { type, data: { text: content, fileName: file.name } }
      }
      case 'review': {
        const week = await window.pa.schedule.week({ weekStart })
        return { type, data: { days: week.days.map(summarize) } }
      }
      case 'check': return { type, data: { requirements: text, draft: body } }
      case 'workflow': return { type, data: { items: [{ source: '试运行', title: text }] } }
      case 'ai': return { type, data: { text } }
    }
  }
  async function run() {
    setError('')
    setBusy(true)
    setResult(undefined)
    try { setResult(await window.pa.connectors.runPlugin(id, await input())) }
    catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }
  const label = type === 'check' ? '任务要求' : type === 'workflow' ? '试运行动态标题' : '输入文字'
  const suggestions = plugin.suggestions ?? []
  return <>
    <p>{pluginTypes[type].access}</p>
    {type === 'workflow' && <>
      <strong>待确认日程 · {suggestions.length}</strong>
      {suggestions.map(s => <Draft key={s.id} draft={s.draft} dismiss={() => window.pa.connectors.dismissSuggestion(id, s.id)}/>)}
      {plugin.lastError && <small role="alert">{plugin.lastError}</small>}
    </>}
    {type === 'import' ? <>
      <p>{plugin.description}</p>
      <input aria-label="选择数据文件" type="file" disabled={busy} accept=".csv,.json,.txt,.tsv,.md,.ics" onChange={e => { setResult(undefined); setFile(e.target.files?.[0]) }}/>
    </> : type === 'review' ? <p>分析 {new Date(weekStart).toLocaleDateString('zh-CN')} 起的七天日程</p> : <>
      <label>{label}<textarea rows={type === 'workflow' ? 2 : 4} value={text} disabled={busy}
        maxLength={type === 'check' ? 100000 : type === 'workflow' ? 240 : 20000}
        onChange={e => { setText(e.target.value); setResult(undefined) }}/></label>
      {type === 'check' && <label>提交稿正文（可选）<textarea rows={4} value={body} maxLength={100000} disabled={busy}
        onChange={e => { setBody(e.target.value); setResult(undefined) }}/></label>}
    </>}
    <button type="button" className="btn btn-primary" disabled={busy || (type === 'import' ? !file : type !== 'review' && !text.trim())}
      onClick={() => void run()}>{busy ? '运行中…' : type === 'workflow' ? '试运行' : '运行插件'}</button>
    {error && <p role="alert">{error}</p>}
    {result && <Result result={result} close={close}/>}
  </>
}

export function PluginTools(props: ToolProps) {
  const all = usePlugins(s => s.all)
  const [selection, select] = useState('')
  const entries = all.filter(p => p.enabled && p.type === props.type && (!props.id || p.id === props.id))
  if (!entries.length) return null
  const selected = entries.find(p => p.id === selection)
  const labels = { ai: 'AI 工具', review: '复盘分析', import: '插件导入', check: '插件检查', workflow: '自动化' }
  const count = entries.reduce((sum, p) => sum + (p.type === 'workflow' ? p.suggestions?.length ?? 0 : 0), 0)
  const close = () => select('')
  return <>
    <button type="button" className="btn btn-ghost btn-sm plugin-launch" data-plugin={props.type} onClick={() => select(entries[0].id)} aria-haspopup="dialog"
      title={props.type === 'ai' && !props.id ? labels.ai : undefined}>
      <Icon name="panel" size={14}/><span>{props.id ? '使用' : labels[props.type]}{count > 0 && ' · ' + count}</span>
    </button>
    {selected && <PluginDialog title={selected.name} close={close}>
      {entries.length > 1 && <select aria-label="选择插件" value={selection} onChange={e => select(e.target.value)}>
        {entries.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>}
      <Runner key={selection} {...props} id={selection} close={close}/>
    </PluginDialog>}
  </>
}

function HomeWidget({ id, name, version }: { id: string; name: string; version: string }) {
  const revision = useScheduleStore(s => s.revision)
  const [today, setToday] = useState(() => startOfDay(Date.now()))
  const [value, setValue] = useState<{ title: string; value: string; detail?: string }>()
  useEffect(() => {
    const timer = setTimeout(() => setToday(startOfDay(Date.now())), Math.max(1, addDays(today, 1) - Date.now()))
    return () => clearTimeout(timer)
  }, [today])
  useEffect(() => {
    let active = true
    async function load() {
      const week = await window.pa.schedule.week({ weekStart: getWeekStart(today) })
      const day = week.days.find(d => d.date === today)
      if (!day || !active) return
      const result = await window.pa.connectors.runPlugin(id, { type: 'widget', data: { today: summarize(day) } })
      if (active && result.type === 'widget') setValue(result.value)
    }
    void load().catch(err => { if (active) setValue({ title: name, value: '加载失败', detail: message(err) }) })
    return () => { active = false }
  }, [id, name, version, revision, today])
  return <div><Icon name="panel" size={15}/>{value?.title ?? name}<strong>{value?.value}</strong><span>{value?.detail}</span></div>
}

export function HomeWidgets() {
  const plugins = usePlugins(s => s.all).filter(p => p.enabled && p.type === 'widget')
  if (!plugins.length) return null
  return <aside className="plugin-widgets" aria-label="首页组件">{plugins.map(p => <HomeWidget key={p.id} {...p}/>)}</aside>
}
