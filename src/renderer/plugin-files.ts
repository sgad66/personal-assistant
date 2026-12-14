import { MAX_PLUGIN_BYTES } from '@shared/monitor-plugin'
import { parsePluginFile, type PluginManifest } from '@shared/plugins'

export function pluginSuffix(type: PluginManifest['type']) {
  return type === 'monitor' ? '.monitor.js' : type === 'theme' ? '.plugin.json' : '.plugin.js'
}

export async function readPluginFile(file: File, allTypes = false) {
  if (!allTypes && !/\.monitor\.js$/i.test(file.name)) throw new Error('请选择扩展名为 .monitor.js 的插件文件')
  if (file.size > MAX_PLUGIN_BYTES) throw new Error('插件不能超过 64 KiB')
  const bytes = await file.arrayBuffer()
  let source: string
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new Error('请将文件保存为 UTF-8 编码') }
  const suffix = pluginSuffix(parsePluginFile(source).manifest.type)
  if (!file.name.toLowerCase().endsWith(suffix)) throw new Error('此类插件请使用 ' + suffix + ' 文件')
  return source
}

export function savePluginFile(source: string) {
  const { id, type } = parsePluginFile(source).manifest
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }))
  link.download = id + pluginSuffix(type)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
