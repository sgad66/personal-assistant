import React, { useRef } from 'react'

export interface ImportPickerOptions {
  readonly onPick: (files: File[]) => void
  readonly onPickerFailed: () => void
}

export interface ImportPicker {
  readonly input: React.ReactNode
  readonly open: () => void
}

export function useImportPicker({ onPick, onPickerFailed }: ImportPickerOptions): ImportPicker {
  const inputRef = useRef<HTMLInputElement | null>(null)

  const open = (): void => {
    const input = inputRef.current
    if (!input) return onPickerFailed()
    // A cancelled picker is not a failure and fires no change event.
    try {
      if (input.showPicker) input.showPicker()
      else input.click()
    } catch {
      onPickerFailed()
    }
  }

  const input = (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept=".txt,.md,.csv,.ics,.json"
      style={{ display: 'none' }}
      onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        if (files.length) onPick(files)
        event.target.value = ''
      }}
    />
  )

  return { input, open }
}
