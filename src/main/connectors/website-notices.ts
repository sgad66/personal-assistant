import type { WebsiteNotice, WebsiteTopic, WebsiteView } from '@shared/website'
import type { WebsiteAnalysis } from './website-ai'
import type { WebsiteBrowser } from './website-browser'
import { WebsiteError, type WebsiteRow, websiteUrl } from './website-rules'

type Source = Pick<WebsiteView, 'id' | 'url' | 'details'>
export type StoredTopic = WebsiteTopic & { screened?: Record<string, boolean> }

export function searchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
    .replace(/(20\d{2})年(?=\p{Script=Han})/gu, '$1')
    .replace(/的(?=通知)/g, '')
}

export function match(text: string, keywords: string[]): boolean {
  if (!keywords.length) return true
  const normalized = searchText(text)
  return keywords.some(word => normalized.includes(searchText(word)))
}

function deadlineOf(text: string): string | undefined {
  const date = /(?:20\d{2}\s*[年./-]\s*)?\d{1,2}\s*[月./-]\s*\d{1,2}[日号]?(?:\s*(?:上午|下午|晚上|中午)?\s*\d{1,2}\s*[:：时点]\s*\d{0,2}分?)?/
  for (const line of text.split(/[。！？；\n]/)) {
    const keyword = line.search(/截止|截至|最迟|最后期限|务必于|提交时间|报名时间/)
    if (keyword < 0) continue
    const after = line.slice(keyword, keyword + 85).split(/[，,]/)[0]!
    const dates = [...after.matchAll(new RegExp(date, 'g'))]
    const range = dates.length > 1 && /至|到|[-~—～]/.test(after.slice(dates[0]!.index! + dates[0]![0].length, dates[1]!.index))
    const value = dates[range ? 1 : 0]?.[0] ?? line.slice(Math.max(0, keyword - 42), keyword).match(date)?.[0]
    if (value) return value.trim()
  }
  return undefined
}

export type StoredNotice = WebsiteNotice & { link: string }

function topicMatches(topics: StoredTopic[], id: string, text: string) {
  const matches: NonNullable<WebsiteNotice['matches']> = []
  for (const topic of topics) {
    if (match(text, topic.keywords)) matches.push({ topicId: topic.id })
    else if (topic.screened?.[id]) matches.push({ topicId: topic.id, semantic: true })
  }
  return matches
}

export async function readNotice(
  browser: WebsiteBrowser, source: Source, row: WebsiteRow,
  analysis: WebsiteAnalysis, active: () => boolean, topics?: StoredTopic[]
): Promise<StoredNotice | undefined> {
  const notice: StoredNotice = { id: row.id, title: row.title, date: row.date, link: row.link }
  let body = ''
  const attachments: string[] = []
  if (source.details) {
    try {
      const page = await browser.read(source, row.link)
      if (page.login) throw new WebsiteError('login')
      body = page.body.trim().slice(0, 12000)
      const documents = new Map<string, { title: string; format: 'pdf' | 'docx' }>()
      for (const anchor of page.links) {
        const link = websiteUrl(anchor.href, row.link)
        if (!link) continue
        const format = (anchor.title + ' ' + new URL(link).pathname).match(/\.(pdf|docx)(?:\s|$)/i)?.[1]?.toLowerCase()
        if (format === 'pdf' || format === 'docx') {
          documents.set(link, { title: anchor.title.trim().slice(0, 120) || format.toUpperCase(), format })
        }
      }
      if (documents.size > 2) notice.partial = true
      for (const [link, { title, format }] of [...documents].slice(0, 2)) {
        if (!active()) return
        try {
          const text = await browser.attachment(source, link, format)
          if (!text) throw new Error()
          attachments.push(text.slice(0, 6000))
          notice.attachments = [...(notice.attachments ?? []), title]
        } catch {
          notice.partial = true
        }
      }
      if (!body && !attachments.length) notice.partial = true
    } catch (error) {
      if (error instanceof WebsiteError && error.kind === 'login') throw error
      notice.partial = true
    }
  }
  const contents = [body, ...attachments].join('\n').trim()
  const text = row.title + '\n' + contents
  if (!active()) return
  if (topics) {
    notice.matches = topicMatches(topics, row.id, text)
    if (!notice.matches.length) return
  }
  notice.deadline = deadlineOf(text)
  notice.important = /紧急|务必|逾期|重要通知|最后一天/.test(text)
  if (contents) {
    const summary = await analysis.summarize(row.title + '\n' + body, attachments)
    if (summary?.summary) {
      notice.summary = summary.summary.slice(0, 240)
      notice.important ||= summary.important
      notice.analyzed = true
      if (summary.assistantSummary) notice.assistantSummary = true
    } else {
      const excerpt = contents.replace(/\s+/g, ' ').trim()
      notice.summary = excerpt.slice(0, 160) + (excerpt.length > 160 ? '…' : '')
    }
  }
  return notice
}

// Keep one copy of each article, but give every topic its own history and preview budget.
export function collectUpdates(published: StoredNotice[], existing: StoredNotice[], topics: StoredTopic[]) {
  const notices = new Map(published.map(item => [item.id, item]))
  const previews = new Map<string, number>()
  for (const row of existing) {
    const prior = notices.get(row.id)
    const extra = topicMatches(topics, row.id, row.title).filter(({ topicId }) => {
      if (prior?.matches?.some(m => m.topicId === topicId)) return false
      const count = previews.get(topicId) ?? 0
      if (count >= 3) return false
      previews.set(topicId, count + 1)
      return true
    })
    if (extra.length) notices.set(row.id, prior
      ? { ...prior, matches: [...(prior.matches ?? []), ...extra] }
      : { ...row, baseline: true, matches: extra })
  }
  const counts = new Map<string, number>()
  const updates: StoredNotice[] = []
  for (const item of notices.values()) {
    const matches = item.matches?.filter(({ topicId }) => {
      const count = counts.get(topicId) ?? 0
      counts.set(topicId, count + 1)
      return count < 20
    })
    if (matches?.length) updates.push({ ...item, matches })
  }
  return updates
}
