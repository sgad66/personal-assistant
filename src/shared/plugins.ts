import { z } from 'zod'
import { MAX_PLUGIN_BYTES, parseMonitorFile, pluginMetadata, type MonitorPluginView } from './monitor-plugin'

export const pluginTypes = {
  monitor: { label: '监控', entry: 'parse', where: '监控站', access: '由监控站读取下方的公开 HTTPS 地址，插件只收到响应文本和网址。' },
  import: { label: '数据导入', entry: 'importData', where: '日程', access: '读取你选中的文本文件名和内容，逐条确认后才写入日程。' },
  check: { label: '交付检查', entry: 'check', where: '交付检查', access: '读取当前任务的要求和你提供的提交稿文字。' },
  widget: { label: '首页组件', entry: 'render', where: '首页', access: '打开首页时读取今日的日程数量、时长和冲突数，不读取正文。' },
  workflow: { label: '自动化', entry: 'execute', where: '监控站', access: '监控插件出现新动态时自动读取变化的来源名、标题和链接。日程草稿需逐条确认。' },
  ai: { label: 'AI 工具', entry: 'run', where: 'AI 对话', access: '只读取本次输入的文字。结果可填入对话框，由你决定是否发送。' },
  review: { label: '复盘分析', entry: 'analyze', where: '日程', access: '读取所选一周按天汇总的日程数量、时长和冲突数，不读取正文。' },
  theme: { label: '主题', entry: '', where: '应用外观', access: '仅替换强调色。启用时暂停其他配色插件，不读取个人数据。' }
} as const
export type PluginType = keyof typeof pluginTypes
export const pluginKinds = Object.keys(pluginTypes) as PluginType[]

const capabilities = {
  import: 'selected-file', check: 'delivery-text', widget: 'today-summary',
  workflow: 'monitor-changes', ai: 'input-text', review: 'week-summary'
} as const
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/)
const base = pluginMetadata.extend({ author: pluginMetadata.shape.name.optional() })
const theme = base.extend({
  type: z.literal('theme'), permissions: z.tuple([]),
  colors: z.object({ accent: color, accentSoft: color, accentText: color }).strict()
})
const script = base.extend({
  type: z.enum(['import', 'check', 'widget', 'workflow', 'ai', 'review']),
  permissions: z.tuple([z.string()])
})
export type ExtensionManifest = z.infer<typeof script> | z.infer<typeof theme>
export type PluginManifest = ExtensionManifest | (Pick<MonitorPluginView, 'id' | 'name' | 'apiVersion' | 'description' | 'version' | 'url'> & { type: 'monitor' })

export function parsePluginFile(source: unknown): { manifest: PluginManifest; code: string } {
  if (typeof source !== 'string' || !source.trim()) throw new Error('请选择非空的插件文件')
  if (new TextEncoder().encode(source).length > MAX_PLUGIN_BYTES) throw new Error('插件不能超过 64 KiB')
  if (/^\s*\/\*\s*@monitor\s/.test(source)) {
    const { manifest, code } = parseMonitorFile(source)
    return { manifest: { ...manifest, type: 'monitor' }, code }
  }
  const header = /^\s*\/\*\s*@plugin\s+([\s\S]*?)\*\//.exec(source)
  if (!header && !source.trimStart().startsWith('{')) throw new Error('文件开头缺少 @plugin 或 @monitor 清单')
  let raw: unknown
  try { raw = JSON.parse(header ? header[1] : source.trim()) } catch { throw new Error('插件清单需要使用标准 JSON') }
  const result = (header ? script : theme).safeParse(raw)
  if (!result.success) throw new Error('请按开发文档检查插件清单 ' + (result.error.issues[0].path.join('.') || '（含不支持的字段）'))
  const manifest = result.data
  if (manifest.type === 'theme') return { manifest, code: '' }
  const permission = capabilities[manifest.type]
  if (manifest.permissions[0] !== permission) throw new Error('此类插件只能声明权限 ' + permission)
  const code = source.slice(header![0].length).trim().replace(/;$/, '')
  const entry = pluginTypes[manifest.type].entry
  if (!new RegExp('^function\\s+' + entry + '\\s*\\(').test(code)) throw new Error('请提供同步函数 function ' + entry + '(input)')
  return { manifest, code }
}

const text = (limit: number) => z.string().trim().min(1).max(limit)
const time = z.number().int().min(100_000_000_000).max(8.64e15)
const count = z.number().int().nonnegative()
const summary = z.object({ date: time, count, minutes: count, conflicts: count }).strict()
const change = z.object({ source: text(60), title: text(240), link: text(2048).optional() }).strict()
export type MonitorChange = z.infer<typeof change>
export const pluginInputs = {
  import: z.object({ fileName: text(255), text: z.string().min(1).max(262144) }).strict(),
  check: z.object({ requirements: text(100000), draft: z.string().max(100000) }).strict(),
  widget: z.object({ today: summary }).strict(),
  workflow: z.object({ items: z.array(change).min(1).max(20) }).strict(),
  ai: z.object({ text: text(20000) }).strict(),
  review: z.object({ days: z.array(summary).length(7) }).strict()
}
export type ScriptType = keyof typeof pluginInputs
export type PluginInput = { [K in ScriptType]: { type: K; data: z.infer<typeof pluginInputs[K]> } }[ScriptType]

export const draftSchema = z.object({
  title: text(50), startAt: time, endAt: time, location: text(100).optional(), note: text(1000).optional()
}).strict().refine(draft => draft.endAt > draft.startAt)
const drafts = z.array(draftSchema).max(20)
export type ScheduleDraft = z.infer<typeof draftSchema>
export const pluginResult = z.discriminatedUnion('type', [
  z.object({ type: z.literal('import'), value: drafts }),
  z.object({ type: z.literal('workflow'), value: drafts }),
  z.object({ type: z.literal('check'), value: z.array(text(300)).max(20) }),
  z.object({ type: z.literal('widget'), value: z.object({ title: text(40), value: text(60), detail: text(120).optional() }).strict() }),
  z.object({ type: z.literal('ai'), value: text(10000) }),
  z.object({ type: z.literal('review'), value: text(10000) })
])
export type PluginResult = z.infer<typeof pluginResult>
export type Suggestion = { id: string; draft: ScheduleDraft }
export type ExtensionView = ExtensionManifest & { enabled: boolean; suggestions?: Suggestion[]; lastError?: string }
export type PluginView = ExtensionView | (MonitorPluginView & { type: 'monitor' })
