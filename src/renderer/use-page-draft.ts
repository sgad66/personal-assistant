import { createContext, useContext, useLayoutEffect, useState, type MutableRefObject } from 'react'

// Only the regular page's text draft survives a temporary switch to focus.
// No disk storage, attachments or cross-page sharing.
export const PageDraft = createContext<MutableRefObject<string> | null>(null)

export function usePageDraft() {
  const draft = useContext(PageDraft)
  const [text, setText] = useState(() => draft?.current ?? '')
  useLayoutEffect(() => {
    if (draft) draft.current = text
  }, [draft, text])
  return [text, setText] as const
}
