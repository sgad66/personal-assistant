import type { ScheduleEvent } from '@shared/domain/types'
import { DAY_MS } from '@shared/time-kit'

export type ScreenshotSource = 'monitor' | 'scan' | 'chat' | 'ufo'

export type ScreenshotDuplicateReason = 'exact_image' | 'same_content' | 'same_events'

export interface ScreenshotRecord {
  readonly screenshotId: string
  readonly fileName: string
  readonly mimeType: string
  readonly byteSize: number
  readonly imageHash: string
  readonly contentText: string
  readonly contentHash?: string
  readonly contentTokens: readonly string[]
  readonly source: ScreenshotSource
  readonly summary: string
  readonly eventIds: readonly string[]
  readonly createdAt: number
  readonly updatedAt: number
  readonly expiresAt: number
}

export interface ScreenshotRecordDto {
  readonly screenshotId: string
  readonly fileName: string
  readonly mimeType: string
  readonly byteSize: number
  readonly source: ScreenshotSource
  readonly summary: string
  readonly contentExcerpt: string
  readonly eventIds: readonly string[]
  readonly createdAt: number
  readonly expiresAt: number
}

export interface ScreenshotArchiveView {
  readonly items: readonly ScreenshotRecordDto[]
  readonly totalBytes: number
  readonly lastPrunedAt?: number
}

export interface ScreenshotPruneResult {
  readonly removedExpired: number
  readonly removedDuplicate: number
  readonly removedOrphanFiles: number
  readonly remaining: number
}

export const DEFAULT_MONITOR_UNLINKED_TTL_MS = 3 * DAY_MS
export const DEFAULT_CHAT_UNLINKED_TTL_MS = 7 * DAY_MS

const VOLATILE_STATUS_CLOCK_RE = /(?:^|\s)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?=\s|$)/g

export function canonicalizeScreenshotText(text: string): string {
  return text
    .toLowerCase()
    .replace(VOLATILE_STATUS_CLOCK_RE, ' ')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
}

export function extractDateTimeMarkers(text: string): string[] {
  const markers = new Set<string>()
  const patterns = [
    /\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g,
    /\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/g,
    /(?:^|[^\d])\d{1,2}[-/.]\d{1,2}(?=[^\d]|$)/g,
    /周[一二三四五六日天]|星期[一二三四五六日天]/g
  ]
  for (const re of patterns) {
    for (const match of text.matchAll(re)) {
      const clean = match[0].replace(/\s+/g, '').trim()
      if (clean) markers.add(clean)
    }
  }
  return Array.from(markers).sort()
}

export function extractScreenshotTokens(text: string): string[] {
  const tokens: string[] = []
  const seen = new Set<string>()
  const add = (tok: string): void => {
    if (tok.length < 2 || seen.has(tok)) return
    seen.add(tok)
    tokens.push(tok)
  }

  const ascii = text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []
  for (const word of ascii) {
    add(word)
    if (tokens.length >= 80) return tokens
  }

  const zhRuns = text.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  for (const run of zhRuns) {
    for (let i = 0; i <= run.length - 2; i += 1) {
      add(run.slice(i, i + 2))
      if (tokens.length >= 80) return tokens
    }
  }
  return tokens
}

export function tokenSimilarity(a: readonly string[], b: readonly string[]): {
  readonly jaccard: number
  readonly overlap: number
} {
  if (a.length === 0 || b.length === 0) return { jaccard: 0, overlap: 0 }
  const setA = new Set(a)
  const setB = new Set(b)
  let shared = 0
  for (const tok of setA) {
    if (setB.has(tok)) shared += 1
  }
  const union = setA.size + setB.size - shared
  const minSize = Math.min(setA.size, setB.size)
  return {
    jaccard: union > 0 ? shared / union : 0,
    overlap: minSize > 0 ? shared / minSize : 0
  }
}

export function classifyDuplicateScreenshot(
  incoming: Pick<ScreenshotRecord, 'imageHash' | 'contentText' | 'contentHash' | 'contentTokens' | 'eventIds'>,
  existing: Pick<ScreenshotRecord, 'imageHash' | 'contentText' | 'contentHash' | 'contentTokens' | 'eventIds'>
): ScreenshotDuplicateReason | false {
  if (incoming.imageHash && existing.imageHash && incoming.imageHash === existing.imageHash) {
    return 'exact_image'
  }

  if (
    incoming.eventIds.length > 0 &&
    existing.eventIds.length > 0 &&
    incoming.eventIds.length === existing.eventIds.length
  ) {
    const existingSet = new Set(existing.eventIds)
    if (incoming.eventIds.every((id) => existingSet.has(id))) {
      return 'same_events'
    }
  }

  const incomingCanon = canonicalizeScreenshotText(incoming.contentText)
  const existingCanon = canonicalizeScreenshotText(existing.contentText)

  if (
    incoming.contentHash &&
    existing.contentHash &&
    incomingCanon.length >= 8 &&
    existingCanon.length >= 8 &&
    incoming.contentHash === existing.contentHash
  ) {
    return 'same_content'
  }

  if (incoming.contentTokens.length >= 4 && existing.contentTokens.length >= 4) {
    const incomingDates = extractDateTimeMarkers(incoming.contentText)
    const existingDates = extractDateTimeMarkers(existing.contentText)
    if (
      incomingDates.length > 0 &&
      existingDates.length > 0 &&
      incomingDates.join('|') !== existingDates.join('|')
    ) {
      return false
    }
    const { jaccard, overlap } = tokenSimilarity(incoming.contentTokens, existing.contentTokens)
    if (jaccard >= 0.82 || (overlap >= 0.9 && jaccard >= 0.68)) {
      return 'same_content'
    }
  }

  return false
}

export function resolveScreenshotExpiry(
  record: Pick<ScreenshotRecord, 'eventIds' | 'expiresAt'>,
  events: readonly ScheduleEvent[],
  now: number
): { readonly expired: boolean; readonly nextExpiresAt: number } {
  if (record.eventIds.length > 0) {
    const linkedIds = new Set(record.eventIds)
    const activeLinked = events.filter(
      (event) => event.status === 'active' && linkedIds.has(event.eventId)
    )
    if (activeLinked.length === 0) {
      return { expired: true, nextExpiresAt: now }
    }
    const latestEnd = activeLinked.reduce((max, event) => Math.max(max, event.endAt), 0)
    return { expired: now >= latestEnd, nextExpiresAt: latestEnd }
  }
  return { expired: now >= record.expiresAt, nextExpiresAt: record.expiresAt }
}

export function defaultExpiryForSource(source: ScreenshotSource, now: number): number {
  const ttl = source === 'chat' || source === 'ufo' ? DEFAULT_CHAT_UNLINKED_TTL_MS : DEFAULT_MONITOR_UNLINKED_TTL_MS
  return now + ttl
}

export function toScreenshotDto(record: ScreenshotRecord): ScreenshotRecordDto {
  const compact = record.contentText.replace(/\s+/g, ' ').trim()
  const contentExcerpt = compact.length > 90 ? `${compact.slice(0, 90)}…` : compact
  return {
    screenshotId: record.screenshotId,
    fileName: record.fileName,
    mimeType: record.mimeType,
    byteSize: record.byteSize,
    source: record.source,
    summary: record.summary,
    contentExcerpt,
    eventIds: record.eventIds,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt
  }
}
