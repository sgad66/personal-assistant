import { localParse, stripSchedulePhrases } from '@shared/parse/local-parser'
import { LIMITS } from '@shared/schemas'
import {
  formatDateLabel,
  formatTime,
  isDeadlineExpression,
  normalizeExpression,
  resolveDeadlineAt
} from '@shared/time-kit'

export type UfoCaptureTarget = 'schedule' | 'todo' | 'note'

export interface UfoCaptureDraft {
  readonly kind: UfoCaptureTarget
  readonly title: string
  readonly startAt?: number
  readonly endAt?: number
  readonly isDeadlineOnly?: boolean
  readonly deadlineAt?: number
  readonly timeLabel?: string
  readonly location?: string
  readonly note?: string
  readonly rawText: string
  readonly tags: readonly string[]
  readonly isImage?: boolean
}

const HOUR_MS = 60 * 60 * 1000
const NOTE_TAIL_PATTERN =
  /[，,;；\s]*(别忘了[^，,;；。！？\n]*|别忘[^，,;；。！？\n]*|记得带[^，,;；。！？\n]*|不要忘[^，,;；。！？\n]*|(?:备注|注意)\s*[:：]\s*[^。！？\n]*)/
const LOCATION_ANCHOR_PATTERN =
  /(?:地点|位置)\s*[:：]?\s*([^\s，,。；;！!]{2,18})|(?:在|去|到)?(老地方|楼下|家里|公司|食堂|图书馆)|(?:在|去|到)\s*([\u4e00-\u9fa5A-Za-z0-9]{2,14}(?:会议室|办公室|大厅|中心|医院|学校|公司|餐厅|火锅店|咖啡厅|电影院|酒店|广场|站|机场|门店|教室))/
const TODO_CUE_PATTERN =
  /(记得|别忘了|别忘|买|拿|取|寄|交|提交|回复|整理|检查|预约|带|洗|充|打扫|付款|报销|待办|需要|准备)/

function cleanTitleText(text: string): string {
  return text
    .replace(/[，,。；;！!？?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function parseClipboardCapture(
  rawText: string,
  referenceTime = Date.now()
): UfoCaptureDraft {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim()
  if (!trimmed) {
    return {
      kind: 'note',
      title: '空内容',
      rawText: '',
      tags: ['灵感']
    }
  }

  let working = trimmed
  let note: string | undefined
  const noteMatch = NOTE_TAIL_PATTERN.exec(working)
  if (noteMatch?.[1]) {
    note = noteMatch[1].trim()
    working = (working.slice(0, noteMatch.index) + working.slice(noteMatch.index + noteMatch[0].length)).trim()
  }

  let location: string | undefined
  const locMatch = LOCATION_ANCHOR_PATTERN.exec(working)
  if (locMatch) {
    location = (locMatch[1] || locMatch[2] || locMatch[3] || '').trim() || undefined
  }

  const parsed = localParse(working || trimmed, referenceTime)
  const firstCandidate = parsed.candidates[0]
  if (!note) {
    if (firstCandidate?.note?.trim()) {
      note = firstCandidate.note.trim().slice(0, LIMITS.noteChars)
    } else {
      const nonEmptyLines = trimmed
        .split(/\n+/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
      if (nonEmptyLines.length >= 2) {
        note = nonEmptyLines.slice(1).join('\n').slice(0, LIMITS.noteChars)
      }
    }
  }
  if (!location && firstCandidate?.location) {
    location = firstCandidate.location
  }

  let startAt: number | undefined
  let endAt: number | undefined
  let isDeadlineOnly = false
  let deadlineAt: number | undefined
  if (parsed.intentKind === 'schedule' && firstCandidate?.startExpression) {
    const normalized = normalizeExpression(firstCandidate.startExpression, referenceTime)
    if (normalized.startAt !== undefined) {
      startAt = normalized.startAt
      endAt = normalized.endAt && normalized.endAt > normalized.startAt
        ? normalized.endAt
        : normalized.startAt + HOUR_MS
      if (!normalized.explicitEnd && !normalized.durationFound && (normalized.isDeadline || isDeadlineExpression(trimmed))) {
        isDeadlineOnly = true
        deadlineAt = normalized.deadlineAt ?? resolveDeadlineAt(trimmed, referenceTime) ?? endAt
      }
    }
  } else if (parsed.intentKind === 'goal' && parsed.goals?.[0]) {
    const goal = parsed.goals[0]
    const base = new Date(referenceTime)
    base.setHours(goal.hour ?? 9, goal.minute ?? 0, 0, 0)
    if (base.getTime() <= referenceTime) {
      base.setDate(base.getDate() + 1)
    }
    startAt = base.getTime()
    endAt = startAt + HOUR_MS
  }

  const timeLabel =
    startAt !== undefined
      ? `${formatDateLabel(startAt)} ${formatTime(startAt)}${endAt ? `–${formatTime(endAt)}` : ''}`
      : undefined

  let kind: UfoCaptureTarget
  if (startAt !== undefined) {
    kind = 'schedule'
  } else if (TODO_CUE_PATTERN.test(trimmed) && trimmed.length <= 100) {
    kind = 'todo'
  } else {
    kind = 'note'
  }

  let titleSource = working || trimmed
  if (location) {
    titleSource = titleSource
      .replace(new RegExp(`(?:地点|位置)\\s*[:：]?\\s*${escapeRegExp(location)}`), ' ')
      .replace(new RegExp(`(?:在|去|到)?${escapeRegExp(location)}`), ' ')
  }
  const stripped = stripSchedulePhrases(titleSource)
  const cleanedTitle = cleanTitleText(stripped)
  const fallbackTitle = cleanTitleText(firstCandidate?.title || working || trimmed).slice(0, 36)
  const title = (cleanedTitle.length >= 2 ? cleanedTitle : fallbackTitle).slice(0, 40)

  const tags: string[] = [kind === 'schedule' ? '日程' : kind === 'todo' ? '待办' : '焦点暗房']
  if (timeLabel) tags.push(timeLabel)
  if (location) tags.push(location)

  return {
    kind,
    title: title || trimmed.slice(0, 32),
    ...(startAt !== undefined ? { startAt } : {}),
    ...(endAt !== undefined ? { endAt } : {}),
    ...(isDeadlineOnly ? { isDeadlineOnly: true } : {}),
    ...(deadlineAt !== undefined ? { deadlineAt } : {}),
    ...(timeLabel ? { timeLabel } : {}),
    ...(location ? { location } : {}),
    ...(note ? { note } : {}),
    rawText: trimmed,
    tags
  }
}
