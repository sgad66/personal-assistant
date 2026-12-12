import React from 'react'

export default function Toggle({
  on,
  label,
  disabled,
  onClick
}: {
  readonly on: boolean
  readonly label: string
  readonly disabled?: boolean
  readonly onClick: () => void
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`switch ${on ? 'is-on' : ''}`}
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <span />
    </button>
  )
}
