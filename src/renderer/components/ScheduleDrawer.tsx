import React, { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

interface ScheduleDrawerProps {
  readonly label: string
  readonly busy: boolean
  readonly onDismiss: () => void
  readonly onEscape?: () => void
  readonly children: React.ReactNode
}

/** A native modal keeps focus inside and covers the whole window, even on a scrolled page. */
export default function ScheduleDrawer({
  label, busy, onDismiss, onEscape = onDismiss, children
}: ScheduleDrawerProps): React.ReactElement {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOutside = useRef(false)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('.drawer-edit-form input')?.focus()
    return () => dialog.close()
  }, [])

  return createPortal(
    <dialog
      ref={ref}
      className="drawer-layer schedule-drawer"
      aria-label={label}
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onEscape()
      }}
      onPointerDown={(event) => { pressedOutside.current = event.target === event.currentTarget }}
      onClick={(event) => {
        if (!busy && pressedOutside.current && event.target === event.currentTarget) onDismiss()
        pressedOutside.current = false
      }}
    >
      {children}
    </dialog>,
    document.body
  )
}
