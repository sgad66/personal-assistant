import React, { useEffect, useId, useRef, useState } from 'react'
import QuickCapture from './QuickCapture'
import Icon from '../Icon'

export default function HomeCapture({ docked, pixel, onMore }: {
  readonly docked: boolean
  readonly pixel: boolean
  readonly onMore: () => void
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  const contentId = useId()
  const content = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!docked || !expanded) return
    content.current?.querySelector<HTMLInputElement>('input:not([type])')?.focus()
    const outside = (event: PointerEvent): void => {
      if (!wrapper.current?.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [docked, expanded])

  return (
    <div ref={wrapper} className={docked ? 'home-capture is-docked' : 'home-capture'} onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || !docked || !expanded) return
      event.preventDefault()
      setExpanded(false)
      toggle.current?.focus()
    }}>
      {docked && (
        <button
          ref={toggle}
          type="button"
          className={(pixel ? 'pixel-btn' : 'btn btn-outline') + ' home-capture-toggle'}
          title={expanded ? '收起输入框' : '展开输入框'}
          aria-label={expanded ? '收起输入框' : '展开输入框'}
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon name={expanded ? 'close' : 'pencil'} size={18} />
        </button>
      )}
      <div id={contentId} ref={content} className={pixel ? 'home-capture-content' : 'home-capture-content zen-capture'}
        hidden={docked && !expanded}>
        <QuickCapture onMore={onMore} active={!docked || expanded} />
      </div>
    </div>
  )
}
