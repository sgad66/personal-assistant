import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  draftSchema, parsePluginFile, pluginInputs, pluginResult,
  type ExtensionView, type PluginResult, type MonitorChange
} from '@shared/plugins'
import { preparePlugin, runWorker, type InstalledPlugin } from './monitor-plugin'

export type InstalledExtension = ExtensionView & { source: string }

export async function prepareAnyPlugin(source: unknown): Promise<InstalledExtension | InstalledPlugin> {
  const { manifest, code } = parsePluginFile(source)
  if (manifest.type === 'monitor') return preparePlugin(source)
  if (code) await runWorker(code)
  return { ...manifest, source: source as string, enabled: true }
}

const suggestions = z.array(z.object({ id: z.string().uuid(), draft: draftSchema })).max(20)

export function restoreExtensions(raw: unknown, monitors: InstalledPlugin[]): InstalledExtension[] {
  if (!Array.isArray(raw)) return []
  const result: InstalledExtension[] = []
  const ids = new Set(monitors.map(p => p.id))
  for (const item of raw) {
    try {
      const { manifest } = parsePluginFile(item.source)
      if (manifest.type === 'monitor' || ids.has(manifest.id)) continue
      const enabled = item.enabled === true && !(manifest.type === 'theme' && result.some(p => p.type === 'theme' && p.enabled))
      const plugin: InstalledExtension = { ...manifest, source: item.source, enabled }
      if (plugin.type === 'workflow') {
        plugin.suggestions = suggestions.safeParse(item.suggestions).data ?? []
        if (typeof item.lastError === 'string') plugin.lastError = item.lastError.slice(0, 300)
      }
      ids.add(plugin.id)
      result.push(plugin)
    } catch { continue }
  }
  return result
}

export function putExtension(all: InstalledExtension[], plugin: InstalledExtension): InstalledExtension[] {
  const rest = all.filter(p => p.id !== plugin.id)
  return [plugin, ...rest.map(p => plugin.enabled && plugin.type === 'theme' && p.type === 'theme' ? { ...p, enabled: false } : p)]
}

export async function runExtension(plugin: InstalledExtension, input: unknown, now: number): Promise<PluginResult> {
  if (!plugin.enabled) throw new Error('插件已暂停')
  const { type } = plugin
  if (type === 'theme' || !input || typeof input !== 'object' || !('type' in input) || input.type !== type || !('data' in input)) {
    throw new Error('插件类型不匹配')
  }
  const data = pluginInputs[type].safeParse(input.data)
  if (!data.success) throw new Error('请检查插件输入 ' + data.error.issues[0].path.join('.') + ' 的格式和长度')
  const { code } = parsePluginFile(plugin.source)
  const output = await runWorker(code, { ...data.data, now })
  const result = pluginResult.safeParse({ type, value: JSON.parse(output) })
  if (!result.success) throw new Error('插件返回格式有误，请对照开发文档检查 ' + result.error.issues[0].path.join('.'))
  return result.data
}

export async function collectSuggestions(plugin: InstalledExtension, changes: MonitorChange[], now: number): Promise<void> {
  try {
    for (let start = 0; start < changes.length; start += 20) {
      const result = await runExtension(plugin, { type: 'workflow', data: { items: changes.slice(start, start + 20) } }, now)
      if (result.type !== 'workflow') return
      const next = result.value.map(draft => ({ id: randomUUID(), draft }))
      plugin.suggestions = [...next, ...(plugin.suggestions ?? [])].slice(0, 20)
    }
    delete plugin.lastError
  } catch (error) {
    plugin.lastError = error instanceof Error ? error.message : '自动化运行失败'
  }
}
