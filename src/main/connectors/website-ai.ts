import { redactSensitiveText } from '@shared/privacy'
import type { ITextUnderstandingProvider } from '../providers/types'

export type SummarizeNotice = NonNullable<ITextUnderstandingProvider['summarizeWebsite']>
export type WebsiteAssistant = () => Pick<ITextUnderstandingProvider, 'matchWebsite' | 'summarizeWebsite'> | undefined

// This boundary applies even when the general AI privacy sandbox is turned off.
// Mask before truncating, and withhold material resembling account or login data.
function excerpt(raw: string, limit: number): string | undefined {
  const text = raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/(?:[a-z][\w+.-]*:\/\/|www\.|\/\/)[^\s，。；、<>]+/gi, '〔链接〕')
  if (/密码|口令|密钥|验证码|动态码|登录(?:名|凭据|票据|账号)|用户名|账[号户]|帐号|授权码|令牌|cookie|session|authorization|bearer|token|ticket|secret|password|passcode|api[_ -]?key|samlresponse|\b(?:otp|sid|jwt|pwd|user(?:name)?|code|key)\s*[:=]|[?&][\w.-]+=|[\w.-]{36,}/i.test(text)) return
  return redactSensitiveText(text).slice(0, limit).trim() || undefined
}

const unavailable = '助手 AI 暂不可用，已使用本机处理。请检查助手的文字模型设置后重试。'
const privateText = '部分内容可能含登录信息，已仅在本机处理。'

/** One analysis per check. Only the two text methods see the sanitized inputs. */
export class WebsiteAnalysis {
  warning?: string

  constructor(
    private readonly local: SummarizeNotice | undefined,
    private readonly assistant: WebsiteAssistant | undefined,
    private readonly active: () => boolean
  ) {}

  async screen(keywords: string[], candidates: { id: string; title: string }[], previous: Record<string, boolean> = {}) {
    const screened: Record<string, boolean> = {}
    if (!this.assistant || !keywords.length || !candidates.length) return screened
    const words = keywords.map(word => excerpt(word, 300)).filter((word): word is string => !!word)
    if (words.length !== keywords.length) this.warning = privateText
    if (!words.length) return screened
    const pending: { id: string; title: string }[] = []
    for (const row of candidates) {
      const title = excerpt(row.title, 160)
      if (!title) this.warning = privateText
      else if (typeof previous[row.id] === 'boolean') screened[row.id] = previous[row.id]
      else pending.push({ id: row.id, title })
    }
    for (let start = 0; start < pending.length && this.active(); start += 25) {
      const batch = pending.slice(start, start + 25)
      const matches = await this.assistant()?.matchWebsite?.(words, batch.map(row => row.title)).catch(() => undefined)
      if (!matches || matches.some(n => !Number.isInteger(n) || n < 1 || n > batch.length)) {
        this.warning = unavailable
        break
      }
      batch.forEach(({ id }, index) => { screened[id] = matches.includes(index + 1) })
    }
    return screened
  }

  async summarize(text: string) {
    if (this.assistant && this.active()) {
      const input = excerpt(text, 4500)
      if (input) {
        const result = await this.assistant()?.summarizeWebsite?.(input).catch(() => undefined)
        if (result?.summary) return { ...result, assistantSummary: true }
        this.warning = unavailable
      } else this.warning = privateText
    }
    if (!this.active()) return
    const local = await this.local?.(text.slice(0, 4500)).catch(() => undefined)
    return local && { ...local, assistantSummary: false }
  }
}
