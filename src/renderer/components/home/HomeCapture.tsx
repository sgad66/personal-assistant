import React, { useEffect, useId, useRef, useState } from 'react'
import QuickCapture from './QuickCapture'

export default function HomeCapture({ docked, pixel, onMore }: {
  readonly docked: boolean
  readonly pixel: boolean
  readonly onMore: () => void
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  const contentId = useId()
  const content = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (docked && expanded) content.current?.querySelector<HTMLInputElement>('input:not([type])')?.focus()
  }, [docked, expanded])

  return (
    <div className={docked ? 'home-capture is-docked' : 'home-capture'} onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !docked || !expanded) return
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
          <span aria-hidden="true">▶</span>
        </button>
      )}
      <div id={contentId} ref={content} className={pixel ? 'home-capture-content' : 'home-capture-content zen-capture'}
        hidden={docked && !expanded}>
        <QuickCapture onMore={onMore} />
      </div>
    </div>
  )
}
