export const WEBSITE_INTERVALS = { 0: '手动检查', 5: '每 5 分钟', 15: '每 15 分钟', 60: '每 1 小时', 1440: '每 1 天' } as const
export const BUPT_NOTICES = 'https://my.bupt.edu.cn/list.jsp?urltype=tree.TreeTempUrl&wbtreeid=1154'

export interface WebsiteSettings {
  name: string
  keywords: string
  intervalMinutes: keyof typeof WEBSITE_INTERVALS
  details: boolean
}

export type WebsiteAction =
  | ({ action: 'add'; url: string } & WebsiteSettings)
  | ({ action: 'edit'; id: string } & WebsiteSettings)
  | { action: 'login' | 'clear' | 'remove'; id: string }
  | { action: 'open'; id: string; itemId: string }

export interface WebsiteNotice {
  id: string
  title: string
  date?: string
  summary?: string
  important?: boolean
  deadline?: string
  attachments?: string[]
  analyzed?: boolean
  partial?: boolean
  baseline?: boolean
}

export interface WebsiteView extends Omit<WebsiteSettings, 'keywords'> {
  id: string
  url: string
  keywords: string[]
  updates: WebsiteNotice[]
  lastSyncAt?: number
  lastError?: string
  requiresLogin?: boolean
  session: 'none' | 'memory' | 'saved'
  checking: boolean
  browsing: boolean
}
