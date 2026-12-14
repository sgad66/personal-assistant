import { useEffect, useRef, useState, type ReactNode } from 'react'
import Icon from '../components/Icon'
import { initialName, saveIdentity, useIdentity } from './Avatar'
import { categories, kinds, levels, materials, ratingFor, completionDate, type Achievement, type Rating } from './achievements'
import { KindGlyph } from './KindGlyph'
import { defaults, type Appearance } from './appearance'

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="art-sheet" ref={ref} aria-label={title} onCancel={close}
    onClick={e => { if (e.target === ref.current) close() }}>
    <section>
      <header><h2>{title}</h2><button aria-label="关闭" onClick={close}><Icon name="close" /></button></header>
      {children}
    </section>
  </dialog>
}

export function EditIdentity({ close, capture }: { close: () => void; capture?: () => string | undefined }) {
  const identity = useIdentity()
  const [name, setName] = useState(identity.name)
  const [photo, setPhoto] = useState(identity.photo)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function upload(file: File) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
      setError('请选择 12 MB 以内的 PNG、JPG、WebP 或 GIF 图片。')
      return
    }
    setLoading(true)
    try {
      const bitmap = await createImageBitmap(file)
      try {
        const side = Math.min(bitmap.width, bitmap.height)
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 384
        canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
          0, 0, 384, 384)
        setPhoto(canvas.toDataURL('image/webp', 0.92))
        setError('')
      } finally { bitmap.close() }
    } catch { setError('无法读取这张图片，请换一张。') }
    finally { setLoading(false) }
  }

  return <Sheet title="个人资料" close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      try { saveIdentity({ name: name.trim() || initialName, photo }); close() }
      catch { setError('保存失败，请检查本机存储空间。') }
    }}>
      <div className="art-photo">
        {photo ? <img src={photo} alt="头像预览" className="profile-avatar"/> : <span className="profile-avatar" />}
        <input type="file" hidden ref={input} accept="image/png,image/jpeg,image/webp,image/gif" aria-label="选择头像文件"
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }} />
        <div>
          <button type="button" disabled={loading} onClick={() => input.current?.click()}>上传头像</button>
          {capture && <button type="button" disabled={loading} onClick={() => {
            const image = capture()
            if (image) { setError(''); setPhoto(image) }
            else setError('暂时无法截取，请上传本地图片。')
          }}>用当前作品</button>}
          <button type="button" disabled={loading} onClick={() => { setPhoto(undefined); setError('') }}>恢复默认</button>
        </div>
      </div>
      <label>昵称<input maxLength={24} value={name} placeholder="我" onChange={e => setName(e.target.value)} /></label>
      <small>头像居中裁剪，昵称和图片仅保存在本机。</small>
      {error && <p role="alert">{error}</p>}
      <button className="art-save" disabled={loading}>保存</button>
    </form>
  </Sheet>
}

export function RecordList({ rows, open }: { rows: Achievement[]; open: (row: Achievement) => void }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(80)
  const matches = rows.filter(row => [row.title, row.source, row.category, row.level, row.kind, completionDate(row)]
    .join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).reverse()
  return <>
    <input className="art-search" type="search" placeholder="搜索标题、分类或日期" aria-label="搜索完成记录"
      value={query} onChange={e => { setQuery(e.target.value); setLimit(80) }} />
    <p className="art-tally">{matches.length} 条完成记录</p>
    <ol className="art-entries">
      {matches.slice(0, limit).map(row => <li key={row.id}>
        <button onClick={() => open(row)}>
          <KindGlyph kind={row.kind} />
          <span><strong>{row.title}</strong><small>{row.kind} · {row.category} · {row.level}</small></span>
          <time>{completionDate(row, true)}</time>
        </button>
      </li>)}
    </ol>
    {matches.length > limit && <button className="art-save" onClick={() => setLimit(limit + 80)}>加载更多</button>}
  </>
}

export function Detail({ row, save, back }: {
  row: Achievement; save?: (rating: Rating) => void; back?: () => void
}) {
  const [draft, setDraft] = useState<Rating>({ kind: row.kind, level: row.level, category: row.category })
  return <div className="art-detail">
    {back && <button onClick={back}><Icon name="chevronLeft" size={14} />返回记录</button>}
    <h3>{row.title}</h3>
    <small>{completionDate(row, true)} · {row.source}{row.steps ? ' · ' + row.steps + ' 项任务' : ''}
      {row.minutes ? ' · ' + row.minutes + ' 分钟' : ''}</small>
    {row.source !== '目标' && <fieldset disabled={!save}><legend>规模</legend>
      {kinds.slice(0, 2).map(kind => <button key={kind} aria-pressed={draft.kind === kind}
        onClick={() => setDraft({ ...draft, kind })}>{kind}</button>)}
    </fieldset>}
    <fieldset disabled={!save}><legend>难度</legend>
      {levels.map(level => <button key={level} aria-pressed={draft.level === level}
        onClick={() => setDraft({ ...draft, level })}>{level}</button>)}
    </fieldset>
    <fieldset disabled={!save}><legend>分类与材质</legend>
      {categories.map((category, i) => <button key={category} aria-pressed={draft.category === category}
        onClick={() => setDraft({ ...draft, category })}>{category} · {materials[i]}</button>)}
    </fieldset>
    {save && <footer><button onClick={() => setDraft(ratingFor(row))}>自动估计</button>
      <button className="art-save" onClick={() => save(draft)}>保存调整</button></footer>}
  </div>
}

export function Materials({ value, update }: { value: Appearance; update: (next: Appearance) => void }) {
  return <div className="art-materials">
    {materials.map((label, i) => <label key={label}>
      {categories[i]} · {label}
      <input type="color" value={value.colors[i]} onChange={e => update({
        ...value, colors: value.colors.map((color, index) => i === index ? e.target.value : color)
      })} />
    </label>)}
    {(['light', 'folds'] as const).map(name => <label key={name}>
      {name === 'light' ? '光照' : '起伏'}
      <input type="range" min={50} max={150} value={value[name]}
        onChange={e => update({ ...value, [name]: Number(e.target.value) })} />
    </label>)}
    <label>石墨背景<input type="checkbox" checked={value.charcoal} onChange={e => update({ ...value, charcoal: e.target.checked })} /></label>
    <button className="art-save" onClick={() => update(defaults)}>恢复默认材质</button>
  </div>
}
