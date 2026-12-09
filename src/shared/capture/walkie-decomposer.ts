import { localParse, stripSchedulePhrases } from '@shared/parse/local-parser'
import { formatDateLabel, formatTime, normalizeExpression } from '@shared/time-kit'

export type WalkieBubbleCategory = 'schedule' | 'leisure' | 'todo'

export interface WalkieBubble {
  readonly id: string
  readonly category: WalkieBubbleCategory
  readonly targetPage: 'week' | 'home' | 'goals'
  readonly badge: string
  readonly title: string
  readonly detail?: string
  readonly startAt?: number
  readonly endAt?: number
  readonly location?: string
}

export interface WalkieDecomposition {
  readonly rawText: string
  readonly bubbles: readonly WalkieBubble[]
}

export const WALKIE_DEMO_SAMPLES: readonly string[] = [
  '明天下午3点项目评审会，晚上和朋友打两把英雄联盟放松，顺便记得下班去楼下拿快递',
  '周四晚上7点去老地方吃火锅，周末刷两集新番休息一下，还要记得买猫粮和充电线'
]

const LEISURE_PATTERN =
  /(打游戏|开黑|英雄联盟|LOL|Switch|王者|原神|黑神话|吃火锅|烧烤|聚餐|看电影|追剧|刷剧|新番|听歌|唱歌|KTV|逛街|旅游|放松|休息|剧本杀|桌游|密室|咖啡|下午茶|散步|看球|漫画|动漫|小说|玩一会|玩两把|娱乐)/i
const FORMAL_WORK_PATTERN = /(开会|会议|评审|汇报|面试|上课|考试|周会|站会|对齐|出差|高铁|航班|医生|挂号)/
const TODO_PATTERN =
  /(记得|别忘了|别忘|拿|取|买|寄|交|提交|回复|整理|检查|预约|带|洗|充|打扫|付款|报销|待办|提醒|写完|改完|去楼下)/
const CLAUSE_SPLIT_PATTERN =
  /[。！？；\n]+|[，,]+|\s*(?:然后|顺便|另外|还有|对了|接着|以及|同时|顺手)\s*/

function cleanClauseTitle(clause: string, stripConnector = true): string {
  let text = clause.trim()
  if (stripConnector) {
    text = text.replace(/^(?:然后|顺便|另外|还有|对了|接着|以及|同时|顺手|还要|再|并且)\s*/, '')
  }
  text = text
    .replace(/^(?:记得|别忘了|别忘|帮我|请)\s*/, '')
    .replace(/[，,。；;！!？?]+$/g, '')
    .trim()
  return text.slice(0, 42)
}

function extractLocationSimple(clause: string): string | undefined {
  const m = /(?:去|在|到)(老地方|楼下|家里|公司|[\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:会议室|办公室|餐厅|咖啡厅|大厅|中心|广场))/.exec(
    clause
  )
  return m?.[1]
}

export function decomposeWalkieSpeech(
  rawText: string,
  referenceTime = Date.now()
): WalkieDecomposition {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim()
  if (!trimmed) {
    return { rawText: '', bubbles: [] }
  }

  const rawClauses = trimmed
    .split(CLAUSE_SPLIT_PATTERN)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)

  const clauses = rawClauses.length > 0 ? rawClauses : [trimmed]
  const bubbles: WalkieBubble[] = []

  clauses.forEach((clause, index) => {
    const isLeisure = LEISURE_PATTERN.test(clause)
    const isFormalWork = FORMAL_WORK_PATTERN.test(clause)
    const isTodoCue = TODO_PATTERN.test(clause)
    const parsed = localParse(clause, referenceTime)
    const first = parsed.candidates[0]
    const location = first?.location ?? extractLocationSimple(clause)

    let startAt: number | undefined
    let endAt: number | undefined
    if (parsed.intentKind === 'schedule' && first?.startExpression) {
      const normalized = normalizeExpression(first.startExpression, referenceTime)
      if (normalized.startAt !== undefined) {
        startAt = normalized.startAt
        endAt = normalized.endAt && normalized.endAt > normalized.startAt
          ? normalized.endAt
          : normalized.startAt + 60 * 60 * 1000
      }
    }

    const timeLabel =
      startAt !== undefined ? `${formatDateLabel(startAt)} ${formatTime(startAt)}` : undefined

    if (isLeisure && !isFormalWork) {
      const title = cleanClauseTitle(stripSchedulePhrases(clause)) || cleanClauseTitle(clause)
      bubbles.push({
        id: `wb-${index}-${bubbles.length}`,
        category: 'leisure',
        targetPage: 'home',
        badge: '娱乐',
        title,
        detail: timeLabel ? `${timeLabel} · 收进「今天 / 暗房」` : '收进「今天 · 近期焦点」',
        ...(startAt !== undefined ? { startAt } : {}),
        ...(endAt !== undefined ? { endAt } : {}),
        ...(location ? { location } : {})
      })
      return
    }

    if (startAt !== undefined && (!isTodoCue || isFormalWork)) {
      const stripped = stripSchedulePhrases(clause)
      const title = cleanClauseTitle(stripped.length >= 2 ? stripped : first?.title || clause)
      bubbles.push({
        id: `wb-${index}-${bubbles.length}`,
        category: 'schedule',
        targetPage: 'week',
        badge: '日程',
        title: title || cleanClauseTitle(clause),
        detail: `${timeLabel ?? '已排期'}${location ? ` · ${location}` : ''} → 日程表`,
        startAt,
        ...(endAt !== undefined ? { endAt } : {}),
        ...(location ? { location } : {})
      })
      return
    }

    if (isTodoCue || startAt === undefined) {
      const cleaned = cleanClauseTitle(clause)
      bubbles.push({
        id: `wb-${index}-${bubbles.length}`,
        category: 'todo',
        targetPage: 'goals',
        badge: '待办',
        title: cleaned || clause.slice(0, 36),
        detail: timeLabel ? `${timeLabel} · 记入待办/目标` : '记入「待办与目标」',
        ...(startAt !== undefined ? { startAt } : {}),
        ...(endAt !== undefined ? { endAt } : {}),
        ...(location ? { location } : {})
      })
    }
  })

  return {
    rawText: trimmed,
    bubbles
  }
}
