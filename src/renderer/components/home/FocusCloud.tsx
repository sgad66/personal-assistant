import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FocusSourceKind, FocusWord } from '@shared/focus-words'
import { usePixelStore } from '../../pixel/pixel-store'
import { layoutFocusCloud } from './focus-cloud-layout'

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
  if (width >= 760) return 16
  if (width >= 600) return 13
  if (width >= 460) return 10
  return 8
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

export default function FocusCloud({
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

  const playSfx = usePixelStore((state) => state.playSfx)

  const limit = useMemo(() => limitForWidth(stageSize.width), [stageSize.width])
  const shown = useMemo(() => (visible ? words.slice(0, limit) : []), [visible, words, limit])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return undefined
    const update = (): void => {
      const w = Math.max(260, Math.floor(el.clientWidth))
      const h = Math.max(130, Math.floor(el.clientHeight))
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
      if (measured) return measured
      return { width: Math.max(64, word.word.length * 16 + 24), height: index === 0 ? 44 : 32 }
    })

    const innerW = Math.max(240, stageSize.width - 40)
    const innerH = Math.max(120, stageSize.height - 36)
    const raw = layoutFocusCloud(boxes, {
      width: innerW,
      gap: 16,
      minHeight: innerH,
      aspect: Math.min(0.68, Math.max(0.32, innerH / innerW)),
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

    const spanX = Math.max(1, maxX - minX)
    const spanY = Math.max(1, maxY - minY)
    const scaleX = Math.min(1, Math.max(0.55, (stageSize.width - 36) / spanX))
    const scaleY = Math.min(1, Math.max(0.55, (stageSize.height - 40) / spanY))
    const midX = (minX + maxX) / 2
    const midY = (minY + maxY) / 2
    const offsetX = stageSize.width / 2 - midX * scaleX
    const offsetY = stageSize.height / 2 - midY * scaleY

    return shown.map((word, index) => {
      const placement = raw.placements[index]
      const box = boxes[index]
      if (!placement || !box) return null
      const marginX = box.width / 2 + 14
      const marginY = box.height / 2 + 16
      const cx = offsetX + placement.x * scaleX
      const cy = offsetY + placement.y * scaleY
      return {
        word,
        group: primaryGroupOf(word),
        tier: tierOf(index),
        x: Math.round(Math.max(marginX, Math.min(Math.max(marginX, stageSize.width - marginX), cx))),
        y: Math.round(Math.max(marginY, Math.min(Math.max(marginY, stageSize.height - marginY), cy))),
        phase: index * 0.9,
        speed: 0.0018 + (index % 4) * 0.00035,
        ampY: index === 0 ? 2.5 : 3.5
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
                playSfx('blip')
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
                      playSfx('coin')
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
                      playSfx('coin')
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
                      playSfx('blip')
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
                    playSfx('coin')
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
