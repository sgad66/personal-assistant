import { stripSchedulePhrases } from '@shared/parse/local-parser'
import { normalizeExpression } from '@shared/time-kit'
import {
  classifyCategory,
  computeOrbitGaps,
  MINUTE_MS,
  type PlanetCategory,
  type PlanetModel
} from './orbit-math'

export type NebulaIntent =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'planet'
      readonly title: string
      readonly startAt: number
      readonly endAt: number
      readonly category: PlanetCategory
      readonly satellites: readonly string[]
      readonly asteroids: readonly string[]
    }
  | { readonly kind: 'satellite'; readonly title: string }
  | {
      readonly kind: 'asteroid'
      readonly title: string
      readonly estimatedMinutes?: number
      readonly category: PlanetCategory
    }
  | { readonly kind: 'auto_schedule' }
  | { readonly kind: 'ask_ai'; readonly query: string }

export interface ClassifyOptions {
  readonly focusedPlanetKey?: string | null
  readonly preferKind?: 'asteroid' | 'satellite'
}

const MAX_TITLE = 40
const DEFAULT_PLANET_MS = 60 * 60_000
const CHORE_PREFIX = /^(?:记得|别忘了|别忘记|不要忘了|提醒我|要|得|顺便|还要|顺手|再)\s*/
const TRAILING_PUNCT = /[，,。.!！?？~～\s]+$/
const AUTO_SCHEDULE_PATTERN =
  /(见缝插针|塞进空[档闲时间]+|自动排程|安排小行星|排进空[档闲]|把小事.*(?:塞|排)|把待办.*(?:塞|排)|帮我.*空[档闲].*排)/
const ASK_AI_PATTERN =
  /(?:[?？]\s*$|^(?:帮我分析|帮我规划|帮我总结|查一下|搜索|对比|为什么|怎么|什么是|有什么安排|今天有什么|明天有什么))/

const ASTEROID_CLAUSE_PREFIX = /^(?:顺便|另外|今天还要|还要|再顺手|顺手)\s*/
const SATELLITE_CLAUSE_PREFIX =
  /^(?:提前(?:要|需要|记得)?|之前(?:要|需要|记得)?|先(?:要|去)?|需要(?:先)?|记得先|准备(?:一下)?|包括|步骤[：:]?|子任务[：:]?)\s*/
const DURATION_HINT_PATTERN = /(\d+(?:\.\d+)?|半)\s*(?:个)?\s*(?:小时|钟头)|(\d+)\s*分钟/

function tidy(text: string): string {
  return text.replace(TRAILING_PUNCT, '').trim().slice(0, MAX_TITLE)
}

function splitItems(raw: string): string[] {
  return raw
    .split(/[、,，;；]|(?:\s*(?:和|以及|并且|还有|再)\s*)|[和与](?=[^\d])/)
    .map((part) => tidy(part.replace(/^(?:要|去|先|把|给)\s*/, '')))
    .filter((part) => part.length > 0)
}

function extractDurationMinutes(text: string): number | undefined {
  const m = DURATION_HINT_PATTERN.exec(text)
  if (!m) return undefined
  if (m[1]) {
    const hours = m[1] === '半' ? 0.5 : Number(m[1])
    if (Number.isFinite(hours) && hours > 0) return Math.min(180, Math.max(10, Math.round(hours * 60)))
  }
  if (m[2]) {
    const mins = Number(m[2])
    if (Number.isFinite(mins) && mins > 0) return Math.min(180, Math.max(10, Math.round(mins)))
  }
  return undefined
}

function decomposeMultiBody(text: string): {
  mainClause: string
  satellites: string[]
  asteroids: string[]
} {
  const clauses = text
    .split(/[，,；;]+/)
    .map((part) => part.trim())
    .filter(Boolean)

  if (clauses.length <= 1) {
    return { mainClause: text, satellites: [], asteroids: [] }
  }

  const mainParts: string[] = []
  const satellites: string[] = []
  const asteroids: string[] = []
  let mode: 'main' | 'sat' | 'ast' = 'main'

  for (let i = 0; i < clauses.length; i += 1) {
    const clause = clauses[i]!
    if (i > 0 && ASTEROID_CLAUSE_PREFIX.test(clause)) {
      mode = 'ast'
      const body = clause.replace(ASTEROID_CLAUSE_PREFIX, '')
      asteroids.push(...splitItems(body))
      continue
    }
    if (i > 0 && SATELLITE_CLAUSE_PREFIX.test(clause)) {
      mode = 'sat'
      const body = clause.replace(SATELLITE_CLAUSE_PREFIX, '')
      satellites.push(...splitItems(body))
      continue
    }
    if (mode === 'sat') {
      satellites.push(...splitItems(clause))
    } else if (mode === 'ast') {
      asteroids.push(...splitItems(clause))
    } else {
      mainParts.push(clause)
    }
  }

  return {
    mainClause: mainParts.join('，') || clauses[0]!,
    satellites: [...new Set(satellites)].slice(0, 8),
    asteroids: [...new Set(asteroids)].slice(0, 8)
  }
}

/**
 * Classifies Nebula quick-bar input into:
 * - `auto_schedule`: fit peripheral asteroids into today's free orbit gaps
 * - `planet`: timed schedule event (+ optional inline satellites and asteroids)
 * - `satellite`: sub-task orbiting the focused/anchor planet
 * - `asteroid`: flexible loose task drifting in the outer asteroid belt
 * - `ask_ai`: open-ended query routed to the AI conversation page
 */
export function classifyNebulaInput(raw: string, now: number, opts?: ClassifyOptions): NebulaIntent {
  const text = raw.trim()
  if (!text) return { kind: 'empty' }

  if (AUTO_SCHEDULE_PATTERN.test(text)) {
    return { kind: 'auto_schedule' }
  }

  const { mainClause, satellites, asteroids } = decomposeMultiBody(text)
  const parsed = normalizeExpression(mainClause, now) ?? normalizeExpression(text, now)

  if (parsed.timeFound && parsed.startAt !== undefined && !parsed.isDeadline) {
    const startAt = parsed.startAt
    const endAt = parsed.endAt !== undefined && parsed.endAt > startAt ? parsed.endAt : startAt + DEFAULT_PLANET_MS
    const stripped = tidy(stripSchedulePhrases(mainClause).replace(CHORE_PREFIX, ''))
    const title = stripped || tidy(mainClause)
    return {
      kind: 'planet',
      title,
      startAt,
      endAt,
      category: classifyCategory(title),
      satellites,
      asteroids
    }
  }

  if (ASK_AI_PATTERN.test(text)) {
    return { kind: 'ask_ai', query: text }
  }

  const chore = tidy(text.replace(CHORE_PREFIX, '')) || tidy(text)
  const wantSatellite = opts?.preferKind === 'satellite' || (opts?.preferKind !== 'asteroid' && Boolean(opts?.focusedPlanetKey))
  if (wantSatellite) {
    return { kind: 'satellite', title: chore }
  }

  const estimatedMinutes = extractDurationMinutes(text)
  return {
    kind: 'asteroid',
    title: chore,
    category: classifyCategory(chore),
    ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {})
  }
}

// ---------------------------------------------------------------------------
// Asteroid auto-scheduling into orbit free gaps
// ---------------------------------------------------------------------------

export interface SchedulableAsteroid {
  readonly id: string
  readonly title: string
  readonly estimatedMinutes?: number
}

export interface PlannedAsteroidSlot {
  readonly asteroidId: string
  readonly title: string
  readonly startAt: number
  readonly endAt: number
}

export interface AutoSchedulePlan {
  readonly scheduled: readonly PlannedAsteroidSlot[]
  readonly unscheduled: readonly string[]
}

const DEFAULT_ASTEROID_MINUTES = 30
const MIN_FIT_MINUTES = 20
const BUFFER_MS = 5 * MINUTE_MS

export function planAsteroidAutoSchedule(
  asteroids: readonly SchedulableAsteroid[],
  planets: readonly PlanetModel[],
  dayStart: number,
  now: number,
  isToday: boolean
): AutoSchedulePlan {
  if (asteroids.length === 0) return { scheduled: [], unscheduled: [] }

  const gaps = computeOrbitGaps(planets, dayStart, now, isToday, MIN_FIT_MINUTES).map((gap) => ({
    cursor: gap.startAt,
    endAt: gap.endAt
  }))

  const scheduled: PlannedAsteroidSlot[] = []
  const unscheduled: string[] = []

  for (const ast of asteroids) {
    const desiredMins = Math.max(15, Math.min(120, ast.estimatedMinutes ?? DEFAULT_ASTEROID_MINUTES))
    const desiredMs = desiredMins * MINUTE_MS
    let placed = false

    for (const gap of gaps) {
      const availMs = gap.endAt - gap.cursor
      if (availMs >= desiredMs) {
        const startAt = gap.cursor
        const endAt = startAt + desiredMs
        scheduled.push({ asteroidId: ast.id, title: ast.title, startAt, endAt })
        gap.cursor = endAt + BUFFER_MS
        placed = true
        break
      }
      if (availMs >= MIN_FIT_MINUTES * MINUTE_MS) {
        const startAt = gap.cursor
        const endAt = gap.endAt
        scheduled.push({ asteroidId: ast.id, title: ast.title, startAt, endAt })
        gap.cursor = gap.endAt
        placed = true
        break
      }
    }

    if (!placed) {
      unscheduled.push(ast.title)
    }
  }

  return { scheduled, unscheduled }
}

export const NEBULA_QUICK_HINTS: readonly string[] = [
  '晚上9点打绝区零，提前更新补丁和领体力，顺便取个快递',
  '明天下午3点写产品方案，先整理数据、画原型',
  '把小行星见缝插针塞进今天空档',
  '记得喝水 20分钟'
]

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
