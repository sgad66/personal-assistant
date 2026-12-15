import type { InputModality, IntentKind, PendingIntent } from '@shared/domain/types'
import { LIMITS } from '@shared/schemas'
import { detectEndTimeNeed, hasExplicitEndClue } from '@shared/conversation/end-time'
import { CLOCK_ONLY_SOURCE, EXTRACT_TIME_SOURCE } from '@shared/import/time-clues'
import {
  isDeadlineExpression,
  normalizeExpression,
  resolveDateOnlyFallback,
  resolveDeadlineAt,
  truncateToMinute
} from '@shared/time-kit'

export function buildCandidates(
  rawCandidates: readonly {
    sourceText?: string
    title?: string
    startExpression?: string
    endExpression?: string
    location?: string
    note?: string
  }[],
  description: string,
  modality: InputModality,
  ocrText: string | undefined,
  context: { readonly referenceTime: number },
  attachment: boolean,
  intentKind: IntentKind = 'schedule'
): PendingIntent[] {
  const source = rawCandidates.length > 0 ? rawCandidates : [{}]
  const items: PendingIntent[] = []
  for (const candidate of source) {
    const single = source.length === 1
    const localText = candidate.sourceText ?? (single ? description : '')
    const hasEndClue = attachment || hasExplicitEndClue(localText)
    const descNormalized = (!attachment || candidate.sourceText) && localText ? normalizeExpression(localText, context.referenceTime) : undefined
    const startExpression = candidate.startExpression ??
      (!attachment && single && !candidate.sourceText ? extractTimeFromDescription(description) : undefined)
    const trustedEndExpression =
      candidate.endExpression && (hasEndClue || !single) ? candidate.endExpression : undefined
    const normalized = startExpression
      ? normalizeExpression(
          trustedEndExpression && !startExpression.includes(trustedEndExpression)
            ? `${startExpression}到${trustedEndExpression}`
            : startExpression,
          context.referenceTime
        )
      : normalizeExpression(attachment ? '' : localText, context.referenceTime)

    let startAt = normalized.startAt
    let endAt = normalized.endAt
    let explicitEnd = normalized.explicitEnd
    let durationFound = normalized.durationFound

    if (startAt !== undefined && !explicitEnd && !durationFound && descNormalized) {
      if (descNormalized.explicitEnd && descNormalized.endAt !== undefined && descNormalized.endAt > startAt) {
        endAt = descNormalized.endAt
        explicitEnd = true
      } else if (descNormalized.durationFound && descNormalized.startAt !== undefined && descNormalized.endAt !== undefined) {
        const parsedDuration = descNormalized.endAt - descNormalized.startAt
        if (parsedDuration > 0) {
          endAt = startAt + parsedDuration
          durationFound = true
        }
      }
    }

    if (startAt === undefined && isDeadlineExpression(localText)) {
      if (startExpression && normalized.dateFound) {
        const retried = normalizeExpression(`${startExpression}前`, context.referenceTime)
        startAt = retried.startAt
        endAt = retried.endAt
      }
      if (startAt === undefined && descNormalized?.startAt !== undefined) {
        startAt = descNormalized.startAt
        endAt = descNormalized.endAt
      }
      if (startAt === undefined) {
        const fallback = resolveDateOnlyFallback(startExpression ?? localText, context.referenceTime, true)
        if (fallback) {
          startAt = fallback.startAt
          endAt = fallback.endAt
        }
      }
    }

    const needsTitle = single && intentKind === 'schedule' && !!candidate.sourceText && !candidate.title?.trim()
    const title =
      (candidate.title ?? '').trim().length > 0
        ? (candidate.title as string).trim()
        : needsTitle ? '待补充事项' : summarize(description)
    if (startAt === undefined && isDeadlineExpression(title)) {
      const fallback = resolveDateOnlyFallback(startExpression ?? title, context.referenceTime, true)
      if (fallback) {
        startAt = fallback.startAt
        endAt = fallback.endAt
      }
    }
    const isDeadlineOnly =
      !explicitEnd &&
      !durationFound &&
      (normalized.isDeadline === true ||
        (startExpression !== undefined && isDeadlineExpression(startExpression)) ||
        isDeadlineExpression(localText) ||
        isDeadlineExpression(title))
    const deadlineAt = isDeadlineOnly
      ? (normalized.deadlineAt ??
        (startExpression ? resolveDeadlineAt(startExpression, context.referenceTime) : undefined) ??
        resolveDeadlineAt(localText, context.referenceTime) ??
        resolveDeadlineAt(title, context.referenceTime) ??
        endAt ??
        startAt)
      : undefined
    const missingFields: string[] = []
    if (needsTitle) missingFields.push('title')
    if (startAt === undefined) {
      missingFields.push('startAt')
      missingFields.push('duration')
    } else if (
      intentKind === 'schedule' &&
      !attachment &&
      source.length === 1 &&
      !explicitEnd &&
      !durationFound &&
      !isDeadlineOnly &&
      detectEndTimeNeed(title, description).needed
    ) {
      missingFields.push('endAt')
      endAt = undefined
    }
    const resolvedNote =
      candidate.note?.trim() ||
      (source.length === 1 && !attachment && !(ocrText && candidate.sourceText)
        ? deriveFallbackDetail(description, ocrText, title) : undefined)
    if (intentKind === 'modify' && !explicitEnd && !durationFound) endAt = undefined
    items.push({
      title: title.slice(0, 50),
      ...(startAt !== undefined ? { startAt: truncateToMinute(startAt) } : {}),
      ...(endAt !== undefined ? { endAt: truncateToMinute(endAt) } : {}),
      ...(candidate.location ? { location: candidate.location.slice(0, 100) } : {}),
      ...(resolvedNote ? { note: resolvedNote.slice(0, LIMITS.noteChars) } : {}),
      ...(isDeadlineOnly && startAt !== undefined ? { isDeadlineOnly: true } : {}),
      ...(isDeadlineOnly && deadlineAt !== undefined ? { deadlineAt: truncateToMinute(deadlineAt) } : {}),
      sourceModality: modality,
      originalText: attachment ? [candidate.title, startExpression].filter(Boolean).join('，') : localText || [candidate.title, startExpression].filter(Boolean).join('，'),
      missingFields,
      confidence: startAt !== undefined ? 0.9 : 0.5
    })
  }

  return items
}

function extractTimeFromDescription(description: string): string | undefined {
  const match = new RegExp(EXTRACT_TIME_SOURCE).exec(description)
  if (match) return match[0]
  const clockOnly = new RegExp(CLOCK_ONLY_SOURCE).exec(description)
  return clockOnly?.[0]
}

export function summarize(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > 20 ? compact.slice(0, 20) : compact
}

const DETAIL_CUE_REGEX = /(?:议题|议程|要求|详情|详细内容|备注|内容|会议号|密码|链接|步骤|材料|注意事项|https?:\/\/)/i

function deriveFallbackDetail(description: string, ocrText: string | undefined, title: string): string | undefined {
  const trimmedDesc = description.trim()
  const descLines = trimmedDesc
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (descLines.length >= 2) {
    const rest = descLines.slice(1).join('\n')
    return (rest.length >= 4 ? rest : trimmedDesc).slice(0, LIMITS.noteChars)
  }
  const compactDesc = trimmedDesc.replace(/\s+/g, ' ')
  const cleanTitle = title.trim()
  if (
    DETAIL_CUE_REGEX.test(compactDesc) ||
    (compactDesc.length >= cleanTitle.length + 24 && compactDesc.length >= 36)
  ) {
    return trimmedDesc.slice(0, LIMITS.noteChars)
  }
  const trimmedOcr = ocrText?.trim()
  if (trimmedOcr && trimmedOcr.length > cleanTitle.length + 12) {
    return trimmedOcr.slice(0, LIMITS.noteChars)
  }
  return undefined
}
