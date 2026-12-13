import type { SourceEvidence } from '@shared/domain/types'
import type { OcrRegion } from '../providers/types'

/** Only highlight text present in the submitted source. Never turn a model's
 * paraphrase or a generated title into a purported quotation. */
export function sourceEvidence(
  text: string,
  label: string,
  item: { title: string; location?: string; originalText?: string },
  messageId?: string,
  regions?: readonly OcrRegion[]
): SourceEvidence {
  const terms = [item.title, item.location, item.originalText]
    .filter((term): term is string => !!term && term.length <= 100)
  const highlight = terms.find(term => text.includes(term)) ??
    item.title.split(/[\s，。、,：:（）()]+/).filter(term => term.length >= 2 && text.includes(term))
      .sort((a, b) => b.length - a.length)[0]
  const at = highlight ? text.indexOf(highlight) : 0
  const start = Math.max(0, at - 56, text.lastIndexOf('\n', at) + 1)
  const lineEnd = text.indexOf('\n', at + (highlight?.length ?? 0))
  const excerpt = text.slice(start, lineEnd === -1 ? start + 220 : Math.min(lineEnd, start + 220))
  const matched = highlight && regions?.find(region =>
    region.text.includes(highlight) || (region.text.length > 1 && highlight.includes(region.text)))
  return {
    label, excerpt,
    ...(messageId ? { messageId } : {}),
    ...(highlight ? { highlight } : {}),
    ...(matched ? { region: { left: matched.left, top: matched.top, right: matched.right, bottom: matched.bottom } } : {})
  }
}
