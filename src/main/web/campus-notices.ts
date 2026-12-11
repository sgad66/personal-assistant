import type { CampusNotice } from '@shared/ipc-contracts'

export const CAMPUS_LIST = 'http://my.bupt.edu.cn/list.jsp?urltype=tree.TreeTempUrl&wbtreeid=1154'

export function campusNoticeLink(raw: string): { id: string; url: string } | undefined {
  const url = URL.canParse(raw, CAMPUS_LIST) ? new URL(raw, CAMPUS_LIST) : undefined
  if (!url || !['http://my.bupt.edu.cn', 'https://my.bupt.edu.cn'].includes(url.origin) ||
      url.username || url.password || url.pathname !== '/xntz_content.jsp' ||
      url.searchParams.get('urltype') !== 'news.NewsContentUrl') return
  const id = url.searchParams.get('wbnewsid') ?? ''
  const tree = url.searchParams.get('wbtreeid') ?? ''
  if (!/^\d+$/.test(id) || !/^\d+$/.test(tree)) return
  return {
    id,
    url: url.origin + '/xntz_content.jsp?urltype=news.NewsContentUrl&wbtreeid=' + tree + '&wbnewsid=' + id
  }
}

// Match each detail link to the closest enclosing element with a date and one notice.
// The selector also accepts reversed query-parameter order on the portal.
export const CAMPUS_NOTICE_ROWS = String.raw`(() => {
  const selector = 'a[href*="xntz_content.jsp"][href*="wbnewsid="]'
  return Array.from(document.querySelectorAll(selector), (link) => {
    const title = (link.getAttribute('title') || link.innerText).trim()
    if (!title) return null
    for (let row = link; row && row !== document.body; row = row.parentElement) {
      if (row !== link && row.querySelectorAll(selector).length !== 1) break
      const date = row.innerText.match(/\b20\d{2}-\d{2}-\d{2}\b/g)?.at(-1)
      if (date) return { title, date, url: link.href }
    }
    return null
  })
})()`

export function readCampusNotices(rows: unknown): CampusNotice[] {
  if (!Array.isArray(rows)) return []
  const notices = new Map<string, CampusNotice>()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { title, date, url } = row
    if (typeof title !== 'string' || !title.trim() || typeof date !== 'string' ||
        !/^20\d{2}-\d{2}-\d{2}$/.test(date) || new Date(date).toJSON()?.slice(0, 10) !== date ||
        typeof url !== 'string') continue
    const link = campusNoticeLink(url)
    if (link && !notices.has(link.id)) notices.set(link.id, { ...link, title: title.trim(), date })
  }
  return Array.from(notices.values()).sort((a, b) => b.date.localeCompare(a.date))
}

export function newCampusNotices(notices: readonly CampusNotice[], seen: ReadonlySet<string>): CampusNotice[] {
  if (!seen.size) return []
  return notices.filter((notice) => !seen.has(notice.id))
}
