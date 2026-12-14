import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { MAX_PLUGIN_BYTES, parseMonitorFile, parseMonitorItems, parseMonitorManifest, type MonitorPluginView } from '@shared/monitor-plugin'
import { fetchPublicUrl, readLimitedText } from '../web/public-fetch'

export interface InstalledPlugin extends MonitorPluginView {
  code: string
}

export function restorePlugins(raw: unknown): InstalledPlugin[] {
  if (!Array.isArray(raw)) return []
  const plugins: InstalledPlugin[] = []
  for (const entry of raw) {
    try {
      const { code, items, enabled, lastSyncAt, lastError, ...metadata } = entry
      if (typeof code !== 'string' || Buffer.byteLength(code) > MAX_PLUGIN_BYTES) continue
      const manifest = parseMonitorManifest(metadata)
      if (plugins.some(plugin => plugin.id === manifest.id)) continue
      plugins.push({
        ...manifest, code, enabled: enabled === true, items: parseMonitorItems(items, manifest.url),
        lastSyncAt: Number.isFinite(lastSyncAt) ? lastSyncAt : undefined,
        lastError: typeof lastError === 'string' ? lastError : undefined
      })
    } catch {
      // One damaged plugin must not prevent other subscriptions or accounts from loading.
      continue
    }
  }
  return plugins
}

function runWorker(code: string, input?: { text: string; url: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'monitor-worker.js'), { workerData: { code, input }, env: {} })
    let result: { json?: string; error?: string } | undefined
    const timer = setTimeout(() => {
      result = { error: '插件运行超时' }
      void worker.terminate()
    }, 4000)
    worker.once('message', message => { result ??= message })
    worker.once('error', () => { result ??= { error: '插件运行环境启动失败，请检查安装' } })
    worker.once('exit', () => {
      clearTimeout(timer)
      if (result?.json !== undefined) resolve(result.json)
      else reject(new Error(result?.error ?? '插件执行中断，请检查代码和数据大小'))
    })
  })
}

export async function preparePlugin(source: unknown): Promise<InstalledPlugin> {
  const { manifest, code } = parseMonitorFile(source)
  await runWorker(code)
  return { ...manifest, code, enabled: true, items: [] }
}

export async function queryPlugin(plugin: InstalledPlugin) {
  const { url, response } = await fetchPublicUrl(plugin.url, {
    redirect: 'error', signal: AbortSignal.timeout(15_000)
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('数据源返回 HTTP ' + response.status)
  }
  const text = await readLimitedText(response, 2 * 1024 * 1024)
  const output = await runWorker(plugin.code, { text, url })
  return parseMonitorItems(JSON.parse(output), url)
}
