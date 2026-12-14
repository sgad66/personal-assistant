import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMonitorFile, parseMonitorItems } from '@shared/monitor-plugin'
import { preparePlugin, queryPlugin } from '@main/connectors/monitor-plugin'
import { ConnectorService } from '@main/connectors/connector-service'

const example = readFileSync('examples/typescript.monitor.js', 'utf8')
const url = 'https://example.org/api'
const plugin = (body: string) => example.slice(0, example.indexOf('function parse')) +
  'function parse({ text, url }) {' + body + '}'

afterEach(() => vi.unstubAllGlobals())

it('导入只校验，不联网，不执行 parse；监测时按约定解析示例', async () => {
  expect(readFileSync('docs/monitor-plugin.md', 'utf8').replaceAll('\r\n', '\n')).toContain(example.trim().replaceAll('\r\n', '\n'))
  const request = vi.fn(async () => Response.json({ version: '5.8.2' }))
  vi.stubGlobal('fetch', request)
  const installed = await preparePlugin(example)
  expect(installed.name).toBe('TypeScript 最新版本')
  expect(request).not.toHaveBeenCalled()
  expect(await queryPlugin(installed)).toEqual([{
    id: '5.8.2', title: 'TypeScript 5.8.2', link: 'https://www.npmjs.com/package/typescript/v/5.8.2'
  }])
  expect(request).toHaveBeenCalledWith(installed.url, expect.objectContaining({ redirect: 'manual' }))
})

it('拒绝错误清单、入口、版本、私网和额外权限，导入时检查语法', async () => {
  for (const input of [null, '{}', '大'.repeat(25000), example.replace('function', 'async function'),
    example.replace('"apiVersion": 1', '"apiVersion": 2'), example.replace('"apiVersion"', '"cookie":true,"apiVersion"'),
    ...['http://example.org', 'https://user:p@example.org', 'https://[::1]', 'https://127.1', 'file:///test']
      .map(value => example.replace('https://registry.npmjs.org/typescript/latest', value))]) {
    expect(() => parseMonitorFile(input)).toThrow()
  }
  await expect(preparePlugin(plugin('return [)'))).rejects.toThrow(/语法错误/)
})

it('解析结果检查重复 ID、数量、时间和安全链接，支持相对地址', () => {
  const item = { id: 'a', title: '更新', time: '2026-01-01T00:00:00Z', link: '/a' }
  expect(parseMonitorItems([item], url)).toEqual([{ ...item, time: Date.parse(item.time), link: 'https://example.org/a' }])
  for (const raw of [{}, [item, item], [null], [{ ...item, time: 1770000000 }], [{ ...item, title: '  ' }],
    [{ ...item, link: '//127.0.0.1' }], [{ ...item, link: 'javascript:alert(0)' }], Array(21).fill(item)]) {
    expect(() => parseMonitorItems(raw, url)).toThrow()
  }
})

it('插件无法使用宿主 API，响应原样作为文本处理，异常与死循环可恢复', async () => {
  const text = 'hello " 中文 `\n'
  vi.stubGlobal('fetch', async () => new Response(text))
  const installed = await preparePlugin(plugin(
    'return [{ id: [typeof require, typeof process, typeof fetch, typeof document].join("/"), title: text.trim(), link: url }]'
  ))
  const loop = await preparePlugin(plugin('while(true) {}'))
  await expect(queryPlugin(loop)).rejects.toThrow('超时')
  await expect(queryPlugin({ ...installed, code: 'function parse(){throw Error("页面已变")}' })).rejects.toThrow('页面已变')
  await expect(queryPlugin(installed)).resolves.toEqual([{
    id: 'undefined/undefined/undefined/undefined', title: text.trim(), link: installed.url
  }])
}, 15000)

it('不跟随重定向，也不把错误页面作为数据', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.redirect('https://other.example/', 302))
    .mockResolvedValueOnce(new Response('oops', { status: 403 }))
  vi.stubGlobal('fetch', request)
  const installed = await preparePlugin(example)
  await expect(queryPlugin(installed)).rejects.toThrow('重定向')
  expect(request).toHaveBeenCalledTimes(1)
  await expect(queryPlugin(installed)).rejects.toThrow('HTTP 403')
})

it('安装需确认替换，重启保留基线，更新走整站通知，失败保留上次结果', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'pa-plugin-'))
  const options = { userDataDir, ingest: vi.fn(), onStationUpdate: vi.fn() }
  const request = vi.fn().mockResolvedValueOnce(Response.json({ version: '1.0.0' }))
    .mockResolvedValueOnce(Response.json({ version: '1.0.0' }))
    .mockResolvedValueOnce(Response.json({ version: '1.1.0' }))
    .mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', request)
  let service = new ConnectorService(options)
  try {
    service.setStation({ intervalMinutes: 0, notification: 'app' })
    const { view } = await service.installPlugin(example)
    const id = view.plugins[0].id
    expect(view.plugins[0]).not.toHaveProperty('code')
    expect(view.feeds).toHaveLength(0)
    expect((await service.installPlugin(example)).ok).toBe(false)
    expect(request).not.toHaveBeenCalled()
    expect((await service.checkFeeds('plugin:' + id)).view.plugins[0].items[0].id).toBe('1.0.0')
    service.stop()
    service = new ConnectorService(options)
    expect((await service.checkFeeds()).view.stationUnread).toBeUndefined()
    expect(options.onStationUpdate).not.toHaveBeenCalled()
    expect((await service.checkFeeds()).view.stationUnread).toBeTruthy()
    expect(options.onStationUpdate).toHaveBeenCalledWith('app', expect.stringContaining('1.1.0'))
    const failed = await service.checkFeeds()
    expect(failed.ok).toBe(false)
    expect(failed.view.plugins[0]).toMatchObject({ lastError: expect.stringContaining('缺少 version'), items: [{ id: '1.1.0' }] })
    expect(options.ingest).not.toHaveBeenCalled()
    expect(service.managePlugin(id, 'pause').ok).toBe(true)
    const exported = service.exportPlugin(id)
    expect(parseMonitorFile(exported)).toEqual(parseMonitorFile(example))
    expect(exported).not.toMatch(/lastError|lastSyncAt|enabled|1\.1\.0/)
    expect(() => service.exportPlugin('missing')).toThrow('找不到')
    const replacement = await service.installPlugin(example.replace('1.0.0', '1.0.1'), true)
    expect(replacement.view.plugins).toMatchObject([{ version: '1.0.1', enabled: false, items: [] }])
    await service.checkFeeds()
    expect(request).toHaveBeenCalledTimes(4)
    expect(service.managePlugin(id, 'resume').ok).toBe(true)
    expect(service.managePlugin(id, 'remove').view.plugins).toHaveLength(0)
    service.stop()
    service = new ConnectorService(options)
    expect(service.view().plugins).toHaveLength(0)
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
}, 15000)

it('损坏的插件不影响普通订阅，监测期间卸载不会写回', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'pa-plugin-'))
  writeFileSync(join(userDataDir, 'connectors.json'), JSON.stringify({
    version: 1, plugins: [null, { code: 'invalid' }], feeds: [{ url, name: '保留订阅' }]
  }))
  const service = new ConnectorService({ userDataDir, ingest: vi.fn() })
  try {
    expect(service.view().feeds[0].name).toBe('保留订阅')
    const { id } = (await service.installPlugin(example)).view.plugins[0]
    vi.stubGlobal('fetch', async () => {
      service.managePlugin(id, 'remove')
      return Response.json({ version: '2.0.1' })
    })
    const result = await service.checkFeeds('plugin:' + id)
    expect(result.view.plugins).toHaveLength(0)
    expect(result.view.stationUnread).toBeUndefined()
  } finally {
    service.stop()
    rmSync(userDataDir, { recursive: true, force: true })
  }
})
