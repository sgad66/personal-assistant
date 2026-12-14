import { useEffect, useState } from 'react'
import { parsePluginFile, pluginKinds, pluginTypes, type PluginManifest, type PluginType, type PluginView } from '@shared/plugins'
import type { ConnectorActionResult } from '@shared/connectors'
import Icon, { type IconName } from '../components/Icon'
import PluginDialog from '../components/PluginDialog'
import MorePageTitle from '../components/MorePageTitle'
import { PluginTools } from '../components/PluginTools'
import { useNavigationStore } from '../stores/navigation-store'
import { syncPlugins, usePlugins } from '../stores/plugin-store'
import { forumService } from '../services/forumService'
import MonitorPluginImport from './MonitorPluginImport'
import { pluginSuffix, savePluginFile } from '../plugin-files'
import monitorGuide from '../../../docs/monitor-plugin.md?raw'
import './plugins.css'

const docs = import.meta.glob<string>('../../../docs/plugins/*.md', { eager: true, query: '?raw', import: 'default' })
const files = import.meta.glob<string>('../../../examples/*.{monitor.js,plugin.js,plugin.json}', { eager: true, query: '?raw', import: 'default' })
const icons: Record<PluginType, IconName> = {
  monitor: 'globe', import: 'download', check: 'checkCircle', widget: 'panel',
  workflow: 'orbit', ai: 'spark', review: 'week', theme: 'image'
}
type Listing = { manifest: PluginManifest; source?: string; by?: string; key: string }
const catalog = Object.entries(files).map(([key, source]) => ({ key, source, manifest: parsePluginFile(source).manifest }))
  .sort((a, b) => pluginKinds.indexOf(a.manifest.type) - pluginKinds.indexOf(b.manifest.type))
const tabs = ['发现插件', '已安装', '本机社群'] as const
type Tab = typeof tabs[number]

function Guide({ initial, close }: { initial: PluginType; close: () => void }) {
  const [type, setType] = useState(initial)
  const [feedback, setFeedback] = useState('')
  const guide = (name: string) => docs['../../../docs/plugins/' + name + '.md']
  const sample = catalog.find(p => p.manifest.type === type)!
  const text = type === 'monitor' ? monitorGuide : [
    '请根据我的需求开发一个「' + pluginTypes[type].label + '」插件。只输出一个完整文件，不要 Markdown 围栏。请换用独立 id 和名称。文件后缀为 ' + pluginSuffix(type) + '。',
    guide('README'), guide(type),
    '## 完整示例', sample.source
  ].join('\n\n')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setFeedback('已复制规范、接口和示例') }
    catch { setFeedback('请在下方选中文档后手动复制') }
  }
  return <PluginDialog title="AI 开发文档" close={close}>
    <p>选好插件类型，把文档和你的需求一起发给 AI。将生成的文件保存到本地，再从市场导入。</p>
    <div className="plugin-actions">
      <select aria-label="开发类型" value={type} onChange={e => { setType(e.target.value as PluginType); setFeedback('') }}>
        {pluginKinds.map(k => <option key={k} value={k}>{pluginTypes[k].label} · {pluginTypes[k].entry || 'JSON'}</option>)}
      </select>
      <button className="btn btn-primary" onClick={() => void copy()}><Icon name="copy" size={16}/>复制给 AI</button>
      {feedback && <small role="status">{feedback}</small>}
    </div>
    <textarea key={type} aria-label="开发协议和示例" className="plugin-docs" readOnly value={text}/>
  </PluginDialog>
}

function InstalledActions({ plugin, report }: { plugin: PluginView; report: (result: ConnectorActionResult) => void }) {
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState(false)
  const [info, setInfo] = useState<string>()
  const [error, setError] = useState('')
  const navigate = useNavigationStore(s => s.navigate)
  async function act(action: 'pause' | 'resume' | 'remove' | 'details') {
    setBusy(true)
    setError('')
    try {
      if (action === 'details') setInfo(await window.pa.connectors.exportPlugin(plugin.id))
      else {
        const result = await window.pa.connectors.managePlugin(plugin.id, action)
        if (result.ok) report(result)
        else setError(result.message)
      }
    } catch { setError('操作失败，请重试') }
    finally { setBusy(false) }
  }
  const { type, enabled, name } = plugin
  const where = pluginTypes[type].where
  return <>
    <div className="plugin-actions">
      {enabled && (type === 'monitor' || type === 'widget'
        ? <button className="btn btn-ghost btn-sm" onClick={() => navigate(type === 'monitor' ? 'station' : 'home')}>去{where}</button>
        : type !== 'theme' && <PluginTools type={type} id={plugin.id}/>)}
      <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void act(enabled ? 'pause' : 'resume')}>{enabled ? '暂停' : '启用'}</button>
      <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void act('details')}>详情</button>
      <button className="icon-button" disabled={busy} title="卸载" aria-label={'卸载' + name} onClick={() => setRemove(true)}><Icon name="trash" size={15}/></button>
    </div>
    {error && <small role="alert">{error}</small>}
    {remove && <PluginDialog title={'卸载「' + name + '」'} close={() => setRemove(false)}>
      <p>会删除插件和它保存的结果，已创建的日程会保留。</p>
      <div className="plugin-actions">
        <button className="btn btn-ghost" onClick={() => setRemove(false)}>取消</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => void act('remove')}>确认卸载</button>
      </div>
      {error && <small role="alert">{error}</small>}
    </PluginDialog>}
    {info && <PluginDialog title={name} close={() => setInfo(undefined)}>
      <p>{plugin.id} · v{plugin.version} · {where}</p>
      <strong>所需权限</strong>
      <p>{pluginTypes[type].access}</p>
      {plugin.type === 'monitor' && <p><bdi dir="ltr">{plugin.url}</bdi></p>}
      <textarea readOnly aria-label="已安装插件源码" className="plugin-docs" value={info}/>
      <div className="plugin-actions">
        <button className="btn btn-ghost" onClick={() => savePluginFile(info)}><Icon name="download" size={16}/>保存文件</button>
        <small>只保存源码。分享前请先检查私人信息。</small>
      </div>
    </PluginDialog>}
  </>
}

export default function PluginsPage() {
  const installed = usePlugins(s => s.all)
  const navigate = useNavigationStore(s => s.navigate)
  const [tab, setTab] = useState<Tab>('发现插件')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<PluginType>()
  const [guide, setGuide] = useState<PluginType>()
  const [notice, setNotice] = useState('')
  const [community, setCommunity] = useState<Listing[]>([])
  useEffect(() => {
    void forumService.getPosts().then(posts => {
      const listings: Listing[] = []
      for (const post of posts) {
        if (!post.pluginSource) continue
        try {
          listings.push({ key: post.id, manifest: parsePluginFile(post.pluginSource).manifest, source: post.pluginSource, by: post.author })
        } catch { continue }
      }
      setCommunity(listings)
    }).catch(() => setNotice('本机社群读取失败，仍可使用内置插件和导入文件。'))
  }, [])
  const mine = tab === '已安装'
  const listings: Listing[] = mine ? installed.map(manifest => ({ key: manifest.id, manifest })) : tab === '本机社群' ? community : catalog
  const filtered = listings.filter(({ manifest: p, by }) => (!kind || p.type === kind) &&
    [p.name, p.id, p.description, pluginTypes[p.type].label, by].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  function switchTab(value: Tab) {
    setTab(value)
    setKind(undefined)
    setQuery('')
    setNotice('')
  }
  function report(result: ConnectorActionResult) {
    syncPlugins(result.view)
    setNotice(result.message)
  }
  function added(result: ConnectorActionResult) {
    switchTab('已安装')
    report(result)
  }

  return <main className="page plugins-page">
    <header className="page-top">
      <div className="page-top-copy"><MorePageTitle title="插件市场" /></div>
      <div className="plugin-actions">
        <button className="btn btn-ghost" onClick={() => setGuide(kind ?? 'monitor')}><Icon name="code" size={17}/>AI 开发文档</button>
        <MonitorPluginImport allTypes onInstalled={added}/>
      </div>
    </header>
    <div className="plugin-nav">
      <nav aria-label="插件来源">{tabs.map(label => <button key={label} aria-pressed={tab === label} onClick={() => switchTab(label)}>
        {label}{label === '已安装' && <span>{installed.length}</span>}
      </button>)}</nav>
      <label className="plugin-search"><Icon name="search" size={16}/>
        <input type="search" aria-label="搜索插件" placeholder="搜索插件" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
    </div>
    <div className="plugin-filters" role="group" aria-label="插件类型">
      <button aria-pressed={!kind} onClick={() => setKind(undefined)}>全部</button>
      {pluginKinds.map(k => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{pluginTypes[k].label}</button>)}
    </div>
    {tab === '本机社群' && <div className="plugin-note">这里收录本机社群帖子附带的插件。发布前请检查源码中是否有私人信息。
      <button className="btn btn-quiet btn-sm" onClick={() => navigate('community')}>去社群分享<Icon name="arrowRight" size={14}/></button></div>}
    {notice && <div className="plugin-note" role="status">{notice}<button className="icon-button" aria-label="收起提示" onClick={() => setNotice('')}><Icon name="close" size={14}/></button></div>}
    <div className="plugin-grid">
      {filtered.map(({ manifest: p, source, key, by }) => {
        const live = installed.find(other => other.id === p.id)
        const meta = pluginTypes[p.type]
        const same = live && live.version === p.version && live.type === p.type
        return <article key={tab + key} className="plugin-card" data-kind={p.type} aria-label={p.name}>
          <div className="plugin-heading">
            <span className="plugin-symbol"><Icon name={icons[p.type]} size={22}/></span>
            <div><h2>{p.name}</h2><small>{meta.label} · v{p.version}{by ? ' · ' + by : p.type !== 'monitor' && p.author ? ' · ' + p.author : ''}</small></div>
          </div>
          <p>{p.description || meta.access}</p>
          {mine && live?.lastError && <small role="alert">{live.lastError}</small>}
          <footer>
            {mine && live ? <>
              <small className="plugin-state" data-enabled={live.enabled}>{live.enabled ? '已启用' : '已暂停'}</small>
              <InstalledActions plugin={live} report={report}/>
            </> : <>
              <small>{meta.where}</small>
              {same && !by ? <button className="btn btn-quiet btn-sm" onClick={() => switchTab('已安装')}>已安装<Icon name="chevronRight" size={14}/></button>
                : <MonitorPluginImport allTypes sharedSource={source} label={live ? '查看替换' : '安装'} onInstalled={added}/>}
            </>}
          </footer>
        </article>
      })}
    </div>
    {!filtered.length && <div className="plugin-empty"><Icon name="panel" size={28}/>
      <h2>{listings.length ? '没有符合条件的插件' : mine ? '还没有安装插件' : '本机社群还没有分享插件'}</h2>
      <button className="btn btn-ghost" onClick={() => switchTab(listings.length ? tab : '发现插件')}>{listings.length ? '清除筛选' : '去发现插件'}</button>
    </div>}
    {guide && <Guide initial={guide} close={() => setGuide(undefined)}/>}
  </main>
}
