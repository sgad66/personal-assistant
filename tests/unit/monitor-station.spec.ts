import { describe, expect, it, vi } from 'vitest'
import { checkMonitorStation } from '@main/web/monitor-station'

const older = 'https://mp.weixin.qq.com/s/older'
const newer = 'https://mp.weixin.qq.com/s/newer'

function article(account: string, title: string, seconds: number): Response {
  return new Response('<meta property="og:title" content="' + title + '">' +
    '<script>var nickname = "' + account + '"; var ct = "' + seconds + '";</script>')
}

describe('监控站', () => {
  const web = {
    getSettings: () => ({ enabled: true }),
    search: async () => [older, newer, 'https://mp.weixin.qq.com/s/other'].map((url) => ({
      url, title: '文章', snippet: '', source: '测试'
    }))
  }

  it('校验公众号并按发布时间选择最新可核实的推文', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      if (String(url) === older) return article('北京邮电大学', '旧文章', 1796850000)
      if (String(url) === newer) return article('北京邮电大学', '北邮 &amp; 新闻', 1796936400)
      return article('北京邮电大学研究生院', '其他公众号', 1796940000)
    })

    await expect(checkMonitorStation('wechat', web, fetcher)).resolves.toMatchObject({
      status: 'ok', title: '北邮 & 新闻', url: newer, publishedAt: 1796936400000
    })
  })

  it('微信验证页无法确认更新', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('<title>环境异常</title>'))
    await expect(checkMonitorStation('wechat', web, fetcher)).resolves.toMatchObject({ status: 'unavailable' })
  })

  it('从 main 分支响应读取提交 SHA 和首行说明', async () => {
    const sha = 'a'.repeat(40)
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      sha,
      commit: { message: '更新记录\n更多说明', committer: { date: '2026-12-11T07:16:21Z' } }
    }))
    await expect(checkMonitorStation('github', web, fetcher)).resolves.toMatchObject({
      status: 'ok', id: sha, title: '更新记录',
      url: 'https://github.com/sgad66/personal-assistant/commit/' + sha
    })
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.github.com/repos/sgad66/personal-assistant/commits/main', expect.anything()
    )
  })
})
