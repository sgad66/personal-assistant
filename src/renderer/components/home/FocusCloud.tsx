import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FocusSourceKind, FocusWord } from '@shared/focus-words'
import { usePreferencesStore } from '../../stores/preferences-store'
import { layoutFocusCloud } from './focus-cloud-layout'
import '../../styles/focus-cloud.css'

interface FocusCloudProps {
  readonly words: readonly FocusWord[]
  readonly recordCount: number
  readonly onPick: (word: string) => void
  readonly onQuickPrompt?: (prompt: string) => void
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

function classicLimitForWidth(width: number): number {
  if (width >= 760) return 19
  if (width >= 620) return 16
  if (width >= 500) return 13
  if (width >= 410) return 11
  return 10
}

function classicLimitForSize(width: number, height: number): number {
  const base = classicLimitForWidth(width || 720)
  if (height > 0 && height < 140) return Math.min(base, 10)
  if (height > 0 && height < 190) return Math.min(base, 14)
  return base
}

function classicToneOf(index: number): string {
  if (index === 0) return 'is-lead'
  if (index < 4) return 'is-warm'
  if (index < 7) return 'is-sage'
  if (index < 11) return 'is-ink'
  return 'is-muted'
}

function classicFontSizeOf(words: readonly FocusWord[], weight: number, index: number): number {
  const first = words[0]?.weight ?? 1
  const last = words[words.length - 1]?.weight ?? 1
  const span = first - last
  const ratio = span <= 0 ? 1 : Math.min(1, Math.max(0, (weight - last) / span))
  const base = 14 + Math.pow(ratio, 0.85) * 16
  const rankLift = index < 10 ? (10 - index) * 0.16 : 0
  return Math.round(Math.min(30, base + rankLift) * 10) / 10
}

function classicHintOf(word: FocusWord): string {
  const kinds = word.kinds.map((kind) => KIND_LABEL[kind]).join(' / ')
  const base = kinds.length > 0 ? `来自${kinds} · 出现 ${word.count} 次` : `出现 ${word.count} 次`
  return `${base}，点击和助理聊聊`
}

function classicEstimateWidth(word: string, fontSize: number): number {
  const length = Array.from(word).length
  return Math.round(fontSize * Math.max(2, length) * 0.96)
}

function ClassicFocusCloud({ words, recordCount, onPick, onQuickPrompt }: FocusCloudProps): React.ReactElement {
  const visible = words.length >= MIN_VISIBLE_WORDS
  const hostRef = useRef<HTMLElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const measureRefs = useRef<Array<HTMLSpanElement | null>>([])
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 })
  const [sizes, setSizes] = useState<readonly WordBox[]>([])
  const [measureTick, setMeasureTick] = useState(0)

  const limit = useMemo(
    () => classicLimitForSize(stageSize.width, stageSize.height),
    [stageSize.width, stageSize.height]
  )
  const shown = useMemo(() => (visible ? words.slice(0, limit) : []), [visible, words, limit])

  useLayoutEffect(() => {
    const target = (visible ? canvasRef.current : hostRef.current) ?? hostRef.current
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

  useLayoutEffect(() => {
    if (shown.length === 0) {
      setSizes((current) => (current.length === 0 ? current : []))
      return
    }
    const next = shown.map((_, index) => {
      const element = measureRefs.current[index]
      return {
        width: element?.offsetWidth ?? 0,
        height: element?.offsetHeight ?? 0
      }
    })
    setSizes((current) => {
      const same =
        current.length === next.length &&
        current.every((item, index) => item.width === next[index].width && item.height === next[index].height)
      return same ? current : next
    })
  }, [shown, stageSize.width, measureTick])

  useEffect(() => {
    let active = true
    void document.fonts?.ready.then(() => {
      if (active) setMeasureTick((value) => value + 1)
    })
    return () => {
      active = false
    }
  }, [])

  const layout = useMemo(() => {
    if (shown.length === 0) {
      return { placements: [], fitScale: 1, midX: 0, midY: 0 }
    }
    const boxes = shown.map((word, index) => {
      const size = sizes[index]
      const fontSize = classicFontSizeOf(shown, word.weight, index)
      return {
        width: size && size.width > 0 ? size.width : classicEstimateWidth(word.word, fontSize),
        height: size && size.height > 0 ? size.height : Math.round(fontSize * 1.45)
      }
    })
    const availW = stageSize.width || 720
    const availH = stageSize.height || 240
    const gap = availH < 180 ? 10 : 14
    const aspect = Math.min(0.52, Math.max(0.28, (availH - 16) / Math.max(240, availW)))
    const raw = layoutFocusCloud(boxes, {
      width: availW,
      gap,
      minHeight: Math.max(100, availH),
      aspect,
      maxWords: limit
    })

    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (let index = 0; index < shown.length; index += 1) {
      const placement = raw.placements[index]
      const box = boxes[index]
      if (!placement || !box) continue
      minX = Math.min(minX, placement.x - box.width / 2 - 4)
      maxX = Math.max(maxX, placement.x + box.width / 2 + 4)
      minY = Math.min(minY, placement.y - box.height / 2 - 4)
      maxY = Math.max(maxY, placement.y + box.height / 2 + 4)
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      return { placements: raw.placements, fitScale: 1, midX: 0, midY: 0 }
    }

    const spanX = Math.max(1, maxX - minX)
    const spanY = Math.max(1, maxY - minY)
    const midX = (minX + maxX) / 2
    const midY = (minY + maxY) / 2
    const fitScale = Math.min(1, Math.max(100, availW - 16) / spanX, Math.max(70, availH - 14) / spanY)

    return {
      placements: raw.placements,
      fitScale,
      midX,
      midY
    }
  }, [shown, sizes, stageSize.width, stageSize.height, limit])

  return (
    <section className="focus-cloud" ref={hostRef} aria-labelledby="focus-cloud-title">
      {visible && (
        <header className="focus-cloud-head">
          <div className="focus-cloud-label">
            <h2 id="focus-cloud-title">近期焦点</h2>
          </div>
          <span className="focus-cloud-meta">近 14 天 · {recordCount} 条记录</span>
        </header>
      )}

      {visible ? (
        <div className="focus-cloud-canvas" ref={canvasRef}>
          <div className="focus-cloud-measure" aria-hidden="true">
            {shown.map((word, index) => (
              <span
                key={word.word}
                ref={(element) => {
                  measureRefs.current[index] = element
                }}
                className="focus-cloud-measure-word"
                style={{ fontSize: `${classicFontSizeOf(shown, word.weight, index)}px` }}
              >
                {word.word}
              </span>
            ))}
          </div>
          <div
            className="focus-cloud-stage"
            style={{
              transform: `scale(${layout.fitScale}) translate(${-layout.midX}px, ${-layout.midY}px)`
            }}
          >
            {shown.map((word, index) => {
              const placement = layout.placements[index]
              if (!placement) return null
              return (
                <button
                  key={word.word}
                  type="button"
                  className={`focus-word ${classicToneOf(index)}`}
                  style={
                    {
                      fontSize: `${classicFontSizeOf(shown, word.weight, index)}px`,
                      animationDelay: `${Math.min(index * 24, 260)}ms`,
                      '--cloud-x': `${placement.x}px`,
                      '--cloud-y': `${placement.y}px`,
                      '--cloud-rotate': `${placement.rotate}deg`
                    } as React.CSSProperties
                  }
                  title={classicHintOf(word)}
                  onClick={() => onPick(word.word)}
                >
                  {word.word}
                </button>
              )
            })}
          </div>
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
  if (uiStyle === 'classic') {
    return <ClassicFocusCloud {...props} />
  }
  return <PixelFocusCloud {...props} />
}

function PixelFocusCloud({
  words,
  recordCount,
  onPick,
  onQuickPrompt
}: FocusCloudProps): React.ReactElement {
  const visible = words.length >= MIN_VISIBLE_WORDS
  const stageRef = useRef<HTMLDivElement | null>(null)
  const measureRefs = useRef<Array<HTMLSpanElement | null>>([])
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 720, height: 220 })
  const [sizes, setSizes] = useState<readonly WordBox[]>([])
  const [selectedWord, setSelectedWord] = useState<FocusWord | null>(null)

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
    if (shown.length === 0) {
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
  }, [shown, shownKey, stageSize.width, stageSize.height])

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

    return shown.map((word, index) => {
      const placement = raw.placements[index]
      const box = boxes[index]
      if (!placement || !box) return null
      const cx = offsetX + placement.x
      const cy = offsetY + placement.y
      const halfW = box.width / 2
      const halfH = box.height / 2
      if (
        index > 0 &&
        (cx - halfW < 6 || cx + halfW > stageSize.width - 6 || cy - halfH < 6 || cy + halfH > stageSize.height - 6)
      ) {
        return null
      }
      return {
        word,
        group: primaryGroupOf(word),
        tier: tierOf(index),
        x: Math.round(Math.max(halfW + 6, Math.min(Math.max(halfW + 6, stageSize.width - halfW - 6), cx))),
        y: Math.round(Math.max(halfH + 6, Math.min(Math.max(halfH + 6, stageSize.height - halfH - 6), cy))),
        phase: index * 0.9,
        speed: 0.0018 + (index % 4) * 0.00035,
        ampY: index === 0 ? 2 : 3
      }
    })
  }, [shown, sizes, stageSize, limit])

  // Gentle stepped pixel bobbing in the SVG/node layer
  useEffect(() => {
    if (!visible || positions.length === 0) return undefined
    let raf = 0
    const tick = (t: number): void => {
      const time = Number.isFinite(t) ? t : performance.now()
      positions.forEach((pos, idx) => {
        const el = nodeRefs.current[idx]
        if (!pos || !el) return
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
    <section className="px-cloud-section" aria-labelledby="focus-cloud-title">
      <div className="px-cloud-head">
        <div className="px-cloud-title-left">
          <h2 id="focus-cloud-title" className="pixel-text-shadow">
            近期焦点
          </h2>
          <span className="px-cloud-badge pixel-panel">
            {visible ? '点击词牌查看 RPG 档案' : '快捷像素起点'}
          </span>
        </div>
        <div className="px-cloud-meta">
          <span className="pixel-text-shadow">
            近 14 天 · {recordCount} 条记录
          </span>
          {selectedWord && (
            <button
              type="button"
              id="reset-cloud-btn"
              className="pixel-btn px-reset-btn"
              onClick={() => {
                setSelectedWord(null)
              }}
            >
              重置
            </button>
          )}
        </div>
      </div>

      <div
        id="word-cloud-stage"
        ref={stageRef}
        className="cloud-stage pixel-panel"
        onClick={() => {
          if (selectedWord) setSelectedWord(null)
        }}
      >
        {visible ? (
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
                return (
                  <button
                    key={pos.word.word}
                    ref={(el) => {
                      nodeRefs.current[idx] = el
                    }}
                    type="button"
                    className={`focus-node ${pos.tier} ${isSameGroup ? 'highlighted' : ''} ${isDimmed ? 'dimmed' : ''}`}
                    style={{
                      left: `${pos.x}px`,
                      top: `${pos.y}px`,
                      zIndex: pos.tier === 'hero-word' ? 20 : pos.tier === 'major-word' ? 14 : 10
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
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
