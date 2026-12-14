import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { preparePlugin, queryPlugin } from '@main/connectors/monitor-plugin'

const source = readFileSync('examples/bilibili-laofanqie.monitor.js', 'utf8')
const latest = { author: { mid: 546195 }, bvid: 'BV1oMCozLEPz', title: '我逃离了全世界最恐怖的监狱', pubdate: 1797045900 }
const earlier = { ...latest, bvid: 'BV1gLkWzzETx', title: '上线就送十连抽', pubdate: 1796442000 }
const feed = (archives: unknown[]) => Response.json({ code: 0, data: { archives } })

afterEach(() => vi.unstubAllGlobals())

it('老番茄投稿按 BV 号去重、按时间倒序，排除其他作者并接受空列表', async () => {
  const plugin = await preparePlugin(source)
  const other = { ...latest, author: { mid: 18202105 }, bvid: 'BV1HYeS6YEEZ' }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(feed([earlier, latest, other, latest]))
    .mockResolvedValueOnce(feed([])))
  expect(await queryPlugin(plugin)).toEqual([
    { id: latest.bvid, title: latest.title, link: 'https://www.bilibili.com/video/BV1oMCozLEPz/', time: 1797045900000 },
    { id: earlier.bvid, title: earlier.title, link: 'https://www.bilibili.com/video/BV1gLkWzzETx/', time: 1796442000000 }
  ])
  expect(await queryPlugin(plugin)).toEqual([])
})

it('接口出错、登录页、空响应和字段缺失均报错', async () => {
  const plugin = await preparePlugin(source)
  for (const response of [
    new Response(''), new Response('<html>登录</html>'), Response.json({ code: -799 }),
    Response.json({ code: 0, data: {} }), feed([{ ...latest, title: null }]), feed([{ ...latest, author: {} }])
  ]) {
    vi.stubGlobal('fetch', async () => response)
    await expect(queryPlugin(plugin)).rejects.toThrow(/解析失败/)
  }
})
