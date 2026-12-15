import { useMemo, useRef, useState } from 'react'
import { formatLocalDate } from '@shared/time-kit'
import Icon from '../components/Icon'
import { Avatar, useIdentity } from '../profile/Avatar'
import { achievementsFor, readRatings, RATINGS_KEY, kinds, type Achievement, type Kind, type Rating, type Ratings } from '../profile/achievements'
import { previewCollection, useCollection } from '../profile/collection'
import { appearanceKey, modes, readAppearance, type Appearance, type Mode, type View } from '../profile/appearance'
import ModeIcon from '../profile/ModeIcon'
import { KindGlyph, KindGlyphDefs } from '../profile/KindGlyph'
import Exhibit from '../profile/Exhibit'
import { usePreferencesStore } from '../stores/preferences-store'
import StarAtlas from '../profile/atlas/StarAtlas'
import { kindIcon, StarIcon } from '../profile/atlas/StarIcon'
import PixelWorld from '../profile/world/PixelWorld'
import { EditIdentity, RecordList, Sheet, Detail, Materials } from '../profile/ProfileDialog'
import '../styles/profile.css'
import '../styles/profile-world.css'

type Panel = 'edit' | 'records' | 'materials' | 'detail'
const viewKey = 'pa-art-view-v1'
const noPendingGoals: never[] = []
function initialView(): View {
  try { return localStorage.getItem(viewKey) === 'strata' ? 'strata' : 'morph' }
  catch { return 'morph' }
}

interface Gallery {
  view: View
  mode: Mode
  showThemed: boolean
  period: string
  kind?: Kind
  ratings: Ratings
  appearance: Appearance
}

export default function ProfilePage() {
  const style = usePreferencesStore(s => s.uiStyle)
  const { data, failed, retry } = useCollection()
  const name = useIdentity(state => state.name)
  const [personal, setPersonal] = useState<Gallery>(() => {
    const view = initialView()
    return { view, mode: modes[view][0], showThemed: true, period: '', ratings: readRatings(), appearance: readAppearance() }
  })
  const [preview, setPreview] = useState<Gallery>()
  const demo = !!preview
  const { view, mode, showThemed, period, kind, ratings, appearance } = preview ?? personal
  const atlas = style === 'nebula' && showThemed
  const world = style === 'pixel16' && showThemed
  const sculpture = !atlas && !world
  const [panel, setPanel] = useState<Panel>()
  const [selected, setSelected] = useState<Achievement>()
  const [fromList, setFromList] = useState(false)
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  // Incoming personal completions must not restart the demo or change its timeline.
  const sample = useMemo(() => demo ? previewCollection() : undefined, [demo])
  const collection = sample ?? data
  const all = useMemo(() => achievementsFor(collection?.rows ?? [], ratings, period), [collection, ratings, period])
  const rows = useMemo(() => kind ? all.filter(r => r.kind === kind) : all, [kind, all])
  const months = useMemo(() => Array.from(new Set(collection?.rows.flatMap(row =>
    row.at === undefined ? [] : [formatLocalDate(row.at).slice(0, 7)]))).reverse(), [collection])
  const years = [...new Set(months.map(m => m.slice(0, 4)))]
  const goalCount = collection?.rows.filter(row => row.source === '目标').length ?? 0
  const goals = goalCount + (collection?.openGoals.length ?? 0)

  function update(patch: Partial<Gallery>) {
    if (preview) setPreview({ ...preview, ...patch })
    else setPersonal({ ...personal, ...patch })
  }
  function startDemo() {
    setPreview({ ...personal, mode: modes[view][0], period: '', kind: undefined, ratings: {} })
  }
  function switchView(next: View) {
    update({ showThemed: false, view: next, mode: next === view ? mode : modes[next][0] })
    if (demo || next === view) return
    try { localStorage.setItem(viewKey, next) } catch { /* Session only. */ }
  }
  function close() { setPanel(undefined); setSelected(undefined); setError('') }
  function detail(row: Achievement, list = false) {
    setFromList(list)
    setSelected(row)
    setPanel('detail')
  }
  function saveRating(rating: Rating) {
    if (!selected) return
    const next = { ...ratings, [selected.id]: rating }
    try {
      if (!demo) localStorage.setItem(RATINGS_KEY, JSON.stringify(next))
      update({ ratings: next, kind: rating.kind === kind ? kind : undefined })
      close()
    } catch { setError('无法保存调整，请检查本机存储空间。') }
  }
  function updateAppearance(next: Appearance) {
    update({ appearance: next })
    if (demo) return
    try { localStorage.setItem(appearanceKey, JSON.stringify(next)); setError('') }
    catch { setError('当前材质仅在本次浏览生效。') }
  }
  function snapshot() {
    const source = canvas.current
    if (!source) return
    const frame = document.createElement('canvas')
    frame.width = frame.height = 384
    const ctx = frame.getContext('2d')!
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, 384, 384)
    if (world) ctx.imageSmoothingEnabled = false
    const scale = world || atlas ? 384 / Math.min(source.width, source.height) : 360 / Math.max(source.width * .76, source.height)
    const w = scale * source.width, h = scale * source.height
    ctx.drawImage(source, (384 - w) / 2, (384 - h) / 2, w, h)
    return frame.toDataURL('image/webp', .92)
  }
  const morph = view === 'morph'
  const artwork = atlas ? '成就星图' : world ? '像素世界' : morph ? '人生造物' : '时间地质'
  const filtered = !!(period || kind)
  const onEmpty = filtered ? () => update({ kind: undefined, period: '' }) : startDemo
  const pending = period || (kind && kind !== '目标') ? noPendingGoals : collection?.openGoals ?? noPendingGoals
  return <main className="art-page" data-view={atlas ? 'atlas' : world ? 'world' : view}
    data-mode={sculpture ? mode : undefined} data-charcoal={sculpture && appearance.charcoal}>
    {!atlas && <KindGlyphDefs view={world ? 'world' : view} colors={appearance.colors} />}
    <header className="art-top">
      {demo ? <div className="art-sample-note" role="status">
        演示<span>中 · 调整不保存</span>
      </div> : <button className="art-me" aria-label="编辑头像和昵称" onClick={() => setPanel('edit')} title={name}>
        <Avatar /><span>{name}</span><Icon name="pencil" size={16} />
      </button>}
      <div className="art-tabs">
        {style === 'pixel16' && <button aria-pressed={world} onClick={() => update({ showThemed: true })}>像素世界</button>}
        <button aria-pressed={sculpture && morph} onClick={() => switchView('morph')}>人生造物</button>
        {style === 'nebula' && <button className="atlas-title" aria-label="成就星图" aria-pressed={atlas}
          onClick={() => update({ showThemed: true })}>成就星图</button>}
        <button aria-pressed={sculpture && !morph} onClick={() => switchView('strata')}>时间地质</button>
      </div>
      <div className="art-tools">
        <label title="按完成时间筛选">
          <Icon name="calendar" size={18} />
          <span>{period || '全部时间'}</span><ModeIcon name="展开" />
          <select aria-label="完成时间范围" value={period} onChange={e => update({ period: e.target.value, kind: undefined })}>
            <option value="">全部时间</option>
            {years.map(y => <optgroup key={y} label={y + ' 年'}>
              <option value={y}>{y} 全年</option>
              {months.filter(m => m.startsWith(y)).map(m => <option key={m}>{m}</option>)}
            </optgroup>)}
          </select>
        </label>
        <button onClick={() => setPanel('records')} aria-label="完成记录"><ModeIcon name="记录" /><span>完成记录</span></button>
      </div>
    </header>
    {sculpture && <div className="art-heading">
      <h1>{morph ? 'MORPH' : 'STRATA'} <span>/ 0{morph ? 1 : 2}</span></h1>
      <p>{morph ? '自演化数字人格' : '时间地质学'}</p>
    </div>}
    {demo ? <button className="art-demo" onClick={() => setPreview(undefined)} title="退出演示，回到我的成就">
      <Icon name="close" size={15} />示例演示 · 退出
    </button> : (failed || filtered || !!rows.length || (atlas && !!pending.length)) &&
      <button className="art-demo" onClick={startDemo} title="用示例记录演示，调整不会保存">
        <Icon name="play" size={15} />演示{artwork}
      </button>}
    <aside className="art-stats" aria-label="完成统计">
      <button className="art-total" onClick={() => update({ kind: undefined })} title="显示全部类别">
        <strong>{all.length}</strong><span>{period ? '期间完成' : '累计完成'}</span>
      </button>
      {kinds.map(k => <button key={k} className="art-count" data-muted={!!kind && kind !== k}
        aria-pressed={k === kind} onClick={() => update({ kind: kind === k ? undefined : k })}>
        {atlas ? <StarIcon type={kindIcon[k]} kind={k} /> : <KindGlyph kind={k} />}
        <span>{k}</span><b>{String(all.filter(r => r.kind === k).length).padStart(2, '0')}</b>
      </button>)}
    </aside>
    {sculpture && <div className="art-modes">
      {modes[view].map(m => <button key={m} aria-pressed={mode === m} onClick={() => update({ mode: m })}>
        <ModeIcon name={m}/>{m}</button>)}
      <button onClick={() => setPanel('materials')}><ModeIcon name="材质"/>材质</button>
    </div>}
    {failed && !demo ? <div className="art-empty">完成记录读取失败<button onClick={retry}>重试</button></div>
      : !collection ? <div className="art-empty" role="status">正在读取完成记录…</div>
      : world ? <PixelWorld key={period + kind + demo} canvas={canvas} rows={rows} paused={!!panel}
          inspect={detail} selectedId={selected?.id} filtered={filtered}
          onEmpty={onEmpty} />
      : atlas ? <StarAtlas key={period + kind + demo} canvas={canvas} rows={rows} paused={!!panel}
          inspect={detail} selectedId={selected?.id} filtered={filtered}
          pending={pending}
          onEmpty={onEmpty} />
      : <Exhibit key={view + period + kind + demo} canvas={canvas} mode={mode} rows={rows} view={view}
          appearance={appearance} paused={!!panel} inspect={detail} selectedId={selected?.id}
          pending={pending}
          goalRate={goals ? Math.round(goalCount / goals * 100) : undefined}
          empty={filtered ? '当前筛选下还没有完成记录' : '完成第一件事，让作品开始生长'}
          onEmpty={onEmpty}
          emptyButton={filtered ? '清除筛选' : '预览演化'} />}
    {panel === 'edit' && <EditIdentity close={close} capture={rows.length && !demo ? snapshot : undefined} />}
    {panel === 'records' && <Sheet title={demo ? '示例完成记录' : '完成记录'} close={close}>
      <RecordList rows={rows} world={world} atlas={atlas} open={row => detail(row, true)} />
    </Sheet>}
    {panel === 'detail' && selected && <Sheet title={demo ? '示例详情' : '完成详情'} close={close}>
      <Detail row={selected} world={world} atlas={atlas} save={saveRating} demo={demo} back={fromList ? () => {
        setSelected(undefined); setPanel('records')
      } : undefined} />
      {error && <p role="alert">{error}</p>}
    </Sheet>}
    {panel === 'materials' && <Sheet title={demo ? '示例材质 · 仅本次生效' : '材质与光照'} close={close}>
      <Materials value={appearance} update={updateAppearance} />
      {error && <p role="alert">{error}</p>}
    </Sheet>}
  </main>
}
