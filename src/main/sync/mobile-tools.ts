import { z } from 'zod'
import { communityCommand, type RecordExchange } from '@shared/record-sync'
import { parsePluginFile, pluginTypes } from '@shared/plugins'
import { repoEvent, repositoryFeed } from '@shared/monitor-source'
import type { AppContext } from '../app-context'
import type { ConnectorActionResult } from '@shared/connectors'

const input = z.object({
  op: z.string().max(30), id: z.string().max(256).default(''), text: z.string().max(70000).default(''),
  option: z.string().max(160).default(''), time: z.number().optional(), confirmed: z.boolean().default(false),
  data: z.unknown().optional()
}).strict()

export async function mobileTools(ctx: AppContext, raw: unknown, records?: RecordExchange) {
  const parsed = input.safeParse(raw)
  if (!parsed.success) throw new Error('操作或文件格式不正确')
  const { op, id, text, option, time, confirmed, data } = parsed.data
  const community = communityCommand.safeParse(parsed.data)
  if (community.success) {
    if (!records?.community) throw new Error('请打开电脑主窗口')
    return records.community(community.data)
  }
  const service = ctx.connectors
  function station() {
    const view = service.view()
    return {
      feeds: view.feeds.map(({ id, name, url, lastError, updates }) => {
        const event = repoEvent(url)
        const recent = updates ?? []
        return { id, name, event, lastError, updates: event === 'pulls' ? recent.filter(r => !r.read) :
          event === 'commits' ? recent.slice(0, 1) : recent.slice(0, 20) }
      }),
      accounts: view.weReadAccounts.map(({ id, name }) => ({ id, name, article: view.articles[id] })),
      monitors: view.plugins.filter(p => p.enabled),
      plugins: [...view.plugins.map(p => ({ ...p, type: 'monitor' as const })), ...(view.extensions ?? [])].map(p => ({
        id: p.id, name: p.name, type: p.type, version: p.version, description: p.description,
        access: pluginTypes[p.type].access, label: pluginTypes[p.type].label, enabled: p.enabled
      }))
    }
  }
  let result: ConnectorActionResult
  if (['remove', 'install', 'manage'].includes(op) && !confirmed) throw new Error('请确认本次操作')
  switch (op) {
    case 'station': return station()
    case 'poll': result = await service.checkFeeds(id || undefined); break
    case 'read': result = service.readPull(id, text, time); break
    case 'repo': result = service.addFeed(repositoryFeed(text, option === 'pulls' ? 'pulls' : 'commits')); break
    case 'rss': result = service.addFeed({ url: text, name: option }); break
    case 'wechat': {
      const latest = await service.latestWechat(id || { name: text })
      if (!latest.ok) throw new Error(latest.qr ? '请在电脑端连接微信读书后再试' : latest.message)
      return { ...station(), latest, notice: '已获取最新文章' }
    }
    case 'remove': result = service.removeFeed(id); break
    case 'preview': {
      const { manifest } = parsePluginFile(text)
      const info = pluginTypes[manifest.type]
      return { manifest: { ...manifest, access: info.access, label: info.label,
        installed: station().plugins.some(p => p.id === manifest.id) } }
    }
    case 'install': result = await service.installPlugin(text, option === 'replace'); break
    case 'manage': result = service.managePlugin(id, option); break
    case 'run': {
      const plugin = service.view().extensions?.find(p => p.id === id && p.enabled)
      if (!plugin || !confirmed) throw new Error('请启用插件并确认输入')
      return { output: await service.runPlugin(id, { type: plugin.type, data }) }
    }
    default: throw new Error('此版本不支持当前操作')
  }
  if (!result.ok) throw new Error(result.message)
  return { ...station(), notice: result.message }
}
