import { useEffect, useRef, useState } from 'react'
import { categories, parseConfig, type Category, type CommunityConfig } from '@shared/forum'
import { parsePluginFile, type PluginManifest } from '@shared/plugins'
import { readPluginFile } from '../../plugin-files'
import { PluginAttachment } from './PluginAttachment'
import { PostBodyEditor } from './PostBodyEditor'
import { cleanThoughtHtml } from '../home/thoughts'
import { exportCommunityConfig } from '../../services/communityConfig'
import { errorMessage, useForumStore } from '../../stores/forum-store'
import Icon from '../Icon'
import { ForumDialog } from './ForumDialog'
import { compressImage, usePhoto } from './image'

function readJson(raw: string): CommunityConfig {
  let parsed: unknown
  try { parsed = JSON.parse(raw) }
  catch { throw new Error('JSON 格式有误，请检查引号、逗号和括号') }
  return parseConfig(parsed)
}

export function PostEditor({ close }: { close: () => void }) {
  const [category, setCategory] = useState<Category>(() => {
    const filter = useForumStore.getState().query.filter
    return filter === '监控插件' || filter === '应用插件' ? filter : '过滤规则'
  })
  const sharingPlugin = category === '监控插件' || category === '应用插件'
  const monitor = category === '监控插件'
  const previousCategory = useRef<Category>('过滤规则')
  const bodyEditor = useRef<HTMLDivElement>(null)
  const [pluginSource, setPluginSource] = useState('')
  const [installed, setInstalled] = useState<readonly Pick<PluginManifest, 'id' | 'name' | 'version'>[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const [json, setJson] = useState('')
  const [photo, setPhoto] = useState<Blob>()
  const preview = usePhoto(photo)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const attachment = useRef<HTMLTextAreaElement>(null)
  const publish = useForumStore(s => s.publish)
  function changeCategory(next: Category) {
    if (!sharingPlugin) previousCategory.current = category
    if (next !== category) setPluginSource('')
    setCategory(next)
    setError('')
  }
  useEffect(() => {
    if (!sharingPlugin) return
    let active = true
    setInstalled([])
    window.pa.connectors.getView().then(view => { if (active) setInstalled(monitor ? view.plugins : view.extensions ?? []) })
      .catch(() => { if (active) setError('无法读取已安装插件，仍可选择本地文件') })
    return () => { active = false }
  }, [sharingPlugin, monitor])
  function choosePlugin(input: File | string) {
    void perform(async () => {
      setPluginSource('')
      const source = typeof input === 'string' ? await window.pa.connectors.exportPlugin(input) : await readPluginFile(input, !monitor)
      if ((parsePluginFile(source).manifest.type === 'monitor') !== monitor) throw new Error('请先切换到对应的插件分类')
      await window.pa.connectors.validatePlugin(source)
      setPluginSource(source)
    })
  }
  async function perform(task: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try { await task() }
    catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  function format() {
    try { setJson(JSON.stringify(readJson(json), null, 2)); setError('') }
    catch (err) { setError(errorMessage(err)); attachment.current?.focus() }
  }
  return <ForumDialog title="发布帖子" close={close} help="post">
    <form className="fw-editor" onSubmit={e => {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      void perform(async () => {
        const title = String(fields.get('title')).trim()
        const body = bodyEditor.current!.innerText.trim()
        if (!title || !body) throw new Error('请填写标题和正文')
        if (body.length > 10000) throw new Error('正文不能超过 10000 个字符')
        const bodyHtml = cleanThoughtHtml(bodyEditor.current!.innerHTML)
        if (sharingPlugin && !pluginSource) throw new Error('请先选择要分享的' + category)
        const payload = sharingPlugin ? { pluginSource } : { configPayload: json.trim() ? readJson(json) : undefined }
        await publish({ title, body, bodyHtml, category, ...payload }, photo)
        close()
      })
    }}>
      <div className="fw-scroll fw-fields">
        <div className="fw-editor-head">
          <label>标题<input name="title" required maxLength={100} placeholder="用一句话介绍你的分享"/></label>
          <label>分类<select value={category} disabled={busy} onChange={e => changeCategory(e.target.value as Category)}>
            {categories.map(name => <option key={name}>{name}</option>)}
          </select></label>
        </div>
        <PostBodyEditor editor={bodyEditor}/>
        <div className="fw-row">
          <input type="file" ref={upload} hidden accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void perform(async () => setPhoto(await compressImage(file)))
          }}/>
          <button type="button" className="fw-secondary" disabled={busy} onClick={() => upload.current?.click()}>
            <Icon name="image" size={16}/>{photo ? '更换图片' : '添加图片'}
          </button>
          <button type="button" className="fw-secondary" disabled={busy} aria-expanded={sharingPlugin}
            onClick={() => {
              if (sharingPlugin) setPluginSource('')
              changeCategory(sharingPlugin ? previousCategory.current : '监控插件')
            }}>
            <Icon name={sharingPlugin ? 'close' : 'code'} size={16}/>
            {sharingPlugin ? (pluginSource ? '移除' + category : '取消添加插件') : '添加监控插件'}
          </button>
          {!sharingPlugin && <button type="button" className="fw-secondary" disabled={busy} onClick={() => changeCategory('应用插件')}>
            <Icon name="panel" size={16}/>添加应用插件
          </button>}
          {photo ? <button type="button" className="fw-text" onClick={() => setPhoto(undefined)}>移除图片</button> :
            <small>图片支持 JPG、PNG、WebP，最大 15 MB</small>}
        </div>
        {preview && <img className="fw-preview" src={preview} alt="待发布图片"/>}
        {sharingPlugin ? <>
          <div className="fw-row fw-plugin-picker">
            <input ref={picker} type="file" hidden accept={monitor ? '.js' : '.js,.json'} aria-label="插件文件" onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) choosePlugin(file)
            }}/>
            <button type="button" className="fw-secondary" disabled={busy} onClick={() => picker.current?.click()}>
              <Icon name="attach" size={16}/>{pluginSource ? '更换插件文件' : '选择插件文件'}
            </button>
            {!!installed.length && <select aria-label={monitor ? '从监控站选择' : '从插件市场选择'} value="" disabled={busy}
              onChange={e => { if (e.target.value) choosePlugin(e.target.value) }}>
              <option value="" disabled>{monitor ? '从监控站选择' : '从插件市场选择'}</option>
              {installed.map(p => <option key={p.id} value={p.id}>{p.name} · v{p.version}</option>)}
            </select>}
          </div>
          {pluginSource ? <PluginAttachment source={pluginSource} preview/> : <small>UTF-8 · {monitor ? '.monitor.js' : '.plugin.js / .plugin.json'} · 最大 64 KiB</small>}
          <small>仅在本机发布。源码和网址会随帖保存，请先检查是否含有密钥或私人信息。跨设备分享可在发布后保存文件。</small>
        </> : <>
          <div className="fw-row fw-json-tools">
            <label htmlFor="fw-json">JSON 附件（选填）</label>
            <button type="button" className="fw-text" disabled={busy} onClick={() => perform(async () => {
              const current = await exportCommunityConfig(category)
              setJson(JSON.stringify(current, null, 2))
              attachment.current?.focus()
            })}><Icon name="download" size={14}/>填入当前助手配置</button>
            <button type="button" className="fw-text" disabled={!json.trim() || busy} onClick={format}>格式化</button>
          </div>
          <textarea id="fw-json" ref={attachment} spellCheck={false} value={json} maxLength={24000} rows={6}
            onChange={e => { setJson(e.target.value); setError('') }} placeholder="粘贴 JSON，或根据所选分类填入配置"/>
          <small>仅在本机发布。没有对应设置时使用示例值，请检查内容后再发布。</small>
        </>}
      </div>
      <footer className="fw-row">
        {error && <p role="alert">{error}</p>}
        <button type="button" className="fw-secondary" onClick={close}>取消</button>
        <button className="fw-primary" disabled={busy}>发布</button>
      </footer>
    </form>
  </ForumDialog>
}
