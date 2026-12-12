import { useRef, useState } from 'react'
import { categories, parseConfig, type Category, type CommunityConfig } from '@shared/forum'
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
  const [category, setCategory] = useState<Category>('过滤规则')
  const [json, setJson] = useState('')
  const [photo, setPhoto] = useState<Blob>()
  const preview = usePhoto(photo)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const attachment = useRef<HTMLTextAreaElement>(null)
  const publish = useForumStore(s => s.publish)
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
  return <ForumDialog title="发布帖子" close={close}>
    <form className="fw-editor" onSubmit={e => {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      void perform(async () => {
        const title = String(fields.get('title')).trim()
        const body = String(fields.get('body')).trim()
        if (!title || !body) throw new Error('请填写标题和正文')
        const configPayload = json.trim() ? readJson(json) : undefined
        await publish({ title, body, category, configPayload }, photo)
        close()
      })
    }}>
      <div className="fw-scroll fw-fields">
        <div className="fw-editor-head">
          <label>标题<input name="title" required maxLength={100} placeholder="用一句话介绍你的分享"/></label>
          <label>分类<select value={category} onChange={e => setCategory(e.target.value as Category)}>
            {categories.map(name => <option key={name}>{name}</option>)}
          </select></label>
        </div>
        <label>正文<textarea required rows={5} maxLength={10000} name="body" placeholder="分享你的用法、经验或有趣的故事…"/></label>
        <div className="fw-row">
          <input type="file" ref={upload} hidden accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void perform(async () => setPhoto(await compressImage(file)))
          }}/>
          <button type="button" className="fw-secondary" disabled={busy} onClick={() => upload.current?.click()}>
            <Icon name="image" size={16}/>{photo ? '更换图片' : '添加图片'}
          </button>
          {photo ? <button type="button" className="fw-text" onClick={() => setPhoto(undefined)}>移除图片</button> :
            <small>JPG、PNG、WebP · 最大 15 MB</small>}
        </div>
        {preview && <img className="fw-preview" src={preview} alt="待发布图片"/>}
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
      </div>
      <footer className="fw-row">
        {error && <p role="alert">{error}</p>}
        <button type="button" className="fw-secondary" onClick={close}>取消</button>
        <button className="fw-primary" disabled={busy}>发布</button>
      </footer>
    </form>
  </ForumDialog>
}
