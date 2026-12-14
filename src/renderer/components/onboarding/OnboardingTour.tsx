import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigationStore } from '../../stores/navigation-store'
import { TOUR_STEPS } from './onboarding-steps'
import Spotlight from './Spotlight'

interface OnboardingTourProps {
  readonly onClose: () => void
}

export default function OnboardingTour({ onClose }: OnboardingTourProps): React.ReactElement {
  const navigate = useNavigationStore((state) => state.navigate)
  const [index, setIndex] = useState(0)
  const entryPageRef = useRef(useNavigationStore.getState().page)
  const step = TOUR_STEPS[index]!
  const isLast = index === TOUR_STEPS.length - 1

  useLayoutEffect(() => {
    if (useNavigationStore.getState().page !== step.page) navigate(step.page)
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

  return <Spotlight step={step} index={index} total={TOUR_STEPS.length} prev={prev} next={next} close={close}
    returnToMore={entryPageRef.current === 'more'} />
}
