import { createHash } from 'node:crypto'
import { isSafeFetchUrl } from '@shared/web/rules'

const unsafePath = /(?:^|[/.;?&=_-])(?:logout|logoff|sign[-_]?out|delete|remove|unsubscribe|login|signin|authorize|oauth2?|callback|token|ticket|session(?:id)?|jsessionid|sso|password|reset|注销|退出)(?:\b|[./;?&=_-]|$)/i
const unsafeParam = /auth|session|token|ticket|pass|cookie|secret|cred|signature|callback|(?:^|_)(?:code|sid|sig|key|state|jwt|saml\w*|relaystate|service|redirect\w*|access\w*|skey)(?:$|_)/i

export function httpsTarget(raw: string): URL | undefined {
  const safe = isSafeFetchUrl(raw)
  if (!safe) return
  const url = new URL(safe)
  if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.port) return
  return url
}

// Never accept a login callback or signed link as a reusable polling address.
export function websiteUrl(raw: string, base?: string): string | undefined {
  try {
    if (raw.length > 2048 || /[\x00-\x20\\]/.test(raw)) return
    const url = httpsTarget(new URL(raw.replace(/^http:\/\//i, 'https://'), base).href)
    if (!url || (base && url.origin !== new URL(base).origin) || (!base && url.hash)) return
    url.hash = ''
    if (unsafePath.test(decodeURIComponent(url.pathname)) || /[a-zA-Z0-9_-]{48,}/.test(url.pathname)) return
    for (const [key, value] of [...url.searchParams]) {
      if (/^(?:utm_\w+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
      else if (unsafeParam.test(key) || unsafePath.test(value) || !/^[\w.-]{1,48}$/.test(key) ||
        !/^[\p{L}\d_.~-]{0,64}$/u.test(value) || /^[\w-]{40,}$/.test(value)) return
    }
    return url.href
  } catch {
    return undefined
  }
}

export class WebsiteError extends Error {
  constructor(readonly kind: 'login' | 'network' | 'list' | 'locked' | 'busy') {
    super({
      login: '需要登录或登录已过期，请在本机打开网站完成认证。',
      network: '网站暂时不可达，请检查 HTTPS 地址、校园网或学校提供的 VPN。',
      list: '没有识别到通知列表。请确认已登录，并填写含通知链接的列表页地址。',
      locked: '无法解密已保存的登录，请恢复系统密钥或清除本机登录后重试。',
      busy: '网站正在使用中，请先关闭网站窗口或等待检查完成。'
    }[kind])
  }
}

export interface RawLink { href: string; title: string; date?: string; row?: boolean }
export interface WebsitePage { links: RawLink[]; body: string; login: boolean }
export interface WebsiteRow { id: string; title: string; link: string; date?: string }

export function websiteRows(page: WebsitePage, url: string): WebsiteRow[] {
  if (page.login) throw new WebsiteError('login')
  const rows = new Map<string, WebsiteRow>()
  const dated = new Set<string>()
  for (const anchor of page.links) {
    const link = websiteUrl(anchor.href, url)
    const title = anchor.title.trim().replace(/\s+/g, ' ').slice(0, 200)
    if (!link || link === url || title.length < 3 || rows.has(link) ||
      /^(?:首页|上一页|下一页|更多|联系我们|返回|[0-9\s./-]+$)|登录|注销|退出|修改密码/i.test(title) ||
      /\.(?:docx?|pdf|zip|rar|xlsx?|png|jpe?g|exe|mp4)$/i.test(new URL(link).pathname)) continue
    const date = anchor.date?.match(/(?:20\d{2}[-./年])?\d{1,2}[-./月]\d{1,2}日?/)?.[0]
    if (date) dated.add(link)
    else if (!anchor.row && !/\/(?:info|news|article|content|detail|notice|show)[/._-]|\d+\.(?:s?html?|jsp)|[?&](?:id|newsid)=/i.test(link)) continue
    const id = createHash('sha256').update(JSON.stringify([link, title, date])).digest('hex')
    rows.set(link, { id, link, title, date })
  }
  const items = [...rows.values()].filter(row => !dated.size || dated.has(row.link)).slice(0, 100)
  if (!items.length) throw new WebsiteError('list')
  return items
}
