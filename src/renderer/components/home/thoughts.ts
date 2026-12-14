import { useEffect, useState } from 'react'

export interface Thought {
  readonly id: string
  readonly text: string
  readonly html?: string
  readonly updatedAt: number
}

export const THOUGHTS_STORAGE_KEY = 'pa-home-thoughts-v1'

export function useHomeThoughts() {
  const [items, setItems] = useState(readThoughts)
  useEffect(() => {
    const reload = (): void => setItems(readThoughts())
    window.addEventListener('pa:records', reload)
    return () => window.removeEventListener('pa:records', reload)
  }, [])
  return [items, setItems] as const
}

const FORMATTING_TAGS = new Set(['b', 'strong', 'u', 's', 'strike', 'br', 'div', 'p', 'ul', 'li'])

export function cleanThoughtHtml(html: string): string {
  const source = document.createElement('template')
  source.innerHTML = html
  const result = document.createElement('div')

  function copyChildren(from: Node, into: HTMLElement): void {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        into.append(node.textContent ?? '')
      } else if (node instanceof HTMLElement && FORMATTING_TAGS.has(node.localName)) {
        const element = document.createElement(node.localName)
        copyChildren(node, element)
        into.append(element)
      } else if (node instanceof HTMLElement && node.localName !== 'script' && node.localName !== 'style') {
        copyChildren(node, into)
      }
    }
  }

  copyChildren(source.content, result)
  return result.innerHTML
}

export function readThoughts(): readonly Thought[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(THOUGHTS_STORAGE_KEY) ?? '[]')
    if (Array.isArray(saved)) {
      return saved.filter((item): item is Thought =>
        item && typeof item.id === 'string' && typeof item.text === 'string' &&
        item.text.trim() !== '' && typeof item.updatedAt === 'number' && Number.isFinite(new Date(item.updatedAt).getTime())
      ).map((item) => ({
        ...item,
        html: typeof item.html === 'string' ? cleanThoughtHtml(item.html) : undefined
      }))
    }
  } catch {
    // Keep the panel usable if local storage is unavailable.
  }
  return []
}
