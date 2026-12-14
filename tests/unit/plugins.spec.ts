import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { ConnectorService } from '@main/connectors/connector-service'
import { prepareAnyPlugin, restoreExtensions } from '@main/connectors/extensions'
import { parsePluginFile, pluginKinds, type PluginInput, type PluginType } from '@shared/plugins'
import { postDraftSchema } from '@shared/forum'

const now = Date.parse('2026-12-14T08:30:00+08:00')
const day = { date: now, minutes: 90, count: 1, conflicts: 0 }
function example(type: PluginType) {
  const file = type === 'monitor' ? 'typescript.monitor.js' : type + '.plugin.' + (type === 'theme' ? 'json' : 'js')
  return readFileSync('examples/' + file, 'utf8')
}
const services: ConnectorService[] = []
const dirs: string[] = []
function service(dir = mkdtempSync(join(tmpdir(), 'pa-market-'))) {
  dirs.push(dir)
  const app = new ConnectorService({ userDataDir: dir, ingest: vi.fn() })
  services.push(app)
  return app
}
afterEach(() => {
  vi.unstubAllGlobals()
  services.splice(0).forEach(app => app.stop())
  dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true }))
})

it('八类文件都能校验、发布并按分类解析，拒绝额外权限、危险配色、未知字段和错误入口', async () => {
  for (const type of pluginKinds) {
    const pluginSource = example(type)
    expect(parsePluginFile(pluginSource).manifest.type).toBe(type)
    const category = type === 'monitor' ? '监控插件' : '应用插件'
    const post = { title: '插件', body: '分享测试', category, pluginSource }
    expect(postDraftSchema.safeParse(post).success).toBe(true)
    expect(postDraftSchema.safeParse({ ...post, category: category === '监控插件' ? '应用插件' : '监控插件' }).success).toBe(false)
  }
  const source = example('ai')
  const theme = JSON.parse(example('theme'))
  for (const invalid of [
    source.replace('input-text', 'selected-file'), source.replace('"input-text"', '"input-text","network"'),
    source.replace('apiVersion', 'unknown'), source.replace('function run', 'async function run'),
    source.replace('function run', 'function check'), source + '大'.repeat(23000),
    JSON.stringify({ ...theme, colors: { ...theme.colors, accent: 'url(https://example.org)' } }),
    JSON.stringify({ ...theme, permissions: ['input-text'] }), JSON.stringify({ ...theme, css: '*' })
  ]) expect(() => parsePluginFile(invalid)).toThrow()
  await expect(prepareAnyPlugin(source + ')')).rejects.toThrow(/语法错误/)
  expect(restoreExtensions([{ source, enabled: true }, {}, null, { source }, { source: example('monitor') }], [])).toHaveLength(1)
})

it('逐个执行示例，不向插件传额外数据，输出校验后才交给页面', async () => {
  const app = service()
  const cases: [PluginInput, unknown][] = [
    [{ type: 'ai', data: { text: '我的笔记' } }, expect.stringContaining('我的笔记')],
    [{ type: 'check', data: { requirements: '截图及合照', draft: '已提交截图' } }, [expect.stringContaining('合照')]],
    [{ type: 'import', data: { fileName: '课程表.txt', text: '高数 2026-12-14 08:30 09:30 教三楼' } },
      [{ title: '高数', startAt: now, endAt: now + 3600000, location: '教三楼' }]],
    [{ type: 'widget', data: { today: day } }, expect.objectContaining({ value: '1 小时 30 分' })],
    [{ type: 'review', data: { days: Array(7).fill(day) } }, expect.stringContaining('630 分钟')],
    [{ type: 'workflow', data: { items: [{ source: '测试', title: '新任务' }] } }, [expect.objectContaining({ title: '阅读 · 新任务' })]]
  ]
  for (const [input, value] of cases) {
    const source = example(input.type)
    const { manifest } = parsePluginFile(source)
    expect((await app.installPlugin(source)).ok).toBe(true)
    expect(await app.runPlugin(manifest.id, input)).toEqual({ type: input.type, value })
    expect(app.exportPlugin(manifest.id)).toBe(source)
    expect(app.view().extensions?.[0]).not.toHaveProperty('source')
  }
  await expect(app.runPlugin('assistant.ai', cases[1][0])).rejects.toThrow('类型')
  await expect(app.runPlugin('assistant.ai', { type: 'ai', data: { text: 'hello', path: 'private' } })).rejects.toThrow('输入')
  await expect(app.runPlugin('assistant.widget', { type: 'widget', data: { today: { ...day, title: 'private' } } })).rejects.toThrow('输入')
  const fake = (code: string) => example('ai').split('function run')[0] + 'function run(input){' + code + '}'
  await app.installPlugin(fake('return [typeof fetch,typeof require,typeof process, Object.keys(input).sort()].join("/")'), true)
  expect((await app.runPlugin('assistant.ai', cases[0][0])).value).toBe('undefined/undefined/undefined/now,text')
  await app.installPlugin(fake('return {title:"bad"}'), true)
  await expect(app.runPlugin('assistant.ai', cases[0][0])).rejects.toThrow('返回格式')
}, 20000)

it('跨类型禁止覆盖、同 ID 更新保留暂停、主题互斥，重启后能启用和卸载', async () => {
  let app = service()
  const source = example('theme')
  const id = 'assistant.theme'
  expect((await app.installPlugin(source)).ok).toBe(true)
  expect((await app.installPlugin(source)).ok).toBe(false)
  expect((await app.installPlugin(example('monitor').replace('npm.typescript', id), true)).ok).toBe(false)
  expect((await app.installPlugin(source.replace(id, 'other.theme'))).view.extensions?.map(p => p.enabled)).toEqual([true, false])
  expect((await app.installPlugin(source.replace('1.0.0', '2.0.0'), true)).view.extensions?.[0]).toMatchObject({ enabled: false, version: '2.0.0' })
  await app.installPlugin(example('ai'))
  app.managePlugin('assistant.ai', 'pause')
  app.stop()
  app = service(dirs[0])
  await expect(app.runPlugin('assistant.ai', { type: 'ai', data: { text: 'x' } })).rejects.toThrow('暂停')
  expect(app.managePlugin(id, 'resume').view.extensions?.filter(p => p.enabled).map(p => p.id)).toEqual([id])
  expect(app.managePlugin(id, 'remove').ok).toBe(true)
  expect(() => app.exportPlugin(id)).toThrow('找不到')
})

it('自动化只消费基线后的变化，草稿不会随文件导出，忽略和暂停可持久化', async () => {
  let version = '1.0.0'
  vi.stubGlobal('fetch', async () => Response.json({ version }))
  let app = service()
  app.setStation({ intervalMinutes: 0, notification: 'station' })
  await app.installPlugin(example('monitor'))
  await app.installPlugin(example('workflow'))
  const id = 'assistant.workflow'
  const check = async () => (await app.checkFeeds('plugin:npm.typescript')).view.extensions?.[0].suggestions ?? []
  expect(await check()).toHaveLength(0)
  version = '1.0.1'
  const [item] = await check()
  expect(item.draft.title).toContain(version)
  expect(await check()).toHaveLength(1)
  expect(app.exportPlugin(id)).not.toContain(version)
  app.stop()
  app = service(dirs[0])
  expect(app.view().extensions?.[0].suggestions).toEqual([item])
  app.dismissSuggestion(id, item.id)
  app.managePlugin(id, 'pause')
  version = '1.0.2'
  expect(await check()).toHaveLength(0)
}, 15000)
