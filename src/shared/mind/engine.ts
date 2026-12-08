import { atClock, dateKey, normalizeClock } from '@shared/care/schedule'
import type { ConversationMessage, Goal, ScheduleEvent } from '@shared/domain/types'
import { DAY_MS, HOUR_MS, MINUTE_MS, formatDateLabel, formatTime, startOfDay } from '@shared/time-kit'
import type {
  CrystalCard,
  DistressTriggerReason,
  KickoffPack,
  MicroWinCategory,
  MicroWinEntry,
  MindFragment,
  MindFragmentKind,
  MindFragmentPolarity,
  MindOrbHue,
  MindSettings,
  MindState,
  RescueNote,
  SerendipitySpark
} from './types'

export const DEFAULT_MIND_SETTINGS: MindSettings = {
  serendipityEnabled: true,
  crystallizationEnabled: true,
  kickoffEnabled: true,
  kickoffTime: '21:30',
  microWinsEnabled: true
}

export const RESCUE_COOLDOWN_MS = 12 * HOUR_MS
export const KICKOFF_GRACE_MS = 180 * MINUTE_MS
export const SERENDIPITY_THRESHOLD = 0.22
export const CRYSTAL_THRESHOLD = 0.2

const MAX_TOKENS = 40

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'have',
  'will',
  'what',
  'when',
  'where',
  'http',
  'https',
  'www',
  'com',
  'org',
  'net',
  'html',
  '今天',
  '明天',
  '昨天',
  '一个',
  '这个',
  '那个',
  '我们',
  '自己',
  '可以',
  '需要',
  '觉得',
  '发现',
  '感觉',
  '还是',
  '然后',
  '已经',
  '因为',
  '所以',
  '如果',
  '但是',
  '不过',
  '就是',
  '怎么',
  '什么',
  '一下',
  '进行',
  '时候',
  '东西',
  '事情',
  '有点',
  '一些',
  '真的',
  '非常',
  '比较',
  '现在',
  '刚才'
])

const ERROR_PATTERN =
  /(error|exception|typeerror|referenceerror|syntaxerror|timeout|econn|stack|trace|bug|crash|404|500|502|503|报错|异常|出错|崩溃|卡住|卡死|失败|无法|打不开|连不上|不生效|挂了|阻塞)/i
const WIN_PATTERN =
  /(搞定|解决|修好|修复了|跑通|完成了|上线了|通过了|攻克|突破|ac了|好评|表扬|夸了|夸我|认可|称赞|点赞|晚霞|日落|夕阳|星空|好美|治愈|松了一口气)/i
const NEGATED_WIN_PATTERN =
  /(没搞定|搞不定|还没搞定|没解决|解决不了|修不好|跑不通|没跑通|完不成|没完成|失败|好难|崩溃|焦虑|迷茫|放弃)/i
const IDEA_PATTERN =
  /(思路|灵感|方案|设计|想法|架构|灵感来源|如果能|可以试试|参考|备选|点子|草图|构想|原则|模型)/i
const DISTRESS_TONE_PATTERN =
  /(崩溃|心态崩|好累|太累|撑不住|怀疑自己|太难了|搞不定|想放弃|好焦虑|好迷茫|好无助|没用|真笨|做不到|挫败|卡死了|睡不着|完蛋了|压力好大|不行了|做不完|无力感|好烦躁)/i
const STRUGGLE_PATTERN =
  /(卡住|报错|崩溃|焦虑|迷茫|搞不定|失败|好难|好累|压力|头疼|烦|沮丧|拖延|没头绪|打不开|写不出来)/i

const PRAISE_PATTERN = /(夸|表扬|好评|认可|称赞|点赞|说我写得好|肯定)/
const MOMENT_PATTERN = /(晚霞|日落|夕阳|星空|月色|微风|好美|治愈|海边|樱花)/

export function createInitialMindState(settings?: Partial<MindSettings>): MindState {
  return {
    settings: normalizeMindSettings(settings),
    fragments: [],
    crystals: [],
    sparks: [],
    kickoffPacks: [],
    wins: [],
    rescues: [],
    recentDistressTimestamps: []
  }
}

export function normalizeMindSettings(raw: Partial<MindSettings> | undefined): MindSettings {
  return {
    serendipityEnabled: raw?.serendipityEnabled !== false,
    crystallizationEnabled: raw?.crystallizationEnabled !== false,
    kickoffEnabled: raw?.kickoffEnabled !== false,
    kickoffTime: normalizeClock(raw?.kickoffTime, DEFAULT_MIND_SETTINGS.kickoffTime),
    microWinsEnabled: raw?.microWinsEnabled !== false
  }
}

function addToken(target: string[], seen: Set<string>, token: string): void {
  if (token.length < 2 || STOP_WORDS.has(token) || seen.has(token)) return
  seen.add(token)
  target.push(token)
}

export function extractSemanticTokens(text: string): string[] {
  const tokens: string[] = []
  const seen = new Set<string>()
  const cleaned = text.trim()
  if (!cleaned) return tokens

  // Extract domain & path segments from URLs first
  const urls = cleaned.match(/https?:\/\/[^\s]+/gi) ?? []
  for (const rawUrl of urls) {
    try {
      const parsed = new URL(rawUrl)
      for (const seg of `${parsed.hostname} ${parsed.pathname}`.split(/[^a-z0-9]+/i)) {
        const lower = seg.toLowerCase()
        if (lower.length >= 2 && lower !== 'com' && lower !== 'org' && lower !== 'net') {
          addToken(tokens, seen, lower)
        }
      }
    } catch {
      // ignore invalid url
    }
  }

  // Split camelCase / snake_case English identifiers
  const asciiMatches = cleaned.match(/[a-zA-Z][a-zA-Z0-9_-]{1,}/g) ?? []
  for (const word of asciiMatches) {
    const splitCamel = word
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .split(/[\s_-]+/)
    for (const part of splitCamel) {
      const lower = part.toLowerCase()
      if (lower.length >= 2) addToken(tokens, seen, lower)
    }
    if (word.length >= 3) addToken(tokens, seen, word.toLowerCase())
  }

  // Chinese runs -> 2-char and 3-char sliding n-grams
  const zhRuns = cleaned.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  for (const run of zhRuns) {
    if (run.length <= 4) addToken(tokens, seen, run)
    for (let i = 0; i <= run.length - 2; i += 1) {
      addToken(tokens, seen, run.slice(i, i + 2))
      if (i <= run.length - 3) {
        addToken(tokens, seen, run.slice(i, i + 3))
      }
      if (tokens.length >= MAX_TOKENS) return tokens
    }
  }

  return tokens.slice(0, MAX_TOKENS)
}

export function classifyFragment(
  text: string,
  modalityHint?: 'image' | 'voice'
): {
  readonly kind: MindFragmentKind
  readonly polarity: MindFragmentPolarity
  readonly hue: MindOrbHue
  readonly url?: string
} {
  const urlMatch = text.match(/https?:\/\/[^\s)]+/i)
  const url = urlMatch?.[0]

  let kind: MindFragmentKind = modalityHint ?? 'thought'
  if (ERROR_PATTERN.test(text)) {
    kind = 'error'
  } else if (url && !modalityHint) {
    kind = 'link'
  }

  let polarity: MindFragmentPolarity = 'neutral'
  if (DISTRESS_TONE_PATTERN.test(text) || (ERROR_PATTERN.test(text) && !WIN_PATTERN.test(text))) {
    polarity = 'struggle'
  } else if (WIN_PATTERN.test(text) && !NEGATED_WIN_PATTERN.test(text)) {
    polarity = 'win'
  } else if (IDEA_PATTERN.test(text) || url) {
    polarity = 'idea'
  }

  const hue: MindOrbHue =
    polarity === 'win'
      ? 'sage'
      : polarity === 'struggle' || kind === 'error'
        ? 'coral'
        : polarity === 'idea'
          ? 'amber'
          : kind === 'link'
            ? 'sky'
            : kind === 'image' || kind === 'voice'
              ? 'violet'
              : 'amber'

  return { kind, polarity, hue, ...(url ? { url } : {}) }
}

export function computeDocumentFrequency(fragments: readonly MindFragment[]): Map<string, number> {
  const df = new Map<string, number>()
  for (const frag of fragments) {
    for (const token of new Set(frag.tokens)) {
      df.set(token, (df.get(token) ?? 0) + 1)
    }
  }
  return df
}

function idfWeight(token: string, df: Map<string, number>, totalDocs: number): number {
  const freq = df.get(token) ?? 1
  const smoothTotal = Math.max(8, totalDocs)
  return Math.log(1 + smoothTotal / (1 + freq)) + (token.length >= 3 ? 0.45 : 0)
}

export function idfCosineSimilarity(
  tokensA: readonly string[],
  tokensB: readonly string[],
  df: Map<string, number>,
  totalDocs: number
): { score: number; sharedTokens: string[] } {
  if (tokensA.length === 0 || tokensB.length === 0) {
    return { score: 0, sharedTokens: [] }
  }
  const setA = new Set(tokensA)
  const setB = new Set(tokensB)
  const shared: string[] = []

  let dot = 0
  let normA = 0
  let normB = 0

  for (const t of setA) {
    const w = idfWeight(t, df, totalDocs)
    normA += w * w
    if (setB.has(t)) {
      dot += w * w
      shared.push(t)
    }
  }
  for (const t of setB) {
    const w = idfWeight(t, df, totalDocs)
    normB += w * w
  }

  if (shared.length === 0 || normA === 0 || normB === 0) {
    return { score: 0, sharedTokens: [] }
  }
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB))
  const overlap = dot / Math.min(normA, normB)
  // Prefer longest meaningful concepts first for display
  shared.sort((a, b) => b.length - a.length)
  const concepts = dedupeSubsumedConcepts(shared)
  const conceptBoost = concepts.reduce(
    (sum, tok) => sum + (tok.length >= 3 ? 0.14 : 0.05),
    0
  )
  const score = 0.65 * cosine + 0.35 * overlap + Math.min(0.28, conceptBoost)
  return { score, sharedTokens: concepts }
}

function dedupeSubsumedConcepts(tokens: readonly string[]): string[] {
  const result: string[] = []
  for (const token of tokens) {
    if (result.some((existing) => existing.includes(token))) continue
    result.push(token)
    if (result.length >= 4) break
  }
  return result
}

function seededCoord(fragmentId: string): { x: number; y: number } {
  let hash = 2166136261
  for (let i = 0; i < fragmentId.length; i += 1) {
    hash ^= fragmentId.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const rx = ((hash >>> 0) % 1000) / 1000
  const ry = (((hash >>> 10) ^ (hash & 0x3ff)) % 1000) / 1000
  return {
    x: 0.14 + rx * 0.72,
    y: 0.16 + ry * 0.58
  }
}

export function initialOrbPosition(fragmentId: string): { x: number; y: number } {
  return seededCoord(fragmentId)
}

export function relaxOrbPositions(fragments: readonly MindFragment[]): MindFragment[] {
  if (fragments.length === 0) return []
  const df = computeDocumentFrequency(fragments)
  const totalDocs = fragments.length
  const coords = fragments.map((frag) => ({
    x: frag.x > 0 && frag.x < 1 ? frag.x : seededCoord(frag.fragmentId).x,
    y: frag.y > 0 && frag.y < 1 ? frag.y : seededCoord(frag.fragmentId).y
  }))

  // Two gentle iterations: attract semantically similar floating orbs & repel overlaps
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < fragments.length; i += 1) {
      if (fragments[i]?.crystalId) continue
      for (let j = i + 1; j < fragments.length; j += 1) {
        if (fragments[j]?.crystalId) continue
        const a = coords[i]!
        const b = coords[j]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.001

        if (dist < 0.11) {
          const push = (0.11 - dist) * 0.42
          const nx = (dx / dist) * push
          const ny = (dy / dist) * push
          a.x -= nx
          a.y -= ny
          b.x += nx
          b.y += ny
        } else {
          const sim = idfCosineSimilarity(
            fragments[i]!.tokens,
            fragments[j]!.tokens,
            df,
            totalDocs
          ).score
          if (sim >= 0.24 && dist > 0.18) {
            const pull = Math.min(0.05, (dist - 0.16) * 0.22)
            const nx = (dx / dist) * pull
            const ny = (dy / dist) * pull
            a.x += nx
            a.y += ny
            b.x -= nx
            b.y -= ny
          }
        }
      }
      coords[i]!.x = Math.min(0.88, Math.max(0.12, coords[i]!.x))
      coords[i]!.y = Math.min(0.78, Math.max(0.14, coords[i]!.y))
    }
  }

  return fragments.map((frag, idx) => ({
    ...frag,
    x: Number(coords[idx]!.x.toFixed(4)),
    y: Number(coords[idx]!.y.toFixed(4))
  }))
}

export function formatRelativeAgeLabel(olderAt: number, now: number): string {
  const diff = Math.max(0, now - olderAt)
  const days = Math.floor(diff / DAY_MS)
  if (days >= 25) return '上个月'
  if (days >= 14) return '几周前'
  if (days >= 7) return '上周'
  if (days >= 2) return `${days} 天前`
  if (startOfDay(now) - startOfDay(olderAt) >= DAY_MS) return '昨天'
  const hours = Math.floor(diff / HOUR_MS)
  if (hours >= 2) return `${hours} 小时前`
  return '前几天'
}

function shortExcerpt(text: string, maxLen = 28): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length <= maxLen ? oneLine : `${oneLine.slice(0, maxLen)}…`
}

export function findSerendipitySparks(
  fragments: readonly MindFragment[],
  existingSparks: readonly SerendipitySpark[],
  now: number,
  opts?: { readonly minGapMs?: number; readonly maxNew?: number }
): SerendipitySpark[] {
  if (fragments.length < 2) return []
  const minGapOverride = opts?.minGapMs
  const maxNew = opts?.maxNew ?? 2
  const df = computeDocumentFrequency(fragments)
  const totalDocs = fragments.length

  const seenPairs = new Set<string>()
  for (const s of existingSparks) {
    seenPairs.add(`${s.olderFragmentId}::${s.newerFragmentId}`)
    seenPairs.add(`${s.newerFragmentId}::${s.olderFragmentId}`)
  }

  const ordered = [...fragments].sort((a, b) => a.createdAt - b.createdAt)
  const candidates: Array<SerendipitySpark & { rankScore: number }> = []

  // Compare newer half / recent fragments against older fragments
  for (let j = ordered.length - 1; j >= 1; j -= 1) {
    const newer = ordered[j]!
    for (let i = 0; i < j; i += 1) {
      const older = ordered[i]!
      if (older.crystalId && older.crystalId === newer.crystalId) continue
      const pairKey = `${older.fragmentId}::${newer.fragmentId}`
      if (seenPairs.has(pairKey)) continue

      const crossDomain =
        (older.polarity === 'idea' || older.kind === 'link' || older.kind === 'thought') &&
        (newer.kind === 'error' || newer.polarity === 'struggle')
      const requiredGap = minGapOverride ?? (crossDomain ? 2 * HOUR_MS : 6 * HOUR_MS)
      if (newer.createdAt - older.createdAt < requiredGap) continue

      const { score, sharedTokens } = idfCosineSimilarity(
        older.tokens,
        newer.tokens,
        df,
        totalDocs
      )
      if (sharedTokens.length === 0) continue

      const effectiveScore = score + (crossDomain ? 0.16 : 0)
      if (effectiveScore < SERENDIPITY_THRESHOLD) continue

      const olderAgeLabel = formatRelativeAgeLabel(older.createdAt, newer.createdAt)
      const olderExcerpt = shortExcerpt(older.content, 24)
      const newerExcerpt = shortExcerpt(newer.content, 24)
      const concepts = sharedTokens.slice(0, 3).join(' / ')
      const message = crossDomain
        ? `你${olderAgeLabel}存的思路「${olderExcerpt}」，刚好能用来解今天遇到的「${newerExcerpt}」（共同点：${concepts}）。`
        : `你${olderAgeLabel}记的「${olderExcerpt}」，和现在这条「${newerExcerpt}」在「${concepts}」上产生了共鸣。`

      candidates.push({
        sparkId: `spk_${now.toString(36)}_${older.fragmentId.slice(-4)}_${newer.fragmentId.slice(-4)}`,
        olderFragmentId: older.fragmentId,
        newerFragmentId: newer.fragmentId,
        olderExcerpt,
        newerExcerpt,
        olderAgeLabel,
        sharedConcepts: sharedTokens.slice(0, 4),
        message,
        score: Number(effectiveScore.toFixed(3)),
        createdAt: now,
        rankScore: effectiveScore
      })
    }
  }

  candidates.sort((a, b) => b.rankScore - a.rankScore)
  const picked: SerendipitySpark[] = []
  const usedFrags = new Set<string>()
  for (const item of candidates) {
    if (usedFrags.has(item.newerFragmentId)) continue
    usedFrags.add(item.newerFragmentId)
    const { rankScore: _ignored, ...spark } = item
    picked.push(spark)
    if (picked.length >= maxNew) break
  }
  return picked
}

export function detectCrystals(
  fragments: readonly MindFragment[],
  _existingCrystals: readonly CrystalCard[],
  now: number
): CrystalCard[] {
  const pool = fragments.filter((frag) => !frag.crystalId)
  if (pool.length < 3) return []

  const df = computeDocumentFrequency(fragments)
  const totalDocs = fragments.length
  const adj = new Map<string, Set<string>>()
  const edgeShared = new Map<string, string[]>()

  for (let i = 0; i < pool.length; i += 1) {
    for (let j = i + 1; j < pool.length; j += 1) {
      const a = pool[i]!
      const b = pool[j]!
      const { score, sharedTokens } = idfCosineSimilarity(a.tokens, b.tokens, df, totalDocs)
      if (score >= CRYSTAL_THRESHOLD && sharedTokens.length >= 1) {
        if (!adj.has(a.fragmentId)) adj.set(a.fragmentId, new Set())
        if (!adj.has(b.fragmentId)) adj.set(b.fragmentId, new Set())
        adj.get(a.fragmentId)!.add(b.fragmentId)
        adj.get(b.fragmentId)!.add(a.fragmentId)
        edgeShared.set(`${a.fragmentId}::${b.fragmentId}`, sharedTokens)
      }
    }
  }

  const visited = new Set<string>()
  const crystals: CrystalCard[] = []
  const byId = new Map(pool.map((f) => [f.fragmentId, f]))

  for (const frag of pool) {
    if (visited.has(frag.fragmentId) || !adj.has(frag.fragmentId)) continue
    const component: MindFragment[] = []
    const queue = [frag.fragmentId]
    visited.add(frag.fragmentId)

    while (queue.length > 0) {
      const currId = queue.shift()!
      const curr = byId.get(currId)
      if (curr) component.push(curr)
      for (const nextId of adj.get(currId) ?? []) {
        if (!visited.has(nextId)) {
          visited.add(nextId)
          queue.push(nextId)
        }
      }
    }

    if (component.length < 3) continue
    component.sort((a, b) => a.createdAt - b.createdAt)
    const members = component.slice(-5)

    // Aggregate most frequent tokens across members
    const freq = new Map<string, number>()
    for (const member of members) {
      for (const token of new Set(member.tokens)) {
        freq.set(token, (freq.get(token) ?? 0) + 1)
      }
    }
    const keywords = Array.from(freq.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .map(([tok]) => tok)
      .slice(0, 5)
    const displayKeywords = dedupeSubsumedConcepts(
      keywords.length > 0 ? keywords : members[0]!.tokens.slice(0, 3)
    )
    const themeLabel = displayKeywords.slice(0, 2).join(' × ') || shortExcerpt(members[0]!.content, 12)
    const snippets = members.map((m, idx) => `${idx + 1}. ${shortExcerpt(m.content, 30)}`)
    const synthesis =
      `你最近一直在思考这件事，这是拼出来的全貌：这 ${members.length} 条碎片都聚焦在「${themeLabel}」——` +
      snippets.join('；') +
      '。把它们合在一起看，脉络已经清楚了。'

    crystals.push({
      crystalId: `cry_${now.toString(36)}_${crystals.length}_${members[0]!.fragmentId.slice(-4)}`,
      title: `关于「${themeLabel}」的思维显影`,
      synthesis,
      keywords: displayKeywords,
      fragmentIds: members.map((m) => m.fragmentId),
      status: 'revealed',
      createdAt: now,
      updatedAt: now
    })
  }

  return crystals
}

export function extractMicroWinFromText(
  text: string,
  source: MicroWinEntry['source'],
  now: number,
  imageDataUrl?: string
): MicroWinEntry | undefined {
  const trimmed = text.trim()
  if (trimmed.length < 4 && !imageDataUrl) return undefined
  if (NEGATED_WIN_PATTERN.test(trimmed)) return undefined

  let category: MicroWinCategory | undefined
  if (PRAISE_PATTERN.test(trimmed)) {
    category = 'praise'
  } else if (MOMENT_PATTERN.test(trimmed)) {
    category = 'moment'
  } else if (WIN_PATTERN.test(trimmed)) {
    category = 'breakthrough'
  } else if (imageDataUrl && trimmed.length === 0) {
    return undefined
  }

  if (!category) return undefined

  const rawExcerpt = trimmed.slice(0, 140)
  const summary = shortExcerpt(trimmed, 36)
  return {
    winId: `win_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    summary,
    rawExcerpt,
    category,
    ...(imageDataUrl ? { imageDataUrl } : {}),
    source,
    recordedAt: now,
    rescueCount: 0
  }
}

export function isStruggleText(text: string): boolean {
  return STRUGGLE_PATTERN.test(text) || DISTRESS_TONE_PATTERN.test(text)
}

export function detectDistressSignal(
  text: string,
  recentStruggleTimestamps: readonly number[],
  now: number
): DistressTriggerReason | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined

  if (DISTRESS_TONE_PATTERN.test(trimmed)) {
    return 'mood_tone'
  }

  const hour = new Date(now).getHours()
  const isLateNight = hour >= 23 || hour < 4
  const recentWindow = recentStruggleTimestamps.filter((ts) => now - ts <= 30 * MINUTE_MS)

  if (isLateNight && isStruggleText(trimmed)) {
    return 'late_night_strain'
  }
  if (isStruggleText(trimmed) && recentWindow.length >= 2) {
    return 'rapid_frustration'
  }
  return undefined
}

export function selectRescueWin(
  wins: readonly MicroWinEntry[],
  now: number
): MicroWinEntry | undefined {
  if (wins.length === 0) return undefined
  const olderWins = wins.filter((w) => now - w.recordedAt >= DAY_MS)
  const pool = olderWins.length > 0 ? olderWins : wins
  return [...pool].sort((a, b) => {
    if (a.rescueCount !== b.rescueCount) return a.rescueCount - b.rescueCount
    return a.recordedAt - b.recordedAt
  })[0]
}

export function composeRescueNote(
  win: MicroWinEntry,
  reason: DistressTriggerReason,
  now: number
): RescueNote {
  const age = formatRelativeAgeLabel(win.recordedAt, now)
  const dateLabel = formatDateLabel(win.recordedAt)
  let handwrittenNote: string
  if (win.category === 'moment') {
    handwrittenNote = `别慌，还记得${age}你拍下 / 记下的「${win.summary}」吗？日子总有光落在你身上，先喘口气。`
  } else if (win.category === 'praise') {
    handwrittenNote = `别怀疑自己——${age}还有人真心认可过你的成果：「${win.summary}」。你比自己现在以为的要稳得多。`
  } else if (reason === 'late_night_strain') {
    handwrittenNote = `已经很晚了，先别和自己较劲。${age}你也遇到过硬茬，最后还是把「${win.summary}」拿下了。今晚先收工吧。`
  } else {
    handwrittenNote = `别慌，${age}你也熬过比现在更棘手的时候，但最后还是一样把「${win.summary}」搞定了。`
  }

  return {
    rescueId: `res_${now.toString(36)}_${win.winId.slice(-4)}`,
    winId: win.winId,
    handwrittenNote,
    evidenceExcerpt: win.rawExcerpt,
    evidenceDateLabel: `${dateLabel} ${formatTime(win.recordedAt)}`,
    ...(win.imageDataUrl ? { imageDataUrl: win.imageDataUrl } : {}),
    triggerReason: reason,
    triggeredAt: now
  }
}

export function isKickoffDue(
  settings: MindSettings,
  lastKickoffDateKey: string | undefined,
  now: number
): boolean {
  if (!settings.kickoffEnabled) return false
  const key = dateKey(now)
  if (lastKickoffDateKey === key) return false
  const targetAt = atClock(now, settings.kickoffTime)
  return now >= targetAt && now < targetAt + KICKOFF_GRACE_MS
}

export function buildLocalKickoffPack(
  currentDateKey: string,
  messages: readonly ConversationMessage[],
  fragments: readonly MindFragment[],
  events: readonly ScheduleEvent[],
  goals: readonly Goal[],
  now: number
): KickoffPack {
  const dayStart = startOfDay(now)
  const dayEnd = dayStart + DAY_MS

  const todayMessages = messages.filter(
    (m) => m.role === 'user' && m.createdAt >= dayStart && m.createdAt < dayEnd
  )
  const todayFragments = fragments.filter((f) => f.createdAt >= dayStart && f.createdAt < dayEnd)
  const todayEvents = events.filter(
    (e) => e.status === 'active' && e.startAt >= dayStart && e.startAt < dayEnd
  )
  const tomorrowStart = dayEnd
  const tomorrowEnd = dayEnd + DAY_MS
  const tomorrowEvents = events
    .filter((e) => e.status === 'active' && e.startAt >= tomorrowStart && e.startAt < tomorrowEnd)
    .sort((a, b) => a.startAt - b.startAt)

  const solved: string[] = []
  const stuckAt: string[] = []

  for (const frag of todayFragments) {
    if (frag.polarity === 'win' && solved.length < 4) {
      solved.push(shortExcerpt(frag.content, 44))
    } else if ((frag.kind === 'error' || frag.polarity === 'struggle') && stuckAt.length < 3) {
      stuckAt.push(shortExcerpt(frag.content, 44))
    }
  }

  for (const msg of todayMessages) {
    const text = msg.content.trim()
    if (!text) continue
    if (WIN_PATTERN.test(text) && !NEGATED_WIN_PATTERN.test(text) && solved.length < 4) {
      solved.push(shortExcerpt(text, 44))
    } else if (isStruggleText(text) && stuckAt.length < 3) {
      stuckAt.push(shortExcerpt(text, 44))
    }
  }

  for (const evt of todayEvents) {
    if (evt.endAt <= now && solved.length < 4) {
      solved.push(`完成日程：${evt.title}`)
    }
  }

  if (solved.length === 0) {
    if (todayMessages.length > 0 || todayFragments.length > 0) {
      solved.push(`整理并沉淀了 ${todayMessages.length + todayFragments.length} 条今日思路与对话`)
    } else {
      solved.push('保持了今天的工作节奏，给重要事项留出了呼吸空间')
    }
  }

  if (stuckAt.length === 0) {
    const activeGoal = goals.find((g) => g.status === 'active')
    if (activeGoal?.nextStep) {
      stuckAt.push(`待推进节点：「${activeGoal.title}」的「${activeGoal.nextStep}」`)
    } else {
      stuckAt.push('今日无明显遗留阻塞点，收尾干脆')
    }
  }

  let firstStep: string
  if (stuckAt[0] && !stuckAt[0].includes('无明显遗留阻塞点')) {
    firstStep = `先用 20 分钟直接攻克今天停下的地方：${stuckAt[0].replace(/^待推进节点：/, '')}`
  } else if (tomorrowEvents[0]) {
    firstStep = `坐下后先确认「${tomorrowEvents[0].title}」（${formatTime(tomorrowEvents[0].startAt)}）的开场准备材料`
  } else {
    const activeGoal = goals.find((g) => g.status === 'active')
    firstStep = activeGoal
      ? `打开「${activeGoal.title}」，推进 25 分钟：${activeGoal.nextStep ?? activeGoal.instruction}`
      : '先清空桌面上最重的一件 15 分钟小事，进入明日心流'
  }

  const targetDateLabel = formatDateLabel(now + DAY_MS)
  return {
    packId: `ko_${currentDateKey}_${now.toString(36)}`,
    dateKey: currentDateKey,
    targetDateLabel,
    solved: Array.from(new Set(solved)).slice(0, 4),
    stuckAt: Array.from(new Set(stuckAt)).slice(0, 3),
    firstStep,
    sourceCount: todayMessages.length + todayFragments.length + todayEvents.length,
    generatedAt: now
  }
}
