import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigationStore } from '../../stores/navigation-store'
import { useOnboardingStore } from '../../stores/onboarding-store'
import { TOUR_STEPS, type TourStep } from './onboarding-steps'
import Icon from '../Icon'

interface Box {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

const CARD_MAX_W = 392
const CARD_MIN_W = 288
const EDGE = 16
const GAP = 14

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

/** 依次尝试选择器，返回第一个真实可见的元素 */
function findTarget(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const candidates = document.querySelectorAll<HTMLElement>(selector)
    for (const el of candidates) {
      const box = el.getBoundingClientRect()
      if (box.width <= 4 || box.height <= 4) continue
      const style = window.getComputedStyle(el)
      // 注意：fixed 定位元素的 offsetParent 为 null，不能用它判断可见性
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        continue
      }
      return el
    }
  }
  return null
}

function boxOf(el: HTMLElement, pad: number): Box {
  const rect = el.getBoundingClientRect()
  return {
    x: rect.left - pad,
    y: rect.top - pad,
    w: rect.width + pad * 2,
    h: rect.height + pad * 2
  }
}

interface OnboardingTourProps {
  readonly onClose: () => void
}

export default function OnboardingTour({ onClose }: OnboardingTourProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const finishTour = useOnboardingStore((state) => state.finishTour)

  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  /** 目标元素始终找不到时降级为居中显示，避免卡住无法操作 */
  const [fallback, setFallback] = useState(false)
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight
  }))
  const [cardHeight, setCardHeight] = useState(0)

  const targetRef = useRef<HTMLElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const entryPageRef = useRef(useNavigationStore.getState().page)
  const closingRef = useRef(false)

  const step: TourStep = TOUR_STEPS[index] ?? TOUR_STEPS[0]!
  const total = TOUR_STEPS.length
  const isLast = index === total - 1
  const isFirst = index === 0

  const measure = useCallback((): void => {
    const el = targetRef.current
    if (!el || !el.isConnected) {
      setBox(null)
      return
    }
    setBox(boxOf(el, step.pad ?? 8))
  }, [step.pad])

  // 切换步骤：按需切页，再定位目标元素（跨页渲染需要等几帧）
  useEffect(() => {
    if (step.page && useNavigationStore.getState().page !== step.page) {
      navigate(step.page)
    }
    targetRef.current = null
    setBox(null)
    setFallback(false)
    if (step.centered || !step.selectors) return

    let frame = 0
    let tries = 0
    const locate = (): void => {
      const el = findTarget(step.selectors!)
      if (el) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        targetRef.current = el
        setBox(boxOf(el, step.pad ?? 8))
        return
      }
      if (tries++ < 45) {
        frame = requestAnimationFrame(locate)
      } else {
        setFallback(true)
      }
    }
    frame = requestAnimationFrame(locate)
    return () => cancelAnimationFrame(frame)
  }, [index, navigate, step])

  useEffect(() => {
    const onResize = (): void => {
      setViewport({ w: window.innerWidth, h: window.innerHeight })
      measure()
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [measure])

  useEffect(() => {
    if (!cardRef.current) return
    setCardHeight(cardRef.current.offsetHeight)
  }, [index, box])

  const close = useCallback((): void => {
    if (closingRef.current) return
    closingRef.current = true
    finishTour()
    const entry = entryPageRef.current
    if (useNavigationStore.getState().page !== entry) navigate(entry)
    onClose()
  }, [finishTour, navigate, onClose])

  const next = useCallback((): void => {
    if (isLast) {
      close()
      return
    }
    setIndex((current) => Math.min(current + 1, total - 1))
  }, [close, isLast, total])

  const prev = useCallback((): void => {
    setIndex((current) => Math.max(current - 1, 0))
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
        event.preventDefault()
        next()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        prev()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close, next, prev])

  const cardWidth = useMemo(() => {
    return Math.round(clamp(viewport.w - EDGE * 2, CARD_MIN_W, CARD_MAX_W))
  }, [viewport.w])

  const anchored = box !== null && !step.centered
  const waiting = !step.centered && Boolean(step.selectors) && box === null && !fallback

  const layout = useMemo(() => {
    if (!anchored || !box) return null
    const height = cardHeight || 260
    const left = clamp(
      box.x + box.w / 2 - cardWidth / 2,
      EDGE,
      Math.max(EDGE, viewport.w - cardWidth - EDGE)
    )
    const belowTop = box.y + box.h + GAP
    const belowSpace = viewport.h - belowTop - EDGE
    const aboveSpace = box.y - GAP - EDGE
    const enough = Math.min(height, 220)

    if (belowSpace >= enough) {
      return { left: Math.round(left), top: Math.round(belowTop), maxHeight: Math.max(160, belowSpace) }
    }
    if (aboveSpace >= enough) {
      return {
        left: Math.round(left),
        top: Math.round(Math.max(EDGE, box.y - GAP - Math.min(height, aboveSpace))),
        maxHeight: Math.max(160, aboveSpace)
      }
    }
    // 上下都放不下：选空间更大的一侧，卡片内部滚动
    if (belowSpace >= aboveSpace) {
      return {
        left: Math.round(left),
        top: Math.round(belowTop),
        maxHeight: Math.max(140, viewport.h - belowTop - EDGE)
      }
    }
    return {
      left: Math.round(left),
      top: EDGE,
      maxHeight: Math.max(140, box.y - GAP - EDGE)
    }
  }, [anchored, box, cardHeight, cardWidth, viewport.h, viewport.w])

  const spotlight = useMemo(() => {
    if (!anchored || !box) return null
    return {
      left: Math.round(box.x),
      top: Math.round(box.y),
      width: Math.round(box.w),
      height: Math.round(box.h)
    }
  }, [anchored, box])

  return (
    <div
      className={`ob-layer ${anchored ? 'is-anchored' : 'is-dim'} ${waiting ? 'is-waiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      aria-describedby="ob-body"
    >
      {spotlight && <div className="ob-spotlight" style={spotlight} aria-hidden="true" />}

      <div
        ref={cardRef}
        className={`ob-card ${anchored ? 'is-anchored' : ''} ${waiting ? 'is-pending' : ''}`}
        style={
          anchored && layout
            ? { left: layout.left, top: layout.top, width: cardWidth, maxHeight: layout.maxHeight }
            : { width: cardWidth }
        }
      >
        <div className="ob-progress" aria-hidden="true">
          <span style={{ width: `${((index + 1) / total) * 100}%` }} />
        </div>

        <div className="ob-head">
          <span className="ob-badge">
            <Icon name={step.icon} size={14} />
            {step.group}
          </span>
          <span className="ob-count">
            {index + 1} / {total}
          </span>
          <button type="button" className="ob-close" onClick={close} aria-label="退出教程">
            <Icon name="close" size={14} />
          </button>
        </div>

        <h2 id="ob-title" className="ob-title">
          {step.title}
        </h2>
        <p id="ob-body" className="ob-body">
          {step.body}
        </p>

        {step.bullets && (
          <ul className="ob-bullets">
            {step.bullets.map((line) => (
              <li key={line}>
                <span className="ob-dot" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}

        {step.tip && <p className="ob-tip">{step.tip}</p>}

        <div className="ob-actions">
          <button type="button" className="ob-skip" onClick={close}>
            {isLast ? '结束' : '跳过教程'}
          </button>
          <div className="ob-nav">
            {!isFirst && (
              <button type="button" className="ob-btn ob-btn-ghost" onClick={prev}>
                上一步
              </button>
            )}
            <button type="button" className="ob-btn ob-btn-primary" onClick={next}>
              {isFirst ? '开始上手' : isLast ? '开始使用' : '下一步'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
