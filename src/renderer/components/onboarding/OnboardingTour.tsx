import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigationStore } from '../../stores/navigation-store'
import { TOUR_STEPS } from './onboarding-steps'
import Icon from '../Icon'

const EDGE = 12
const GAP = 16
const PAD = 6

type Box = Pick<React.CSSProperties, 'width' | 'height' | 'left' | 'top'>

function findTarget(selectors: readonly string[]): HTMLElement | undefined {
  for (const selector of selectors) {
    const target = document.querySelector<HTMLElement>(selector)
    if (target && target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return target
  }
  return undefined
}

// 左侧导航和顶部导航共用教程。先留出高亮区，再在较宽的一侧安放说明。
function layoutFor(target: DOMRect, cardHeight: number): { card: React.CSSProperties; spotlight: Box } | undefined {
  const width = window.innerWidth
  const height = window.innerHeight
  const maxWidth = Math.min(392, width - 2 * EDGE)
  const spotlight = {
    left: target.left - PAD,
    top: target.top - PAD,
    width: target.width + 2 * PAD,
    height: target.height + 2 * PAD
  }
  const above = target.top - PAD - GAP - EDGE
  const below = height - target.bottom - PAD - GAP - EDGE
  const right = width - target.right - PAD - GAP - EDGE
  const left = target.left - PAD - GAP - EDGE
  const side = Math.max(left, right)
  const fitsSide = side >= 240 && (target.left < 40 || Math.max(above, below) < cardHeight)
  if (fitsSide) {
    const cardWidth = Math.min(side, maxWidth)
    return {
      spotlight,
      card: {
        width: cardWidth,
        left: right > left ? target.right + PAD + GAP : target.left - PAD - GAP - cardWidth,
        top: Math.max(EDGE, Math.min(target.top + (target.height - cardHeight) / 2, height - EDGE - cardHeight))
      }
    }
  }

  const space = Math.max(above, below)
  if (space < 150) return undefined
  return {
    spotlight,
    card: {
      width: maxWidth,
      left: Math.max(EDGE, Math.min(target.left + (target.width - maxWidth) / 2, width - EDGE - maxWidth)),
      maxHeight: Math.min(height - EDGE * 2, space),
      ...(above > below ? { bottom: Math.max(EDGE, height - target.top + PAD + GAP) }
        : { top: Math.max(EDGE, target.bottom + PAD + GAP) })
    }
  }
}

interface OnboardingTourProps {
  readonly onClose: () => void
}

export default function OnboardingTour({ onClose }: OnboardingTourProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const [index, setIndex] = useState(0)
  const [layout, setLayout] = useState<ReturnType<typeof layoutFor> | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const entryPageRef = useRef(useNavigationStore.getState().page)
  const step = TOUR_STEPS[index]!
  const isLast = index === TOUR_STEPS.length - 1

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    if (useNavigationStore.getState().page !== step.page) navigate(step.page)
    titleRef.current?.focus({ preventScroll: true })
    let frame = 0
    let tries = 0
    let observedTarget: HTMLElement | undefined
    const measure = (): void => {
      cancelAnimationFrame(frame)
      const target = findTarget(step.selectors)
      if (!target) {
        // 切页后等组件挂载。入口隐藏时说明仍可居中阅读。
        if (tries++ < 20) {
          setLayout(null)
          frame = requestAnimationFrame(measure)
        } else {
          setLayout(undefined)
        }
        return
      }
      if (target !== observedTarget) {
        if (observedTarget) observer.unobserve(observedTarget)
        observer.observe(target)
        observedTarget = target
      }
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      let nextLayout = layoutFor(target.getBoundingClientRect(), card.offsetHeight)
      if (!nextLayout) {
        // 最小窗口中，输入框居中时两边都不够放说明。尽量把它移到滚动区域顶部。
        target.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
        nextLayout = layoutFor(target.getBoundingClientRect(), card.offsetHeight)
      }
      setLayout(nextLayout)
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(card)
    observer.observe(document.documentElement)
    measure()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [navigate, step])

  const close = useCallback((): void => {
    if (useNavigationStore.getState().page !== entryPageRef.current) navigate(entryPageRef.current)
    onClose()
  }, [navigate, onClose])

  const next = useCallback((): void => {
    if (isLast) close()
    else setIndex((current) => Math.min(current + 1, TOUR_STEPS.length - 1))
  }, [close, isLast])

  const prev = useCallback((): void => {
    setIndex((current) => Math.max(current - 1, 0))
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.defaultPrevented) return
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowLeft') prev()
      else if (event.key === 'ArrowRight' || (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement))) next()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close, next, prev])

  return (
    <div
      className={layout ? 'ob-layer' : 'ob-layer is-dim'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      aria-describedby="ob-body"
    >
      {layout && <div className="ob-spotlight" style={layout.spotlight} aria-hidden="true" />}
      <div ref={cardRef} className="ob-card" style={layout === null ? { opacity: 0, pointerEvents: 'none' } : layout?.card}>
        <header className="ob-head">
          <Icon name={step.icon} size={20} />
          <h2 ref={titleRef} id="ob-title" className="ob-title" tabIndex={-1}>{step.title}</h2>
          <span className="ob-count">{index + 1} / {TOUR_STEPS.length}</span>
          <button type="button" className="ob-close" onClick={close} aria-label="退出教程">
            <Icon name="close" size={17} />
          </button>
        </header>
        <div key={step.title} className="ob-copy" aria-live="polite">
          <p id="ob-body">{step.body}</p>
          <p className="ob-tip">{step.tip}</p>
        </div>
        <div className="ob-actions">
          {!isLast && <button type="button" className="ob-skip" onClick={close}>跳过教程</button>}
          {index > 0 && <button type="button" className="ob-btn" onClick={prev}>上一步</button>}
          <button type="button" className="ob-btn ob-btn-primary" onClick={next}>
            {isLast ? '开始使用' : '下一步'}
            <Icon name={isLast ? 'check' : 'arrowRight'} size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
