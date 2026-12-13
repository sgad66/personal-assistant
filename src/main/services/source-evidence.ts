import type { SourceEvidence } from '@shared/domain/types'
import type { OcrRegion } from '../providers/types'

/** Only highlight text present in the submitted source. Never turn a model's
 * paraphrase or a generated title into a purported quotation. */
export function sourceEvidence(
  text: string,
  label: string,
  item: { title: string; location?: string; originalText?: string },
  messageId?: string,
  regions?: readonly OcrRegion[],
  occurrence = 0
): SourceEvidence {
  const terms = [item.title, item.location, item.originalText]
    .filter((term): term is string => !!term && term.length <= 100)
  const highlight = terms.find(term => text.includes(term)) ??
    item.title.split(/[\s，。、,：:（）()]+/).filter(term => term.length >= 2 && text.includes(term))
      .sort((a, b) => b.length - a.length)[0]
  let at = highlight ? text.indexOf(highlight) : 0
  for (let i = 0; highlight && i < occurrence; i++) {
    const next = text.indexOf(highlight, at + highlight.length)
    if (next < 0) break
    at = next
  }
  const start = Math.max(0, at - 56, text.lastIndexOf('\n', at) + 1)
  const lineEnd = text.indexOf('\n', at + (highlight?.length ?? 0))
  const excerpt = text.slice(start, lineEnd === -1 ? start + 220 : Math.min(lineEnd, start + 220))
  const matches = highlight ? regions?.filter(region => region.text.includes(highlight))
    .sort((a, b) => a.top - b.top || a.left - b.left) : undefined
  const matched = matches?.[occurrence] ?? (occurrence === 0 && highlight
    ? regions?.find(region => region.text.length > 1 && highlight.includes(region.text)) : undefined)
  return {
    label, excerpt,
    ...(messageId ? { messageId } : {}),
    ...(highlight ? { highlight } : {}),
    ...(matched ? { region: { left: matched.left, top: matched.top, right: matched.right, bottom: matched.bottom } } : {})
  }
}
