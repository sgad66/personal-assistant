import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigationStore } from '../../stores/navigation-store'
import { TOUR_STEPS } from './onboarding-steps'
import Spotlight from './Spotlight'
import Icon from '../Icon'

interface OnboardingTourProps {
  readonly onClose: () => void
}

export default function OnboardingTour({ onClose }: OnboardingTourProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const [index, setIndex] = useState(0)
  const [showContents, setShowContents] = useState(true)
  const entryRef = useRef(useNavigationStore.getState())
  const contentsTitle = useRef<HTMLHeadingElement>(null)
  const step = TOUR_STEPS[index]!
  const isLast = index === TOUR_STEPS.length - 1

  useLayoutEffect(() => {
    if (showContents) contentsTitle.current?.focus()
    else if (useNavigationStore.getState().page !== step.page) navigate(step.page)
  }, [navigate, showContents, step])

  const close = useCallback((): void => {
    const { page, panel, history, weekTimelineRequest } = entryRef.current
    useNavigationStore.setState({ page, panel, history, weekTimelineRequest })
    onClose()
    if (page === 'more') requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-entry="tour"]')?.focus())
  }, [onClose])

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
      else if (showContents) return
      else if (event.key === 'ArrowLeft') prev()
      else if (event.key === 'ArrowRight' || (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement))) next()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close, next, prev, showContents])

  const returnToMore = entryRef.current.page === 'more'
  if (!showContents) {
    return <Spotlight step={step} index={index} total={TOUR_STEPS.length} prev={prev} next={next} close={close}
      contents={() => setShowContents(true)} returnToMore={returnToMore} />
  }

  const selectStep = (stepIndex: number): void => {
    setIndex(stepIndex)
    setShowContents(false)
  }

  return (
    <div className="ob-layer is-dim" role="dialog" aria-modal="true" aria-labelledby="ob-contents-title">
      <div className="ob-card ob-contents">
        <header className="ob-head">
          <Icon name="play" size={20} />
          <h2 ref={contentsTitle} id="ob-contents-title" className="ob-title" tabIndex={-1}>新手教程</h2>
        </header>
        <div className="ob-copy">
          <p>从第一章开始，或选择想了解的功能。跳过后可在「更多 → 新手教程」随时回看。</p>
          <ul className="ob-chapters" aria-label="教程章节">
            {TOUR_STEPS.map((chapter, chapterIndex) => (
              <li key={chapter.title}>
                <button className="ob-btn" type="button" onClick={() => selectStep(chapterIndex)}>
                  <Icon name={chapter.icon} size={16} />{chapter.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="ob-actions">
          <button className="ob-skip" type="button" onClick={close}>{returnToMore ? '返回更多' : '跳过教程'}</button>
          <button className="ob-btn ob-btn-primary" type="button" onClick={() => selectStep(0)}>开始教程</button>
        </div>
      </div>
    </div>
  )
}
