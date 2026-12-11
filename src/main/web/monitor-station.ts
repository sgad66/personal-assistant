import type { MonitorStationResult, MonitorStationSource } from '@shared/ipc-contracts'
import { decodeHtmlEntities } from '@shared/web/rules'
import type { WebAccessService } from './web-service'

type Item = Extract<MonitorStationResult, { status: 'ok' }>

const GITHUB_API = 'https://api.github.com/repos/sgad66/personal-assistant/commits/main'
const BUPT_SEARCH = '北京邮电大学 buptweixin 公众号 site:mp.weixin.qq.com'

function wechatArticleUrl(raw: string): URL | undefined {
  const url = URL.canParse(raw) ? new URL(raw) : undefined
  if (url?.origin !== 'https://mp.weixin.qq.com' || url.username || url.password) return
  if (url.pathname !== '/s' && !/^\/s\/[\w-]+$/.test(url.pathname)) return
  if (url.pathname === '/s') {
    const params = new URLSearchParams()
    for (const name of ['__biz', 'mid', 'idx', 'sn']) {
      const value = url.searchParams.get(name)
      if (!value) return
      params.set(name, value)
    }
    url.search = params.toString()
  } else {
    url.search = ''
  }
  url.hash = ''
  return url
}

function readWechatArticle(html: string, url: URL): Item | undefined {
  const account = /\b(?:var\s+)?nickname\s*=\s*(?:htmlDecode\(\s*)?["']([^"']+)["']/.exec(html)?.[1]
  const alias = /\bvar\s+user_name\s*=\s*["']([^"']+)["']/.exec(html)?.[1]
  const rawTitle = /<meta\s+property=["']og:title["']\s+content=(["'])(.*?)\1/i.exec(html)?.[2]
  const title = rawTitle && decodeHtmlEntities(rawTitle).trim()
  const epoch = /\b(?:var|let|const)\s+ct\s*=\s*["']?(\d{10})\b/.exec(html)?.[1]

  if (!account || decodeHtmlEntities(account).trim() !== '北京邮电大学' || !title || !epoch) return
  if (alias && !alias.startsWith('gh_') && alias !== 'buptweixin') return
  const publishedAt = Number(epoch) * 1000
  const biz = /\bvar\s+biz\s*=\s*["']([^"']+)["']/.exec(html)?.[1]
  const mid = /\bvar\s+mid\s*=\s*["']?(\d+)/.exec(html)?.[1]
  const idx = /\bvar\s+idx\s*=\s*["']?(\d+)/.exec(html)?.[1]
  return {
    status: 'ok',
    id: biz && mid && idx ? [biz, mid, idx].join(':') : url.href,
    title,
    url: url.href,
    publishedAt
  }
}

export async function checkMonitorStation(
  source: MonitorStationSource,
  web: Pick<WebAccessService, 'search' | 'getSettings'>,
  fetcher: typeof fetch = fetch
): Promise<MonitorStationResult> {
  if (source === 'github') {
    try {
      const response = await fetcher(GITHUB_API, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'personal-assistant' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000)
      })
      if (!response.ok) throw new Error()
      const result = await response.json() as {
        sha?: unknown
        commit?: { message?: unknown; committer?: { date?: unknown } }
      } | null
      const { sha, commit } = result ?? {}
      const title = typeof commit?.message === 'string' ? commit.message.split('\n')[0].trim() : ''
      const publishedAt = typeof commit?.committer?.date === 'string' ? Date.parse(commit.committer.date) : NaN
      if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || !title || !Number.isFinite(publishedAt)) throw new Error()
      return {
        status: 'ok',
        id: sha,
        title,
        publishedAt,
        url: 'https://github.com/sgad66/personal-assistant/commit/' + sha
      }
    } catch {
      return { status: 'unavailable', message: '暂时无法读取 GitHub 上的 main 分支，请稍后重试。' }
    }
  }

  if (!web.getSettings().enabled) {
    return { status: 'unavailable', message: '请在设置中开启联网访问，再检查公众号。' }
  }
  try {
    const results = await web.search(BUPT_SEARCH, 12)
    const urls = new Map<string, URL>()
    for (const result of results) {
      const url = wechatArticleUrl(result.url)
      if (url) urls.set(url.href, url)
    }
    const articles = await Promise.all(Array.from(urls.values()).slice(0, 6).map(async (url) => {
      try {
        const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
        return response.ok ? readWechatArticle(await response.text(), url) : undefined
      } catch {
        return undefined
      }
    }))
    const latest = articles.filter((item): item is Item => item !== undefined)
      .sort((left, right) => right.publishedAt - left.publishedAt)[0]
    if (latest) return latest
  } catch {
    // Search and article pages may be temporarily unavailable.
  }
  return {
    status: 'unavailable',
    message: '目前没有可用的北邮官微订阅源，公开搜索也未找到可核实的推文。无法判断是否更新。'
  }
}
