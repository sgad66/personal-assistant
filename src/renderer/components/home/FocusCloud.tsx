import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FocusSourceKind, FocusWord } from '@shared/focus-words'
import type { WeekView } from '@shared/domain/types'
import { usePreferencesStore, usesClassicComponents } from '../../stores/preferences-store'
import { layoutFocusCloud } from './focus-cloud-layout'
import Icon from '../Icon'
import AssignmentTodos from './AssignmentTodos'
import HomeWeekTimeline from './HomeWeekTimeline'
import '../../styles/focus-cloud.css'

interface FocusCloudProps {
  readonly words: readonly FocusWord[]
  readonly recordCount: number
  readonly onPick: (word: string) => void
  readonly onQuickPrompt?: (prompt: string) => void
  readonly week?: WeekView
  readonly now: number
}

interface FocusCloudViewProps extends FocusCloudProps {
  readonly view: HomeView
  readonly onChangeView: (view: HomeView) => void
}

type HomeView = 'focus' | 'week' | 'assignments'

const HOME_VIEWS = [
  { id: 'focus', label: '近期焦点', icon: 'target' },
  { id: 'week', label: '周日程', icon: 'calendar' },
  { id: 'assignments', label: '待办事项', icon: 'check' }
] as const

function HomeViewButtons({ view, onChangeView, pixel = false }: {
  readonly view: HomeView
  readonly onChangeView: (view: HomeView) => void
  readonly pixel?: boolean
}): React.ReactElement {
  const buttonClass = pixel ? 'pixel-btn px-reset-btn' : 'btn btn-quiet btn-sm'
  return (
    <div className="focus-view-buttons" role="group" aria-label="首页内容">
      {HOME_VIEWS.map(({ id, label, icon }) => (
        <button key={id} type="button" className={buttonClass + ' focus-week-button focus-view-button'}
          aria-pressed={view === id} onClick={() => onChangeView(id)}>
          <Icon name={icon} size={14} />
          {label}
        </button>
      ))}
    </div>
  )
}

interface WordBox {
  readonly width: number
  readonly height: number
}

const MIN_VISIBLE_WORDS = 3

const KIND_LABEL: Readonly<Record<FocusSourceKind, string>> = {
  schedule: '日程',
  goal: '目标',
  memory: '记忆',
  conversation: '对话'
}

const GROUP_LINE_COLOR: Readonly<Record<FocusSourceKind, string>> = {
  schedule: '#FF7B47',
  goal: '#38BDF8',
  memory: '#FACC15',
  conversation: '#4ADE80'
}

const STARTER_PROMPTS: readonly string[] = [
  '明天上午 10 点开项目会',
  '今晚 9 点复盘今天',
  '每周五跟进项目进度',
  '联网查一下最新攻略'
]

function limitForWidth(width: number): number {
  if (width >= 820) return 14
  if (width >= 640) return 10
  if (width >= 500) return 7
  return 5
}

function tierOf(index: number): 'hero-word' | 'major-word' | 'minor-word' {
  if (index === 0) return 'hero-word'
  if (index < 6) return 'major-word'
  return 'minor-word'
}

function primaryGroupOf(word: FocusWord): FocusSourceKind {
  return word.kinds[0] ?? 'conversation'
}

function summaryOf(word: FocusWord): string {
  const kinds = word.kinds.map((k) => KIND_LABEL[k]).join(' / ')
  return kinds ? `来自「${kinds}」高频聚焦 · 近 14 天出现 ${word.count} 次` : `近 14 天出现 ${word.count} 次`
}

const CLASSIC_KIND_ORDER: readonly FocusSourceKind[] = ['schedule', 'goal', 'memory', 'conversation']

function classicHintOf(word: FocusWord): string {
  const kinds = word.kinds.map((kind) => KIND_LABEL[kind]).join(' / ')
  const base = kinds.length > 0 ? `来自${kinds} · 出现 ${word.count} 次` : `出现 ${word.count} 次`
  return `${base}，点击和助理聊聊`
}

function ribbonLimitForSize(width: number, height: number): number {
  const narrow = width > 0 && width < 520
  if (height > 0 && height < 155) return narrow ? 4 : 5
  if (height > 0 && height < 210) return narrow ? 6 : 8
  return narrow ? 6 : 11
}

function ClassicFocusCloud({
  words, recordCount, onPick, onQuickPrompt, now, week, view, onChangeView
}: FocusCloudViewProps): React.ReactElement {
  const visible = words.length >= MIN_VISIBLE_WORDS
  const hostRef = useRef<HTMLElement | null>(null)
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 })
  const [activeKind, setActiveKind] = useState<FocusSourceKind | 'all'>('all')

  useLayoutEffect(() => {
    const target = hostRef.current
    if (!target) return undefined
    const update = (): void => {
      const nextW = Math.floor(target.clientWidth)
      const nextH = Math.floor(target.clientHeight)
      setStageSize((current) =>
        Math.abs(current.width - nextW) > 1 || Math.abs(current.height - nextH) > 1
          ? { width: nextW, height: nextH }
          : current
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(target)
    return () => observer.disconnect()
  }, [visible])

  const availableKinds = useMemo(
    () => CLASSIC_KIND_ORDER.filter((kind) => words.some((word) => primaryGroupOf(word) === kind)),
    [words]
  )

  const effectiveKind: FocusSourceKind | 'all' =
    activeKind !== 'all' && availableKinds.includes(activeKind) ? activeKind : 'all'

  const filteredWords = useMemo(
    () =>
      effectiveKind === 'all'
        ? words
        : words.filter((word) => primaryGroupOf(word) === effectiveKind),
    [words, effectiveKind]
  )

  const { spotlights, ribbon } = useMemo(() => {
    if (!visible || filteredWords.length === 0) {
      return { spotlights: [] as FocusWord[], ribbon: [] as FocusWord[] }
    }
    const ultraCompact = stageSize.height > 0 && stageSize.height < 115
    const spotlightCount = ultraCompact ? 0 : Math.min(3, filteredWords.length)
    const ribbonCap = ribbonLimitForSize(stageSize.width, stageSize.height)
    return {
      spotlights: filteredWords.slice(0, spotlightCount),
      ribbon: filteredWords.slice(spotlightCount, spotlightCount + ribbonCap)
    }
  }, [visible, filteredWords, stageSize.width, stageSize.height])

  return (
    <section className="focus-cloud focus-board" ref={hostRef} aria-label="首页详情">
      <header className="focus-cloud-head focus-board-head">
        <div className="focus-cloud-label">
          <HomeViewButtons view={view} onChangeView={onChangeView} />
          {view === 'focus' && visible && availableKinds.length >= 2 && (
            <div className="focus-kind-tabs" role="tablist" aria-label="按来源筛选焦点">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveKind === 'all'}
                className={`focus-kind-tab ${effectiveKind === 'all' ? 'is-active' : ''}`}
                onClick={() => setActiveKind('all')}
              >
                全部
              </button>
              {availableKinds.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={effectiveKind === kind}
                  className={`focus-kind-tab ${effectiveKind === kind ? 'is-active' : ''}`}
                  onClick={() => setActiveKind(kind)}
                >
                  <span className={`focus-kind-dot kind-${kind}`} aria-hidden="true" />
                  {KIND_LABEL[kind]}
                </button>
              ))}
            </div>
          )}
        </div>
        {view === 'focus' && visible && <span className="focus-cloud-meta">近 14 天 · {recordCount} 条记录</span>}
      </header>

      {view === 'week' ? (
        <HomeWeekTimeline week={week} />
      ) : view === 'assignments' ? (
        <div className="focus-board-surface">
          <AssignmentTodos now={now} />
        </div>
      ) : visible ? (
        <div className="focus-board-surface">
          {spotlights.length > 0 && (
            <div
              className="focus-spotlight-grid"
              style={{ gridTemplateColumns: `repeat(${spotlights.length}, minmax(0, 1fr))` }}
            >
              {spotlights.map((word) => {
                const kind = primaryGroupOf(word)
                return (
                  <button
                    key={word.word}
                    type="button"
                    className="focus-spotlight-card"
                    title={classicHintOf(word)}
                    onClick={() => onPick(word.word)}
                  >
                    <span className="focus-spotlight-top">
                      <span className="focus-spotlight-kind">
                        <span className={`focus-kind-dot kind-${kind}`} aria-hidden="true" />
                        {KIND_LABEL[kind]}
                      </span>
                      <span className="focus-spotlight-count">×{word.count}</span>
                    </span>
                    <span className="focus-spotlight-bottom">
                      <strong className="focus-spotlight-word">{word.word}</strong>
                      <span className="focus-spotlight-arrow" aria-hidden="true">→</span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {ribbon.length > 0 && (
            <div className="focus-pill-ribbon" role="list" aria-label="更多近期焦点">
              {ribbon.map((word) => {
                const kind = primaryGroupOf(word)
                return (
                  <button
                    key={word.word}
                    type="button"
                    role="listitem"
                    className="focus-topic-pill"
                    title={classicHintOf(word)}
                    onClick={() => onPick(word.word)}
                  >
                    <span className={`focus-kind-dot kind-${kind}`} aria-hidden="true" />
                    <span className="focus-topic-text">{word.word}</span>
                    {word.count > 1 && <span className="focus-topic-count">×{word.count}</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="zen-starters" aria-label="快捷灵感">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="zen-starter-chip"
              onClick={() => (onQuickPrompt ? onQuickPrompt(prompt) : onPick(prompt))}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export default function FocusCloud(props: FocusCloudProps): React.ReactElement {
  const uiStyle = usePreferencesStore((state) => state.uiStyle)
  const [view, onChangeView] = useState<HomeView>('focus')
  const viewProps = { ...props, view, onChangeView }
  if (usesClassicComponents(uiStyle)) {
    return <ClassicFocusCloud {...viewProps} />
  }
  return <PixelFocusCloud {...viewProps} />
}

interface NodeDragSession {
  readonly word: string
  readonly pointerId: number
  readonly startClientX: number
  readonly startClientY: number
  readonly originX: number
  readonly originY: number
  readonly halfW: number
  readonly halfH: number
  moved: boolean
}

type CustomCloudPositions = Readonly<Record<string, { readonly rx: number; readonly ry: number }>>

const PIXEL_CLOUD_POS_STORAGE_KEY = 'pa-pixel-cloud-pos-v1'

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function loadCustomCloudPositions(): CustomCloudPositions {
  try {
    const raw = window.localStorage.getItem(PIXEL_CLOUD_POS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Record<string, { readonly rx: number; readonly ry: number }> = {}
    for (const [key, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue
      const entry = val as { rx?: unknown; ry?: unknown }
      if (
        typeof entry.rx === 'number' &&
        typeof entry.ry === 'number' &&
        Number.isFinite(entry.rx) &&
        Number.isFinite(entry.ry)
      ) {
        result[key] = {
          rx: clampNum(entry.rx, 0, 1),
          ry: clampNum(entry.ry, 0, 1)
        }
      }
    }
    return result
  } catch {
    return {}
  }
}

function saveCustomCloudPositions(next: CustomCloudPositions): void {
  try {
    if (Object.keys(next).length === 0) {
      window.localStorage.removeItem(PIXEL_CLOUD_POS_STORAGE_KEY)
    } else {
      window.localStorage.setItem(PIXEL_CLOUD_POS_STORAGE_KEY, JSON.stringify(next))
    }
  } catch {
    // ignore storage quota failures
  }
}

function PixelFocusCloud({
  words,
  recordCount,
  onPick,
  onQuickPrompt,
  now,
  week,
  view,
  onChangeView
}: FocusCloudViewProps): React.ReactElement {
  const visible = words.length >= MIN_VISIBLE_WORDS
  const stageRef = useRef<HTMLDivElement | null>(null)
  const measureRefs = useRef<Array<HTMLSpanElement | null>>([])
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([])
  const dragRef = useRef<NodeDragSession | null>(null)
  const draggingWordRef = useRef<string | null>(null)
  const suppressClickWordRef = useRef<string | null>(null)

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 720, height: 220 })
  const [sizes, setSizes] = useState<readonly WordBox[]>([])
  const [selectedWord, setSelectedWord] = useState<FocusWord | null>(null)
  const [draggingWord, setDraggingWord] = useState<string | null>(null)
  const [customPositions, setCustomPositions] = useState<CustomCloudPositions>(() => loadCustomCloudPositions())
  const customPositionsRef = useRef<CustomCloudPositions>(customPositions)
  customPositionsRef.current = customPositions

  const limit = useMemo(() => limitForWidth(stageSize.width), [stageSize.width])
  const shown = useMemo(() => (visible ? words.slice(0, limit) : []), [visible, words, limit])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return undefined
    const update = (): void => {
      const w = Math.max(260, Math.floor(el.clientWidth))
      const h = Math.max(80, Math.floor(el.clientHeight))
      setStageSize((cur) => (Math.abs(cur.width - w) > 2 || Math.abs(cur.height - h) > 2 ? { width: w, height: h } : cur))
    }
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [visible])

  const shownKey = useMemo(() => shown.map((w) => w.word).join('|'), [shown])

  useLayoutEffect(() => {
    if (view !== 'focus' || shown.length === 0) {
      setSizes([])
      return undefined
    }
    let cancelled = false
    const measure = (): void => {
      if (cancelled) return
      const next = shown.map((w, idx) => {
        const el = measureRefs.current[idx]
        return {
          width: el?.offsetWidth && el.offsetWidth > 0 ? el.offsetWidth : Math.max(60, w.word.length * 16 + 24),
          height: el?.offsetHeight && el.offsetHeight > 0 ? el.offsetHeight : idx === 0 ? 44 : 32
        }
      })
      setSizes(next)
    }
    measure()
    void document.fonts?.ready.then(measure)
    return () => {
      cancelled = true
    }
  }, [view, shown, shownKey, stageSize.width, stageSize.height])

  const positions = useMemo(() => {
    if (shown.length === 0) return []
    const boxes = shown.map((word, index) => {
      const measured = sizes[index]
      if (measured && measured.width > 0 && measured.height > 0) {
        return { width: measured.width + 6, height: measured.height + 6 }
      }
      return { width: Math.max(64, word.word.length * 16 + 30), height: index === 0 ? 50 : 38 }
    })

    const innerW = Math.max(220, stageSize.width - 28)
    const innerH = Math.max(120, stageSize.height - 28)
    const raw = layoutFocusCloud(boxes, {
      width: innerW,
      gap: stageSize.width < 640 ? 10 : 14,
      minHeight: innerH,
      aspect: Math.min(0.66, Math.max(0.32, innerH / innerW)),
      maxWords: limit
    })

    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (let i = 0; i < shown.length; i += 1) {
      const p = raw.placements[i]
      const b = boxes[i]
      if (!p || !b) continue
      minX = Math.min(minX, p.x - b.width / 2)
      maxX = Math.max(maxX, p.x + b.width / 2)
      minY = Math.min(minY, p.y - b.height / 2)
      maxY = Math.max(maxY, p.y + b.height / 2)
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      minX = -innerW / 2
      maxX = innerW / 2
      minY = -innerH / 2
      maxY = innerH / 2
    }

    const midX = (minX + maxX) / 2
    const midY = (minY + maxY) / 2
    const offsetX = stageSize.width / 2 - midX
    const offsetY = stageSize.height / 2 - midY

    const placedAuto: Array<{ readonly x: number; readonly y: number; readonly halfW: number; readonly halfH: number }> = []
    const overlapGap = 4

    return shown.map((word, index) => {
      const placement = raw.placements[index]
      const box = boxes[index]
      if (!placement || !box) return null
      const halfW = box.width / 2
      const halfH = box.height / 2
      const minXBound = halfW + 6
      const maxXBound = Math.max(minXBound, stageSize.width - halfW - 6)
      const minYBound = halfH + 6
      const maxYBound = Math.max(minYBound, stageSize.height - halfH - 6)

      const custom = customPositions[word.word]
      let x: number
      let y: number
      if (custom) {
        x = Math.round(clampNum(custom.rx * stageSize.width, minXBound, maxXBound))
        y = Math.round(clampNum(custom.ry * stageSize.height, minYBound, maxYBound))
      } else {
        const cx = offsetX + placement.x
        const cy = offsetY + placement.y
        if (
          index > 0 &&
          (cx - halfW < 6 || cx + halfW > stageSize.width - 6 || cy - halfH < 6 || cy + halfH > stageSize.height - 6)
        ) {
          return null
        }
        x = Math.round(clampNum(cx, minXBound, maxXBound))
        y = Math.round(clampNum(cy, minYBound, maxYBound))
        const collides = placedAuto.some(
          (other) =>
            Math.abs(x - other.x) < halfW + other.halfW + overlapGap &&
            Math.abs(y - other.y) < halfH + other.halfH + overlapGap
        )
        if (index > 0 && collides) {
          return null
        }
        placedAuto.push({ x, y, halfW, halfH })
      }

      return {
        word,
        group: primaryGroupOf(word),
        tier: tierOf(index),
        x,
        y,
        halfW,
        halfH,
        phase: index * 0.9,
        speed: 0.0018 + (index % 4) * 0.00035,
        ampY: index === 0 ? 2 : 3
      }
    })
  }, [shown, sizes, stageSize, limit, customPositions])

  // Gentle stepped pixel bobbing in the SVG/node layer
  useEffect(() => {
    if (!visible || positions.length === 0) return undefined
    let raf = 0
    const tick = (t: number): void => {
      const time = Number.isFinite(t) ? t : performance.now()
      positions.forEach((pos, idx) => {
        const el = nodeRefs.current[idx]
        if (!pos || !el) return
        if (draggingWordRef.current === pos.word.word) {
          el.style.top = `${pos.y}px`
          return
        }
        const dy = Math.round(Math.sin(time * pos.speed + pos.phase) * pos.ampY)
        el.style.top = `${pos.y + dy}px`
      })
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [visible, positions])

  const constellationLines = useMemo(() => {
    const lines: Array<{
      readonly key: string
      readonly x1: number
      readonly y1: number
      readonly x2: number
      readonly y2: number
      readonly color: string
      readonly highlighted: boolean
    }> = []
    const activeGroup = selectedWord ? primaryGroupOf(selectedWord) : undefined
    for (let i = 0; i < positions.length; i += 1) {
      const a = positions[i]
      if (!a) continue
      for (let j = i + 1; j < positions.length; j += 1) {
        const b = positions[j]
        if (!b || a.group !== b.group) continue
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        const isSel = activeGroup === a.group
        if (dist < 210 || isSel) {
          lines.push({
            key: `${a.word.word}-${b.word.word}`,
            x1: a.x,
            y1: a.y,
            x2: b.x,
            y2: b.y,
            color: GROUP_LINE_COLOR[a.group],
            highlighted: isSel
          })
        }
      }
    }
    return lines
  }, [positions, selectedWord])

  useEffect(() => {
    if (selectedWord && !words.some((w) => w.word === selectedWord.word)) {
      setSelectedWord(null)
    }
  }, [words, selectedWord])

  const selectedGroup = selectedWord ? primaryGroupOf(selectedWord) : undefined

  return (
    <section className="px-cloud-section" aria-label="首页详情">
      <div className="px-cloud-head">
        <div className="px-cloud-title-left">
          <HomeViewButtons view={view} onChangeView={onChangeView} pixel />
          {view === 'focus' && <span className="px-cloud-badge pixel-panel">
            {visible ? '拖动词牌自由排布 · 点击查看档案' : '快捷像素起点'}
          </span>}
        </div>
        {view === 'focus' && <div className="px-cloud-meta">
          <span className="pixel-text-shadow">
            近 14 天 · {recordCount} 条记录
          </span>
          {(selectedWord || Object.keys(customPositions).length > 0) && (
            <button
              type="button"
              id="reset-cloud-btn"
              className="pixel-btn px-reset-btn"
              onClick={() => {
                setSelectedWord(null)
                setCustomPositions({})
                saveCustomCloudPositions({})
              }}
            >
              重置
            </button>
          )}
        </div>}
      </div>

      <div
        id="word-cloud-stage"
        ref={stageRef}
        className="cloud-stage pixel-panel"
        onClick={() => {
          if (selectedWord) setSelectedWord(null)
        }}
      >
        {view === 'week' ? (
          <HomeWeekTimeline week={week} />
        ) : view === 'assignments' ? (
          <AssignmentTodos now={now} />
        ) : visible ? (
          <>
            <svg
              id="constellation-svg"
              className="px-constellation-svg"
              shapeRendering="crispEdges"
              aria-hidden="true"
            >
              {constellationLines.map((line) => (
                <line
                  key={line.key}
                  x1={line.x1}
                  y1={line.y1}
                  x2={line.x2}
                  y2={line.y2}
                  stroke={line.color}
                  strokeOpacity={line.highlighted ? 0.85 : 0.32}
                  strokeWidth={line.highlighted ? 3 : 2}
                  strokeDasharray="4 4"
                />
              ))}
            </svg>

            <div className="focus-cloud-measure" aria-hidden="true">
              {shown.map((word, idx) => (
                <span
                  key={word.word}
                  ref={(el) => {
                    measureRefs.current[idx] = el
                  }}
                  className={`focus-node ${tierOf(idx)}`}
                >
                  {word.word}
                </span>
              ))}
            </div>

            <div id="word-nodes-layer" className="px-word-nodes-layer">
              {positions.map((pos, idx) => {
                if (!pos) return null
                const isSameGroup = selectedGroup !== undefined && pos.group === selectedGroup
                const isDimmed = selectedGroup !== undefined && pos.group !== selectedGroup
                const isDragging = draggingWord === pos.word.word
                return (
                  <button
                    key={pos.word.word}
                    ref={(el) => {
                      nodeRefs.current[idx] = el
                    }}
                    type="button"
                    className={`focus-node ${pos.tier} ${isSameGroup ? 'highlighted' : ''} ${isDimmed ? 'dimmed' : ''} ${isDragging ? 'is-dragging' : ''}`}
                    style={{
                      left: `${pos.x}px`,
                      top: `${pos.y}px`,
                      zIndex: isDragging ? 45 : pos.tier === 'hero-word' ? 20 : pos.tier === 'major-word' ? 14 : 10
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      e.stopPropagation()
                      suppressClickWordRef.current = null
                      e.currentTarget.setPointerCapture(e.pointerId)
                      dragRef.current = {
                        word: pos.word.word,
                        pointerId: e.pointerId,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        originX: pos.x,
                        originY: pos.y,
                        halfW: pos.halfW,
                        halfH: pos.halfH,
                        moved: false
                      }
                    }}
                    onPointerMove={(e) => {
                      const session = dragRef.current
                      if (!session || session.pointerId !== e.pointerId || session.word !== pos.word.word) return
                      const dx = e.clientX - session.startClientX
                      const dy = e.clientY - session.startClientY
                      if (!session.moved && Math.hypot(dx, dy) < 5) return
                      if (!session.moved) {
                        session.moved = true
                        draggingWordRef.current = pos.word.word
                        setDraggingWord(pos.word.word)
                        setSelectedWord((cur) => (cur ? null : cur))
                      }
                      const minXBound = session.halfW + 6
                      const maxXBound = Math.max(minXBound, stageSize.width - session.halfW - 6)
                      const minYBound = session.halfH + 6
                      const maxYBound = Math.max(minYBound, stageSize.height - session.halfH - 6)
                      const nextX = clampNum(session.originX + dx, minXBound, maxXBound)
                      const nextY = clampNum(session.originY + dy, minYBound, maxYBound)
                      const rx = stageSize.width > 0 ? nextX / stageSize.width : 0.5
                      const ry = stageSize.height > 0 ? nextY / stageSize.height : 0.5
                      setCustomPositions((prev) => ({
                        ...prev,
                        [pos.word.word]: { rx, ry }
                      }))
                    }}
                    onPointerUp={(e) => {
                      const session = dragRef.current
                      if (!session || session.pointerId !== e.pointerId) return
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId)
                      }
                      dragRef.current = null
                      if (session.moved) {
                        suppressClickWordRef.current = session.word
                        saveCustomCloudPositions(customPositionsRef.current)
                      }
                      draggingWordRef.current = null
                      setDraggingWord(null)
                    }}
                    onPointerCancel={(e) => {
                      const session = dragRef.current
                      if (!session || session.pointerId !== e.pointerId) return
                      dragRef.current = null
                      if (session.moved) {
                        saveCustomCloudPositions(customPositionsRef.current)
                      }
                      draggingWordRef.current = null
                      setDraggingWord(null)
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (suppressClickWordRef.current === pos.word.word) {
                        suppressClickWordRef.current = null
                        return
                      }
                      setSelectedWord(pos.word)
                    }}
                  >
                    {pos.word.word}
                  </button>
                )
              })}
            </div>

            {selectedWord && (
              <div
                id="word-insight-drawer"
                className="px-insight-drawer pixel-panel"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-insight-info">
                  <span className="px-insight-tag">
                    {selectedWord.word} ×{selectedWord.count}
                  </span>
                  <div className="px-insight-copy">
                    <strong>{summaryOf(selectedWord)}</strong>
                    <span>点击右侧「追问」直接带入 AI 对话继续整理</span>
                  </div>
                </div>
                <div className="px-insight-actions">
                  <button
                    type="button"
                    className="pixel-btn px-insight-ask"
                    onClick={() => {
                      const target = selectedWord.word
                      setSelectedWord(null)
                      onPick(target)
                    }}
                  >
                    追问 ▶
                  </button>
                  <button
                    type="button"
                    className="pixel-btn px-chip-close"
                    aria-label="关闭洞察"
                    onClick={() => {
                      setSelectedWord(null)
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="px-starters-stage" aria-label="快捷灵感">
            <p className="px-starters-hint">对话或日程达到 3 个关键词后将自动点亮 16-bit 星座词云 ✨</p>
            <div className="px-starters-row">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="pixel-btn px-starter-pill"
                  onClick={() => {
                    if (onQuickPrompt) onQuickPrompt(prompt)
                    else onPick(prompt)
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
