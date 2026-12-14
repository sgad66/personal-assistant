import type { PendingIntent, ScheduleEvent } from '@shared/domain/types'
import { DAY_MS, MINUTE_MS } from '@shared/time-kit'
import { atClock, dateKey, normalizeClock } from '@shared/care/schedule'
import { stripSchedulePhrases } from '@shared/parse/local-parser'
import { isFileListRow } from './file-list'

export const DEFAULT_CHECKIN_TIMES = ['10:00', '14:00', '20:00'] as const
export const CHECKIN_GRACE_MS = 90 * MINUTE_MS
export const AUTO_SCHEDULE_MIN_CONFIDENCE = 0.65
export const AUTO_SCHEDULE_HORIZON_MS = 60 * DAY_MS

export interface DesktopMonitorSettings {
  readonly screenWatchEnabled: boolean
  readonly intervalMinutes: number
  readonly autoSchedule: boolean
  readonly assistantReview: boolean
  readonly checkinEnabled: boolean
  readonly checkinTimes: readonly string[]
}

export interface MonitorActivityItem {
  readonly id: string
  readonly at: number
  readonly kind: 'auto_scheduled' | 'detected' | 'checkin' | 'scan_info'
  readonly summary: string
  readonly eventId?: string
  readonly screenshotId?: string
}

export interface DesktopMonitorState {
  readonly lastScanAt?: number
  readonly lastImageHash?: string
  readonly lastTextHash?: string
  readonly lastTextHashAt?: number
  readonly lastScanSummary?: string
  readonly lastStatus: 'idle' | 'watching' | 'need_vision' | 'error'
  readonly lastCheckinAt?: number
  readonly sentCheckinSlots: readonly string[]
  readonly scheduledFingerprints: readonly string[]
  readonly recentLogs: readonly MonitorActivityItem[]
}

export const DEFAULT_MONITOR_SETTINGS: DesktopMonitorSettings = {
  screenWatchEnabled: true,
  intervalMinutes: 20,
  autoSchedule: true,
  assistantReview: true,
  checkinEnabled: true,
  checkinTimes: [...DEFAULT_CHECKIN_TIMES]
}

export function createMonitorState(): DesktopMonitorState {
  return {
    lastStatus: 'idle',
    sentCheckinSlots: [],
    scheduledFingerprints: [],
    recentLogs: []
  }
}

export function normalizeMonitorSettings(
  raw: Partial<DesktopMonitorSettings> | undefined
): DesktopMonitorSettings {
  const intervalRaw =
    typeof raw?.intervalMinutes === 'number'
      ? Math.round(raw.intervalMinutes)
      : DEFAULT_MONITOR_SETTINGS.intervalMinutes
  const intervalMinutes = Math.min(
    60,
    Math.max(1, Number.isFinite(intervalRaw) ? intervalRaw : DEFAULT_MONITOR_SETTINGS.intervalMinutes)
  )

  const rawTimes = Array.isArray(raw?.checkinTimes) ? raw.checkinTimes : DEFAULT_CHECKIN_TIMES
  const normalizedTimes = Array.from(
    new Set(
      rawTimes
        .map((item) => normalizeClock(item, ''))
        .filter((item) => item.length === 5)
    )
  ).sort()

  return {
    screenWatchEnabled: raw?.screenWatchEnabled !== false,
    intervalMinutes,
    autoSchedule: raw?.autoSchedule !== false,
    assistantReview: raw?.assistantReview !== false,
    checkinEnabled: raw?.checkinEnabled !== false,
    checkinTimes: normalizedTimes.length > 0 ? normalizedTimes : [...DEFAULT_CHECKIN_TIMES]
  }
}

export function slotKeyOf(now: number, clock: string): string {
  return `${dateKey(now)}@${clock}`
}

/**
 * Returns the first check-in clock ("10:00" | "14:00" | "20:00" ...) that is currently due
 * (within [clock, clock + 90min)) and has not yet fired today.
 */
export function dueCheckinSlot(
  settings: DesktopMonitorSettings,
  state: DesktopMonitorState,
  now: number
): string | undefined {
  if (!settings.checkinEnabled) return undefined
  for (const slot of settings.checkinTimes) {
    const key = slotKeyOf(now, slot)
    if (state.sentCheckinSlots.includes(key)) continue
    const targetAt = atClock(now, slot)
    if (now >= targetAt && now < targetAt + CHECKIN_GRACE_MS) {
      return slot
    }
  }
  return undefined
}

export function nextCheckinSlot(
  settings: DesktopMonitorSettings,
  state: DesktopMonitorState,
  now: number
): { slot: string; at: number } | undefined {
  if (!settings.checkinEnabled || settings.checkinTimes.length === 0) return undefined
  const candidates: Array<{ slot: string; at: number }> = []
  for (let offset = 0; offset <= 1; offset += 1) {
    const dayTs = now + offset * DAY_MS
    for (const slot of settings.checkinTimes) {
      const at = atClock(dayTs, slot)
      const key = slotKeyOf(dayTs, slot)
      if (at > now && !state.sentCheckinSlots.includes(key)) {
        candidates.push({ slot, at })
      }
    }
  }
  return candidates.sort((a, b) => a.at - b.at)[0]
}

export function checkinPeriodLabel(slot: string): string {
  const hour = Number.parseInt(slot.split(':')[0] ?? '10', 10)
  if (hour < 12) return '上午'
  if (hour < 18) return '下午'
  return '晚上'
}

export function normalizeEventKey(title: string, startAt: number): string {
  const compact = title
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
  const bucket = Math.round(startAt / (30 * MINUTE_MS))
  return `${compact}@${bucket}`
}

export interface QualifiedMonitorCandidate {
  readonly title: string
  readonly startAt: number
  readonly endAt: number
  readonly location?: string
  readonly note?: string
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly confidence: number
  readonly fingerprint: string
}

/**
 * Filters parsed desktop OCR intents down to concrete, future, high-confidence,
 * non-duplicate schedule events safe for automatic scheduling.
 */
export function filterAutoScheduleCandidates(
  candidates: readonly PendingIntent[],
  existingEvents: readonly ScheduleEvent[],
  scheduledFingerprints: readonly string[],
  now: number
): QualifiedMonitorCandidate[] {
  const existingKeys = new Set<string>(scheduledFingerprints)
  for (const event of existingEvents) {
    if (event.status !== 'active') continue
    existingKeys.add(normalizeEventKey(event.title, event.startAt))
  }

  const results: QualifiedMonitorCandidate[] = []
  for (const candidate of candidates) {
    const title = candidate.title.trim()
    if (title.length < 2 || isFileListRow(title) || isFileListRow(candidate.originalText)) continue
    if (candidate.startAt === undefined) continue
    if (!Number.isFinite(candidate.confidence) || candidate.confidence < AUTO_SCHEDULE_MIN_CONFIDENCE) continue
    if (!stripSchedulePhrases(title.normalize('NFKC'))) continue
    const startAt = candidate.startAt
    if (startAt <= now - 5 * MINUTE_MS || startAt > now + AUTO_SCHEDULE_HORIZON_MS) continue
    const endAt = candidate.endAt !== undefined && candidate.endAt > startAt
      ? candidate.endAt
      : startAt + 60 * MINUTE_MS
    const fingerprint = normalizeEventKey(title, startAt)
    if (existingKeys.has(fingerprint)) continue
    existingKeys.add(fingerprint)
    results.push({
      title,
      startAt,
      endAt,
      ...(candidate.location?.trim() ? { location: candidate.location.trim() } : {}),
      ...(candidate.note?.trim() ? { note: candidate.note.trim() } : {}),
      ...(candidate.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
      ...(candidate.deadlineAt !== undefined ? { deadlineAt: candidate.deadlineAt } : {}),
      confidence: candidate.confidence,
      fingerprint
    })
  }
  return results
}
