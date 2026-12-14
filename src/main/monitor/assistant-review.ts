import type { QualifiedMonitorCandidate } from '@shared/monitor/rules'
import { formatDateLabel, formatTime } from '@shared/time-kit'
import type { ResolvedChannel } from '../ai/provider-resolver'
import { monitorExcerpt } from '../connectors/monitor-excerpt'
import { MAX_REVIEW_ITEMS } from '../providers/monitor-model'
import type { ITextUnderstandingProvider } from '../providers/types'

type Review = NonNullable<ITextUnderstandingProvider['reviewDesktop']>

export function desktopReviewer(channel: ResolvedChannel) {
  if (channel.kind !== 'ready' || (channel.actualPresetId === 'local' && channel.model === 'local')) return
  const provider = channel.provider
  if (!('reviewDesktop' in provider) || !provider.reviewDesktop) return
  return { model: channel.model, review: provider.reviewDesktop.bind(provider) }
}

// Never pass the candidate itself, a screenshot, notes, OCR regions or chat history.
// Mask before clipping. Exclude possible credentials instead of asking the model about them.
function reviewTitle(title: string) {
  const text = monitorExcerpt(title, 50)
  if (!text || /[a-z]:[\\/]|\\\\/i.test(text)) return
  return text.replace(/^[^:\n]{0,16}(?:老师|同学|导师|教授|群聊|微信|发件人):\s*/, '').trim() || undefined
}

/** Undefined means failure. An empty array is a successful rejection of every item. */
export async function reviewDesktopTasks(candidates: readonly QualifiedMonitorCandidate[], review: Review) {
  const rows = candidates.slice(0, MAX_REVIEW_ITEMS).flatMap(candidate => {
    const title = reviewTitle(candidate.title)
    if (!title) return []
    const at = candidate.deadlineAt ?? candidate.startAt
    const time = (candidate.isDeadlineOnly ? '截止 ' : '') + formatDateLabel(at) + ' ' + formatTime(at)
    return [{ candidate, input: { title, time } }]
  })
  if (!rows.length) return []
  try {
    const keep = await review(rows.map(row => row.input))
    if (!Array.isArray(keep) || keep.some(index => !Number.isInteger(index) || index < 1 || index > rows.length)) return
    return rows.filter((_, i) => keep.includes(i + 1)).map(row => row.candidate)
  } catch {
    return undefined
  }
}

/** Keep the original wording in the inbox, without reintroducing rejected rows. */
export function reviewedInboxText(text: string, candidates: QualifiedMonitorCandidate[], selected: QualifiedMonitorCandidate[]) {
  if (selected.length === candidates.length) return text
  const rejected = candidates.filter(item => !selected.some(kept => kept.fingerprint === item.fingerprint))
  return text.split(/\r?\n/).filter((line, index) =>
    (index === 0 && /^(?:微信|QQ|钉钉|飞书|群聊|微信群聊|邮件|通知)[：:]\s*$/i.test(line)) ||
    (selected.some(item => line.includes(item.title)) && !rejected.some(item => line.includes(item.title)))
  ).join('\n')
}
