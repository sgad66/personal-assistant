export const WEBSITE_INTERVALS = { 0: '手动检查', 5: '每 5 分钟', 15: '每 15 分钟', 60: '每 1 小时', 1440: '每 1 天' } as const
export const BUPT_PORTAL = 'http://my.bupt.edu.cn'
export const BUPT_AUTH = 'https://auth.bupt.edu.cn'
export const BUPT_NOTICES = BUPT_PORTAL + '/list.jsp?urltype=tree.TreeTempUrl&wbtreeid=1154'

export function buptListAddress(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    if (url.hostname !== 'my.bupt.edu.cn' || url.port || url.username || url.password || url.hash ||
        !['http:', 'https:'].includes(url.protocol) || url.pathname !== '/list.jsp' ||
        url.searchParams.get('urltype') !== 'tree.TreeTempUrl' ||
        !/^\d{1,10}$/.test(url.searchParams.get('wbtreeid') ?? '') || url.searchParams.size !== 2) return
    return BUPT_PORTAL + url.pathname + url.search
  } catch {
    return undefined
  }
}

export interface WebsiteSettings {
  name: string
  keywords: string
  intervalMinutes: keyof typeof WEBSITE_INTERVALS
  details: boolean
  useAssistant?: boolean
}

export interface WebsiteTopic {
  id: string
  name: string
  keywords: string[]
}

export function topicLabel(topic: WebsiteTopic) {
  return topic.name || topic.keywords.join('、') || '全部通知'
}

export type WebsiteAction =
  | ({ action: 'add'; url: string; confirmCampusHttp?: boolean } & WebsiteSettings)
  | ({ action: 'edit'; id: string; url?: string; confirmCampusHttp?: boolean } & WebsiteSettings)
  | { action: 'setTopic'; id: string; topicId?: string; name: string; keywords: string }
  | { action: 'removeTopic'; id: string; topicId: string }
  | { action: 'login' | 'clear' | 'remove'; id: string }
  | { action: 'open' | 'summarize'; id: string; itemId: string }

export interface WebsiteNotice {
  id: string
  title: string
  date?: string
  summary?: string
  important?: boolean
  deadline?: string
  attachments?: string[]
  analyzed?: boolean
  assistantSummary?: boolean
  semantic?: boolean
  matches?: { topicId: string; semantic?: boolean; baseline?: boolean }[]
  partial?: boolean
  baseline?: boolean
}

export interface WebsiteView extends Omit<WebsiteSettings, 'keywords'> {
  id: string
  url: string
  topics: WebsiteTopic[]
  /** First topic, for the original single-topic settings form. */
  keywords: string[]
  updates: WebsiteNotice[]
  recent?: { count: number; notices: WebsiteNotice[] }
  lastSyncAt?: number
  lastError?: string
  aiWarning?: string
  requiresLogin?: boolean
  session: 'none' | 'memory' | 'saved'
  checking: boolean
  browsing: boolean
}
