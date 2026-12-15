import React, { useLayoutEffect, useRef, useState } from 'react'
import Icon, { type IconName } from '../Icon'

type Box = Pick<React.CSSProperties, 'width' | 'height' | 'left' | 'top'>

export function findTarget(selectors: readonly string[], scope: ParentNode = document): HTMLElement | undefined {
  for (const selector of selectors) {
    for (const target of scope.querySelectorAll<HTMLElement>(selector)) {
      if (target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && target.getClientRects().length) return target
    }
  }
  return undefined
}

// 左侧导航和顶部导航共用教程。先留出高亮区，再在较宽的一侧安放说明。
function layoutFor(target: DOMRect, cardHeight: number): { card: React.CSSProperties; spotlight: Box } | undefined {
  const width = window.innerWidth
  const height = window.innerHeight
  // The floating timer is only 154px high.
  const compact = height <= 260
  const EDGE = compact ? 5 : 12
  const GAP = compact ? 5 : 16
  const PAD = compact ? 3 : 6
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
  if (space < (compact ? 80 : 138)) return undefined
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

export interface SpotlightStep {
  selectors: readonly string[]
  title: string
  body: string
  icon?: IconName
  tip?: string
}

interface Props {
  step: SpotlightStep
  index: number
  total: number
  prev: () => void
  next: () => void
  close: () => void
  returnToMore?: boolean
  scope?: ParentNode
  overview?: () => void
  contents?: () => void
}

export default function Spotlight({ step, index, total, prev, next, close, scope, overview, contents, returnToMore }: Props) {
  const isLast = index === total - 1
  const [layout, setLayout] = useState<ReturnType<typeof layoutFor> | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    titleRef.current?.focus({ preventScroll: true })
    card.querySelector('.ob-copy')?.scrollTo(0, 0)
    let frame = 0
    let tries = 0
    let observedTarget: HTMLElement | undefined
    let preceding: Element | null = null
    const scrolls = new Map<HTMLElement, ScrollToOptions>()
    const measure = (): void => {
      cancelAnimationFrame(frame)
      const target = findTarget(step.selectors, scope)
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
        if (preceding) observer.unobserve(preceding)
        observer.observe(target)
        observedTarget = target
        // Loading a header above the target can shift it without changing its size.
        preceding = target.previousElementSibling
        if (preceding) observer.observe(preceding)
        // A page guide must leave nested panels and the underlying page where the user left them.
        if (scope) {
          for (let el = target.parentElement; el; el = el.parentElement) {
            if (!scrolls.has(el) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) {
              scrolls.set(el, { top: el.scrollTop, left: el.scrollLeft, behavior: 'instant' })
            }
          }
        }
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
      scrolls.forEach((position, el) => el.scrollTo(position))
    }
  }, [scope, step])

  return (
    <div
      className={layout ? 'ob-layer' : 'ob-layer is-dim'}
      role={overview ? undefined : 'dialog'}
      aria-modal={overview ? undefined : true}
      aria-labelledby={overview ? undefined : 'ob-title'}
      aria-describedby={overview ? undefined : 'ob-body'}
    >
      {layout && <div className="ob-spotlight" style={layout.spotlight} aria-hidden="true" />}
      <div ref={cardRef} className="ob-card" style={layout === null ? { opacity: 0, pointerEvents: 'none' } : layout?.card}>
        <header className="ob-head">
          <Icon name={step.icon ?? 'target'} size={20} />
          <h2 ref={titleRef} id="ob-title" className="ob-title" tabIndex={-1}>{step.title}</h2>
          <span className="ob-count">{index + 1} / {total}</span>
          <button type="button" className="ob-close" onClick={close} aria-label={overview ? '关闭使用指南' : '退出教程'}>
            <Icon name="close" size={17} />
          </button>
        </header>
        <div key={step.title} className="ob-copy" aria-live="polite">
          <p id="ob-body">{step.body}</p>
          {step.tip && <p className="ob-tip">{step.tip}</p>}
        </div>
        <div className={contents ? "ob-actions ob-tour-actions" : "ob-actions"}>
          {overview ? <button type="button" className="ob-skip" onClick={overview}>文字说明</button>
            : returnToMore ? <button type="button" className="ob-skip" onClick={close}>返回更多</button>
            : (!isLast || contents) && <button type="button" className="ob-skip" onClick={close}>跳过教程</button>}
          {contents && <button type="button" className="ob-btn" onClick={contents}>章节目录</button>}
          {index > 0 && <button type="button" className="ob-btn" onClick={prev}>上一步</button>}
          <button type="button" className="ob-btn ob-btn-primary" onClick={next}>
            {isLast ? (overview ? '完成' : '开始使用') : '下一步'}
            <Icon name={isLast ? 'check' : 'arrowRight'} size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
