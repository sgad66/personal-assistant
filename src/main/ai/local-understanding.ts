import { localParse, parseLocalAttachment } from '@shared/parse/local-parser'
import { cleanImageText, parseImageInput, selectImageSources } from '@shared/parse/image'
import type { ParseRequest, ParseResult, ParsedCandidate } from '@shared/parse/types'
import { clockMatches, hasInvalidTime, normalizeTimeText } from '@shared/time-kit'
import { buildParseInput } from '../providers/llm-provider'

export function localRules(request: ParseRequest): ParseResult {
  if (request.imageInput) return { ...parseImageInput(request.imageInput, request.referenceTime), usedLocalRules: true }
  const parsed = request.attachment
    ? parseLocalAttachment(request)
    : localParse(request.description, request.referenceTime, request.conversationContext)
  return { ...parsed, usedLocalRules: true }
}

// Keep room for the current message and the reply in llama.cpp's 4096-token context.
export function localInput(request: ParseRequest): string {
  if (request.imageInput) {
    const { question } = request.imageInput
    const sources = selectImageSources(request.imageInput)
    const excerpts = sources.map(({ text, sourceImageIndex }) =>
      '图' + (sourceImageIndex + 1) + '：' + cleanImageText(text).slice(0, Math.floor(1900 / sources.length)))
    return [excerpts.join('\n'), '用户问题：' + (question || '简要概括图片内容，保留关键信息。')].join('\n')
  }
  const web = request.contextHints?.filter(s => s.startsWith('【实时'))
  if (web?.length) {
    return buildParseInput({ ...request, conversationContext: undefined,
      contextHints: web.map(s => s.slice(0, Math.min(650, Math.floor(2200 / web.length)))) })
  }
  const context = request.conversationContext
  const compact = buildParseInput({
    ...request,
    contextHints: request.contextHints?.slice(0, 4).map(text => text.slice(0, 180)),
    conversationContext: context && {
      summary: context.summary?.slice(0, 220),
      memories: context.memories.slice(0, 3).map(item => ({ ...item, content: item.content.slice(0, 100) })),
      goals: context.goals.slice(0, 2),
      recent: context.recent.slice(-4).map(item => ({ ...item, content: item.content.slice(0, 200) })),
      schedule: context.schedule.slice(0, 8)
    }
  })
  return compact.length <= 2600 ? compact : buildParseInput({ ...request, conversationContext: undefined,
    contextHints: undefined, description: request.description.slice(0, 2400) })
}

/** Never mix appointments across rows or let a guessed clock override a malformed one. */
export function preferLocalRules(request: ParseRequest, rules: ParseResult): boolean {
  if (request.imageInput) return rules.intentKind === 'schedule' || rules.confidence >= 0.9
  if (request.contextHints?.some(s => s.startsWith('【实时'))) return false
  if (rules.intentKind === 'chitchat') return !request.attachment && rules.confidence >= 0.9
  if (rules.intentKind !== 'schedule') return true
  const first = rules.candidates[0]
  if (!first?.startExpression) return false
  return rules.candidates.length > 1 || hasInvalidTime(first.startExpression, request.referenceTime) ||
    (first.sourceText === first.startExpression && first.title !== first.startExpression) ||
    request.description.length > 2400
}

function compact(text: string): string {
  return normalizeTimeText(text).toLowerCase().replace(/\s+/g, '')
}

function supportedTitle(title: string, source: string, rule: ParsedCandidate): boolean {
  if (title.length < 2 || title.length > 30 || clockMatches(title).length ||
      /今天|明天|后天|[今明][早晚]|上午|下午|晚上|本周|下周|^日程安排$|^未知$/.test(title)) return false
  if (rule.location && title.includes(rule.location)) return false
  const key = compact(title)
  const base = compact(rule.title ?? '').replace(/^(?:参加|开|去)(?=.{2})/, '')
  // A model may shorten an instruction or qualify an existing title, but it
  // cannot substitute an unrelated task copied from the previous turn.
  return (base.length >= 2 && key.includes(base)) ||
    (source.includes(key) && (key.length >= base.length - 1 || base.length > 12))
}

export function reconcileLocalResult(request: ParseRequest, rules: ParseResult, model: ParseResult): ParseResult {
  if (model.intentKind === 'chitchat' && model.replyText.trim() &&
      (rules.intentKind === 'chitchat' || request.contextHints?.some(s => s.startsWith('【实时')) ||
       (!rules.candidates[0]?.startExpression && !/提醒我|帮我记|添加日程|帮我安排/.test(request.description)))) {
    return { intentKind: 'chitchat', candidates: [], confidence: model.confidence, replyText: model.replyText }
  }
  // Destructive intents, recurring goals and multi-row records need explicit
  // evidence in this input. The local model may only enrich one matched item.
  if (rules.intentKind !== 'schedule' || model.intentKind !== 'schedule' ||
      rules.candidates.length !== 1 || model.candidates.length !== 1) return rules
  const rule = rules.candidates[0]!
  const suggestion = model.candidates[0]!
  const source = compact(request.description)
  const literal = (value?: string) => {
    const clean = value?.trim()
    if (!clean || /^(?:无|没有|未知|不详|待定|未(?:提及|说明|指定|提供)|null|none|n\/a|-)$/i.test(clean)) return
    return source.includes(compact(clean)) ? clean : undefined
  }
  const suggestedTitle = suggestion.title?.trim()
  const title = suggestedTitle && supportedTitle(suggestedTitle, source, rule) ? suggestedTitle : rule.title
  const location = rule.location ?? literal(suggestion.location)
  const detail = literal(suggestion.note)
  const note = rule.note ?? (detail && ![title, rule.title, location, rule.startExpression].includes(detail) ? detail : undefined)
  const candidate = { ...rule, ...(title ? { title } : {}), ...(location ? { location } : {}), ...(note ? { note } : {}) }
  const replyText = rule.title && title ? rules.replyText.replace(rule.title, () => title) : rules.replyText
  return {
    ...rules, usedLocalRules: !suggestedTitle || suggestedTitle !== title, candidates: [candidate], replyText,
    confidence: Math.min(rules.confidence, model.confidence)
  }
}
