import type { ConnectorsView, FeedStatusView, WeReadAccount } from '@shared/connectors'
import type { WebsiteNotice } from '@shared/website'

const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

/** Each word must occur in the source or in the same result. Never search form inputs or credentials. */
export function searchStation(view: ConnectorsView, query: string) {
  const words = normalize(query).split(/\s+/).filter(Boolean)

  function matches<T>(source: string[], rows: readonly T[], fields: (item: T) => (string | undefined)[]) {
    if (!words.length) return rows
    const context = normalize(source.join('\n'))
    const remaining = words.filter(word => !context.includes(word))
    if (!remaining.length) return rows
    const hits = rows.filter(item => {
      const text = normalize(fields(item).join('\n'))
      return remaining.every(word => text.includes(word))
    })
    return hits.length ? hits : undefined
  }

  const sites = new Map<string, readonly WebsiteNotice[]>()
  for (const site of view.websites ?? []) {
    const notices = site.updates.length ? site.updates : site.recent?.notices ?? []
    const hits = matches([site.name, site.url, ...site.keywords], notices,
      notice => [notice.title, notice.summary, notice.date, notice.deadline, ...(notice.attachments ?? [])])
    if (hits) sites.set(site.id, hits)
  }

  const sources: FeedStatusView[] = []
  const publishers: (WeReadAccount | FeedStatusView)[] = []
  for (const item of [...(view.weReadAccounts ?? []), ...view.feeds]) {
    const fields = 'url' in item ? [item.name, item.url, ...item.keywords] : [item.name, item.alias ?? '']
    if ('url' in item && !item.wechat) {
      const updates = matches(fields, item.updates ?? [], row => [row.title, row.link])
      if (updates) sources.push({ ...item, updates })
    } else {
      const article = view.articles?.[item.id]
      if (matches(fields, article ? [article] : [], row => [row.title, row.link])) publishers.push(item)
    }
  }
  const mail = view.items.find(item => item.id === 'email')
  const messages = matches([mail?.account ?? ''], view.emailUpdates ?? [], row => [row.subject, row.sender])
  const plugins = (view.plugins ?? []).flatMap(plugin => {
    const items = matches([plugin.name, plugin.url], plugin.items, row => [row.title, row.link])
    return items ? [{ ...plugin, items }] : []
  })
  return { sites, sources, publishers, messages, plugins }
}
