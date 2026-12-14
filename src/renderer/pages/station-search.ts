import type { ConnectorsView, FeedStatusView, WeReadAccount } from '@shared/connectors'
import { topicLabel, type WebsiteNotice, type WebsiteTopic } from '@shared/website'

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
  const topicFields = (topic: WebsiteTopic) => [topicLabel(topic), ...topic.keywords]
  for (const site of view.websites ?? []) {
    const notices = site.updates.length ? site.updates : site.recent?.notices ?? []
    if (!words.length) { sites.set(site.id, notices); continue }
    const source = [site.name, site.url]
    const topics = new Map(site.topics.map(topic => [topic.id, topicFields(topic)]))
    const hits = matches(source, notices, notice => [
      notice.title, notice.summary, notice.date, notice.deadline, ...(notice.attachments ?? []),
      ...(notice.matches ?? []).flatMap(m => topics.get(m.topicId) ?? [])
    ])
    if (hits) sites.set(site.id, hits)
    // A topic with no results is still editable. Never show another topic's notices for it.
    else if (matches(source, site.topics, topicFields)) sites.set(site.id, [])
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
  const account = [mail?.account ?? '']
  const messages = matches(account, view.emailUpdates ?? [], row => [
    row.subject, row.sender, row.senderAddress, row.digest?.category, row.digest?.summary,
    row.digest?.deadline, ...(row.digest?.actions ?? [])
  ]) ?? (matches(account, view.emailSenders ?? [], address => [address]) ? [] : undefined)
  const plugins = (view.plugins ?? []).flatMap(plugin => {
    const items = matches([plugin.name, plugin.url], plugin.items, row => [row.title, row.link])
    return items ? [{ ...plugin, items }] : []
  })
  return { sites, sources, publishers, messages, plugins }
}
