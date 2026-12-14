import { createHash } from 'node:crypto'
import { isSafeFetchUrl } from '@shared/web/rules'
import { BUPT_AUTH, BUPT_PORTAL, buptListAddress } from '@shared/website'

const unsafePath = /(?:^|[/.;?&=_-])(?:logout|logoff|sign[-_]?out|delete|remove|unsubscribe|login|signin|authorize|oauth2?|callback|token|ticket|session(?:id)?|jsessionid|sso|password|reset|注销|退出)(?:\b|[./;?&=_-]|$)/i
const unsafeParam = /auth|session|token|ticket|pass|cookie|secret|cred|signature|callback|(?:^|_)(?:code|sid|sig|key|state|jwt|saml\w*|relaystate|service|redirect\w*|access\w*|skey)(?:$|_)/i

export function websiteTarget(raw: string, campus = false): URL | undefined {
  const safe = isSafeFetchUrl(raw)
  if (!safe) return
  const url = new URL(safe)
  if (campus && url.origin === BUPT_PORTAL) return url
  if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.port) return
  return url
}

export function allowWebsiteRequest(target: URL, dest: URL, method: string, interactive: boolean, mainFrame: boolean): boolean {
  const read = method === 'GET' || method === 'HEAD'
  if (target.origin === BUPT_PORTAL) {
    if (dest.origin === BUPT_PORTAL) return read
    // Only the identity provider may accept form submissions. Other HTTPS assets are read-only.
    return interactive && dest.protocol === 'https:' && (dest.origin === BUPT_AUTH || (!mainFrame && read))
  }
  return dest.protocol === 'https:' && (interactive || (read && dest.origin === target.origin))
}

const BUPT_LOGIN_FILES = BUPT_AUTH + '/authserver/cas/'
export const BUPT_LOGIN_FRAME = BUPT_LOGIN_FILES + 'login-normal.html'

// The public login UI is a separate document. Never change cookies on the outer
// sign-in page, data requests, form submissions or callbacks.
export function isBuptLoginFile({ method, url, resourceType }: { method: string; url: string; resourceType: string }): boolean {
  if (method !== 'GET' || !url.startsWith(BUPT_AUTH + '/')) return false
  if (resourceType === 'subFrame') return url === BUPT_LOGIN_FRAME
  if (!['stylesheet', 'script', 'image', 'font'].includes(resourceType)) return false
  const path = new URL(url).pathname
  if (resourceType === 'script' && (path === '/js/qrcode.js' || path === '/js/mxsocket.js')) return true
  return /^\/authserver\/cas\/[^;]+\.(?:css|js|woff2?|ttf|svg|ico|png|gif|jpe?g|webp)$/i.test(path)
}

export function withoutHeader<T>(headers: Record<string, T>, name: 'cookie' | 'set-cookie'): Record<string, T> {
  const clean = { ...headers }
  for (const key of Object.keys(clean)) if (key.toLowerCase() === name) delete clean[key]
  return clean
}

export function isBuptQrSocket(url: string, frameUrl: string | undefined): boolean {
  if (!frameUrl?.startsWith(BUPT_AUTH + '/')) return false
  const socket = new URL(url)
  return socket.origin === 'wss://app.bupt.edu.cn' && socket.pathname === '/sock/qrcode' &&
    !socket.username && !socket.password
}

// Never accept a login callback or signed link as a reusable polling address.
export function websiteUrl(raw: string, base?: string): string | undefined {
  try {
    if (raw.length > 2048 || /[\x00-\x20\\]/.test(raw)) return
    const parsed = new URL(raw, base)
    const campus = base ? new URL(base).origin === BUPT_PORTAL : parsed.href === buptListAddress(parsed.href)
    if (parsed.protocol === 'http:' && !campus) parsed.protocol = 'https:'
    const url = websiteTarget(parsed.href, campus)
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
  constructor(readonly kind: 'login' | 'loginFrame' | 'network' | 'list' | 'locked' | 'busy' | 'portal' | 'proxy' | 'tls' | 'timeout') {
    super({
      login: '需要登录或登录已过期，请在本机打开网站完成认证。',
      loginFrame: '北邮登录框未能加载。请检查校园网或学校 VPN 后重新打开网站登录。',
      network: '网站暂时不可达，请检查网址、校园网或学校提供的 VPN。',
      portal: '北邮门户的 HTTPS 连接失败。可在可信校园网内改用北邮原网址。',
      proxy: '无法通过系统代理连接网站，请检查代理和校园网连接。',
      tls: '安全连接或证书校验失败，已停止访问。请核对地址和网络。',
      timeout: '网站响应超时，请检查校园网或学校提供的 VPN 后重试。',
      list: '没有识别到通知列表。请确认已登录，并填写含通知链接的列表页地址。',
      locked: '无法解密已保存的登录，请恢复系统密钥或清除本机登录后重试。',
      busy: '网站正在使用中，请先关闭网站窗口或等待检查完成。'
    }[kind])
  }
}

export function websiteLoadError(error: unknown, address: string): WebsiteError {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (/PROXY|TUNNEL/.test(code)) return new WebsiteError('proxy')
  if (/ERR_CERT|ERR_SSL/.test(code)) return new WebsiteError('tls')
  if (/TIMED_OUT/.test(code)) return new WebsiteError('timeout')
  if (address.startsWith('https:') && buptListAddress(address) && /ERR_CONNECTION_(CLOSED|RESET|REFUSED)/.test(code)) {
    return new WebsiteError('portal')
  }
  return new WebsiteError('network')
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
