import { stripSchedulePhrases } from '@shared/parse/local-parser'
import { normalizeExpression } from '@shared/time-kit'

export type NebulaIntent =
  | { readonly kind: 'empty' }
  | { readonly kind: 'planet'; readonly title: string; readonly startAt: number; readonly endAt: number }
  | { readonly kind: 'satellite'; readonly title: string }

const MAX_TITLE = 40
const DEFAULT_PLANET_MS = 60 * 60_000
const CHORE_PREFIX = /^(?:记得|别忘了|别忘记|不要忘了|提醒我|要|得|顺便)\s*/
const TRAILING_PUNCT = /[，,。.!！?？~～\s]+$/

function tidy(text: string): string {
  return text.replace(TRAILING_PUNCT, '').trim().slice(0, MAX_TITLE)
}

/**
 * A sentence with a concrete clock time becomes a planet (a real schedule event);
 * anything else is a loose chore that becomes a satellite of the next planet.
 */
export function classifyNebulaInput(raw: string, now: number): NebulaIntent {
  const text = raw.trim()
  if (!text) return { kind: 'empty' }

  const parsed = normalizeExpression(text, now)
  if (parsed.timeFound && parsed.startAt !== undefined && !parsed.isDeadline) {
    const startAt = parsed.startAt
    const endAt = parsed.endAt !== undefined && parsed.endAt > startAt ? parsed.endAt : startAt + DEFAULT_PLANET_MS
    const stripped = tidy(stripSchedulePhrases(text).replace(CHORE_PREFIX, ''))
    return { kind: 'planet', title: stripped || tidy(text), startAt, endAt }
  }

  const chore = tidy(text.replace(CHORE_PREFIX, ''))
  return { kind: 'satellite', title: chore || tidy(text) }
}

export const VOICE_SAMPLES: readonly string[] = [
  '下午三点半去图书馆借书',
  '记得买水',
  '晚上八点和小林视频',
  '顺便把实验报告的图表补完'
]

export const SCREENSHOT_SAMPLES: readonly string[] = [
  '明天上午十点 教务处交选课确认单',
  '带上学生证',
  '下午四点 社团例会 活动中心 302'
]
