import { lookup } from 'node:dns'
import type { LookupFunction } from 'node:net'
import { Agent } from 'undici'
import { isPrivateOrLocalHostname, isSafeFetchUrl } from '@shared/web/rules'

// Validate and return the same addresses to the socket, including addresses behind aliases.
const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0)
    const allowed = addresses.filter((entry) => !options.family || entry.family === options.family)
    const first = allowed[0]
    if (!first || addresses.some(({ address }) => isPrivateOrLocalHostname(address))) {
      return callback(new Error('目标地址不在公共网络'), '', 0)
    }
    if (options.all) return callback(null, allowed)
    callback(null, first.address, first.family)
  })
}

const dispatcher = new Agent({ connect: { lookup: lookupPublicAddress } })
const redirectStatuses = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

export async function fetchPublicUrl(
  rawUrl: string,
  init: RequestInit,
  fetcher: typeof fetch = fetch
): Promise<{ response: Response; url: string }> {
  let target = rawUrl
  for (let redirects = 0; ; redirects += 1) {
    const url = isSafeFetchUrl(target)
    if (!url) throw new Error('仅支持公共网络的 HTTP 或 HTTPS 地址')
    const options = { ...init, redirect: 'manual' as const, dispatcher }
    const response = await fetcher(url, options)
    if (!redirectStatuses.has(response.status)) return { response, url }

    const location = response.headers.get('location')
    await response.body?.cancel()
    if (init.redirect === 'error') throw new Error('数据源发生重定向，请使用最终的 HTTPS 地址')
    if (!location || redirects >= MAX_REDIRECTS) throw new Error('订阅或网页重定向无效')
    target = new URL(location, url).href
  }
}

export async function readLimitedText(
  response: Response,
  maxBytes: number,
  truncate = false
): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let remaining = maxBytes
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      if (value.byteLength > remaining) {
        await reader.cancel()
        if (!truncate) throw new Error('响应内容过大，已跳过')
        return text + decoder.decode(value.subarray(0, remaining), { stream: true })
      }
      text += decoder.decode(value, { stream: true })
      remaining -= value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}
