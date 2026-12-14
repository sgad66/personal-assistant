import { useMemo, useRef, useState } from 'react'
import { formatLocalDate } from '@shared/time-kit'
import Icon from '../components/Icon'
import { Avatar, useIdentity } from '../profile/Avatar'
import { achievementsFor, readRatings, RATINGS_KEY, kinds, type Achievement, type Kind, type Rating } from '../profile/achievements'
import { previewCollection, useCollection } from '../profile/collection'
import { appearanceKey, modes, readAppearance, type Appearance, type View } from '../profile/appearance'
import ModeIcon from '../profile/ModeIcon'
import { KindGlyph, KindGlyphDefs } from '../profile/KindGlyph'
import Exhibit from '../profile/Exhibit'
import { usePreferencesStore } from '../stores/preferences-store'
import StarAtlas, { sampleGoals } from '../profile/atlas/StarAtlas'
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

export default function ProfilePage() {
  const style = usePreferencesStore(s => s.uiStyle)
  const [showThemed, setShowThemed] = useState(true)
  const atlas = style === 'nebula' && showThemed
  const world = style === 'pixel16' && showThemed
  const sculpture = !atlas && !world
  const { data, failed, retry } = useCollection()
  const name = useIdentity(state => state.name)
  const [view, setView] = useState(initialView)
  const [mode, setMode] = useState(() => modes[view][0])
  const [period, setPeriod] = useState('')
  const [kind, setKind] = useState<Kind>()
  const [ratings, setRatings] = useState(readRatings)
  const [appearance, setAppearance] = useState(readAppearance)
  const [panel, setPanel] = useState<Panel>()
  const [selected, setSelected] = useState<Achievement>()
  const [fromList, setFromList] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const demo = preview && !data?.rows.length
  const collection = useMemo(() => demo ? previewCollection() : data, [data, demo])
  const all = useMemo(() => achievementsFor(collection?.rows ?? [], ratings, period), [collection, ratings, period])
  const rows = useMemo(() => kind ? all.filter(r => r.kind === kind) : all, [kind, all])
  const months = useMemo(() => Array.from(new Set(collection?.rows.flatMap(row =>
    row.at === undefined ? [] : [formatLocalDate(row.at).slice(0, 7)]))).reverse(), [collection])
  const years = [...new Set(months.map(m => m.slice(0, 4)))]
  const goalCount = collection?.rows.filter(row => row.source === '目标').length ?? 0
  const goals = goalCount + (collection?.openGoals.length ?? 0)

  function switchView(next: View) {
    if (world || atlas) setShowThemed(false)
    if (next === view) return
    setView(next)
    setMode(modes[next][0])
    try { localStorage.setItem(viewKey, next) } catch { /* Session only. */ }
  }
  function close() { setPanel(undefined); setSelected(undefined); setError('') }
  function detail(row: Achievement, list = false) {
    setFromList(list)
    setSelected(row)
    setPanel('detail')
  }
  function saveRating(rating: Rating) {
    if (!selected || demo) return
    const next = { ...ratings, [selected.id]: rating }
    try {
      localStorage.setItem(RATINGS_KEY, JSON.stringify(next))
      setRatings(next)
      if (kind && rating.kind !== kind) setKind(undefined)
      close()
    } catch { setError('无法保存调整，请检查本机存储空间。') }
  }
  function updateAppearance(next: Appearance) {
    setAppearance(next)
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
  function resetFilters() { setKind(undefined); setPeriod('') }
  const morph = view === 'morph'
  const filtered = !!(period || kind)
  return <main className="art-page" data-view={atlas ? 'atlas' : world ? 'world' : view}
    data-mode={sculpture ? mode : undefined} data-charcoal={sculpture && appearance.charcoal}>
    {!atlas && <KindGlyphDefs view={world ? 'world' : view} colors={appearance.colors} />}
    <header className="art-top">
      <button className="art-me" aria-label="编辑头像和昵称" onClick={() => setPanel('edit')} title={name}>
        <Avatar /><span>{name}</span><Icon name="pencil" size={16} />
      </button>
      <div className="art-tabs">
        {style === 'pixel16' && <button aria-pressed={world} onClick={() => setShowThemed(true)}>像素世界</button>}
        <button aria-pressed={sculpture && morph} onClick={() => switchView('morph')}>人生造物</button>
        {style === 'nebula' && <button className="atlas-title" aria-label="成就星图" aria-pressed={atlas}
          onClick={() => setShowThemed(true)}>成就星图</button>}
        <button aria-pressed={sculpture && !morph} onClick={() => switchView('strata')}>时间地质</button>
      </div>
      <div className="art-tools">
        <label title="按完成时间筛选">
          <Icon name="calendar" size={18} />
          <span>{period || '全部时间'}</span><ModeIcon name="展开" />
          <select aria-label="完成时间范围" value={period} onChange={e => { setPeriod(e.target.value); setKind(undefined) }}>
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
    {demo && <button className="art-demo" onClick={() => { setPreview(false); resetFilters() }}>示例演示 · 退出</button>}
    <aside className="art-stats" aria-label="完成统计">
      <button className="art-total" onClick={() => setKind(undefined)} title="显示全部类别">
        <strong>{all.length}</strong><span>{period ? '期间完成' : '累计完成'}</span>
      </button>
      {kinds.map(k => <button key={k} className="art-count" data-muted={!!kind && kind !== k}
        aria-pressed={k === kind} onClick={() => setKind(kind === k ? undefined : k)}>
        {atlas ? <StarIcon type={kindIcon[k]} kind={k} /> : <KindGlyph kind={k} />}
        <span>{k}</span><b>{String(all.filter(r => r.kind === k).length).padStart(2, '0')}</b>
      </button>)}
    </aside>
    {sculpture && <div className="art-modes">
      {modes[view].map(m => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
        <ModeIcon name={m}/>{m}</button>)}
      <button onClick={() => setPanel('materials')}><ModeIcon name="材质"/>材质</button>
    </div>}
    {failed ? <div className="art-empty">完成记录读取失败<button onClick={retry}>重试</button></div>
      : !collection ? <div className="art-empty" role="status">正在读取完成记录…</div>
      : world ? <PixelWorld key={period + kind + demo} canvas={canvas} rows={rows} paused={!!panel}
          inspect={detail} selectedId={selected?.id} filtered={filtered}
          onEmpty={() => filtered ? resetFilters() : setPreview(true)} />
      : atlas ? <StarAtlas key={period + kind + demo} canvas={canvas} rows={rows} paused={!!panel}
          inspect={detail} selectedId={selected?.id} filtered={filtered}
          pending={period || (kind && kind !== '目标') ? noPendingGoals : demo ? sampleGoals : collection.openGoals}
          onEmpty={() => filtered ? resetFilters() : setPreview(true)} />
      : <Exhibit key={view + period + kind + demo} canvas={canvas} mode={mode} rows={rows} view={view}
          appearance={appearance} paused={!!panel} inspect={detail} selectedId={selected?.id}
          pending={!period && (!kind || kind === '目标') ? collection.openGoals : noPendingGoals}
          goalRate={goals ? Math.round(goalCount / goals * 100) : undefined}
          empty={filtered ? '当前筛选下还没有完成记录' : '完成第一件事，让作品开始生长'}
          onEmpty={() => filtered ? resetFilters() : setPreview(true)}
          emptyButton={filtered ? '清除筛选' : '预览演化'} />}
    {panel === 'edit' && <EditIdentity close={close} capture={rows.length && !demo ? snapshot : undefined} />}
    {panel === 'records' && <Sheet title={demo ? '示例完成记录' : '完成记录'} close={close}>
      <RecordList rows={rows} world={world} atlas={atlas} open={row => detail(row, true)} />
    </Sheet>}
    {panel === 'detail' && selected && <Sheet title={demo ? '示例详情' : '完成详情'} close={close}>
      <Detail row={selected} world={world} atlas={atlas} save={demo ? undefined : saveRating} back={fromList ? () => {
        setSelected(undefined); setPanel('records')
      } : undefined} />
      {error && <p role="alert">{error}</p>}
    </Sheet>}
    {panel === 'materials' && <Sheet title="材质与光照" close={close}>
      <Materials value={appearance} update={updateAppearance} />
      {error && <p role="alert">{error}</p>}
    </Sheet>}
  </main>
}
