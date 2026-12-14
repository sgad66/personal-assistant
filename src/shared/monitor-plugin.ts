import { z } from 'zod'
import { isSafeFetchUrl } from './web/rules'

export const MAX_PLUGIN_BYTES = 64 * 1024

const label = (limit: number) => z.string().trim().min(1).max(limit)
  .regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u)

export const pluginMetadata = z.object({
  apiVersion: z.literal(1),
  id: z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/),
  name: label(60),
  version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
  description: label(240).optional()
}).strict()

const manifestSchema = pluginMetadata.extend({ url: label(2048) })

export type MonitorManifest = z.infer<typeof manifestSchema>

export interface MonitorItem {
  id: string
  title: string
  link?: string
  time?: number
}

export interface MonitorPluginView extends MonitorManifest {
  enabled: boolean
  items: MonitorItem[]
  lastSyncAt?: number
  lastError?: string
}

export function parseMonitorFile(source: unknown): { manifest: MonitorManifest; code: string } {
  if (typeof source !== 'string' || !source.trim()) throw new Error('请选择非空的 .monitor.js 文件')
  if (new TextEncoder().encode(source).length > MAX_PLUGIN_BYTES) throw new Error('插件不能超过 64 KiB')
  const header = /^\s*\/\*\s*@monitor\s+([\s\S]*?)\*\//.exec(source)
  if (!header) throw new Error('文件开头缺少 /* @monitor … */ 清单')
  let raw: unknown
  try { raw = JSON.parse(header[1]) } catch { throw new Error('插件清单需要使用标准 JSON') }
  const manifest = parseMonitorManifest(raw)
  const code = source.slice(header[0].length).trim().replace(/;$/, '')
  if (!/^function\s+parse\s*\(/.test(code)) throw new Error('清单后需提供同步函数 function parse({ text, url })')
  return { manifest, code }
}

export function parseMonitorManifest(raw: unknown): MonitorManifest {
  const result = manifestSchema.safeParse(raw)
  if (!result.success) {
    const issue = result.error.issues[0]
    if (issue.path[0] === 'apiVersion') throw new Error('当前只支持 apiVersion 为 1 的插件')
    throw new Error('请按开发文档检查插件清单字段 ' + (issue.path[0] ?? '（含未支持的字段）'))
  }
  const url = isSafeFetchUrl(result.data.url)
  if (!url?.startsWith('https://') || url.includes('#') || url.length > 2048) {
    throw new Error('数据源须为不含账号、密码和片段的公网 HTTPS 地址')
  }
  return { ...result.data, url }
}

const itemSchema = z.object({
  id: label(100),
  title: label(240),
  link: label(2048).optional(),
  time: z.union([z.number(), z.string().datetime({ offset: true }).transform(Date.parse)])
    .pipe(z.number().int().min(100_000_000_000).max(8.64e15)).optional()
}).strict()

export function parseMonitorItems(raw: unknown, url: string): MonitorItem[] {
  if (!Array.isArray(raw) || raw.length > 20) throw new Error('parse 应返回最多 20 条记录的数组')
  const ids = new Set<string>()
  return raw.map((value, i) => {
    const parsed = itemSchema.safeParse(value)
    const row = '第 ' + (i + 1) + ' 条记录'
    if (!parsed.success) throw new Error(row + '的 ' + (parsed.error.issues[0].path[0] ?? '字段') + ' 不符合开发文档')
    const { id, title, link, time } = parsed.data
    if (ids.has(id)) throw new Error(row + '的 id 重复')
    ids.add(id)
    const item: MonitorItem = { id, title }
    if (link) {
      const resolved = URL.canParse(link, url) && isSafeFetchUrl(new URL(link, url).href)
      if (!resolved || !resolved.startsWith('https://') || resolved.length > 2048) throw new Error(row + '的链接须指向公网 HTTPS 网页')
      item.link = resolved
    }
    if (time !== undefined) item.time = time
    return item
  })
}
