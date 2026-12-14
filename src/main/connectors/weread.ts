import { createHash, randomInt, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { WE_READ_ACCOUNTS, type WechatArticle, type WechatLatest, type WeReadAccount } from '@shared/connectors'
import { fetchPublicUrl, readLimitedText } from '../web/public-fetch'
import { BROWSER_HEADERS } from '../web/web-service'
import type { WeReadSession, WeReadSessionStore } from './weread-session'

const origin = 'https://i.weread.qq.com'

type Chapter = { reviewId: string; createTime: number }
type Target = WeReadAccount | { name: string }
type Article = { mp_name?: string; doc_url?: string; title?: string; time?: number }
interface Reply {
  errcode?: number
  errCode?: number
  signature?: string
  timeStamp?: number
  qrcode?: { qrcodebase64?: string }
  uuid?: string
  wx_errcode?: number
  wx_code?: string
  accessToken?: string
  vid?: number
  skey?: string
  data?: Chapter[]
  reviewId?: string
  review?: { reviewId?: string; mpInfo?: Article }
}

class ReaderError extends Error {}

function mpNumber(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return
  const raw = String(value)
  const id = raw.replace(/^MP_WXS_/, '')
  if (/^[1-9]\d{0,15}$/.test(id)) return id
  if (!/^[\w+/]{2,22}={0,2}$/.test(raw)) return
  const decoded = Buffer.from(raw, 'base64').toString()
  return /^[1-9]\d{0,15}$/.test(decoded) && Buffer.from(decoded).toString('base64') === raw ? decoded : undefined
}

export function isWeReadAccount(value: WeReadAccount): boolean {
  const id = mpNumber(value?.biz)
  return !!id && value.biz === Buffer.from(id).toString('base64') && typeof value.name === 'string' &&
    (value.alias === undefined || typeof value.alias === 'string' && value.alias.length <= 100) &&
    !!value.name.trim() && value.name.length <= 100 && (value.id === 'weread:' + id ||
      WE_READ_ACCOUNTS.some(item => item.id === value.id && item.biz === value.biz && item.name === value.name))
}

// WeRead groups account cards, books and article metadata differently. Match the publisher on the same record.
function searchAccount(data: unknown, name: string): WeReadAccount | undefined {
  const matches = new Set<string>()
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return
    const row = value as Record<string, unknown>
    const book = typeof row.bookId === 'string' && row.bookId.startsWith('MP_WXS_')
    const publisher = row.mp_name ?? row.mpName ?? row.nickname ?? row.name ?? (book ? row.title : undefined)
    if (typeof publisher === 'string' && publisher.trim().normalize() === name) {
      const link = typeof row.doc_url === 'string' ? row.doc_url.replaceAll('&amp;', '&') : ''
      const id = mpNumber(book ? row.bookId : undefined) ?? mpNumber(row.biz ?? row.__biz ?? row.fakeid) ??
        mpNumber(URL.canParse(link) ? new URL(link).searchParams.get('__biz') : undefined) ?? mpNumber(row.mp_id ?? row.mpId)
      if (id) matches.add(id)
    }
    for (const child of Object.values(row)) visit(child)
  }
  visit(data)
  if (matches.size > 1) throw new ReaderError('微信读书找到多个同名账号，无法确认「' + name + '」的身份，未添加。')
  const [id] = matches
  return id ? { id: 'weread:' + id, name, biz: Buffer.from(id).toString('base64') } : undefined
}

function failure(error: unknown): WechatLatest {
  return { ok: false, message: error instanceof ReaderError ? error.message : '微信读书暂时无法连接，请稍后重试。' }
}

function articleLink(raw: string, account: WeReadAccount): string {
  const url = new URL(raw.replace(/&amp;/g, '&'))
  if (url.hostname !== 'mp.weixin.qq.com' || url.username || url.password || url.port ||
      !['https:', 'http:'].includes(url.protocol) || !/^\/s(?:\/[\w-]+)?$/.test(url.pathname) ||
      (url.searchParams.has('__biz') && url.searchParams.get('__biz') !== account.biz) ||
      (url.pathname === '/s' && (!/^\d+$/.test(url.searchParams.get('mid') ?? '') || !url.searchParams.has('__biz')))) {
    throw new ReaderError('微信原文链接与「' + account.name + '」账号不匹配。')
  }
  url.protocol = 'https:'
  return url.href
}

function timestamp(value: unknown): number | undefined {
  const raw = Number(value)
  const ms = raw < 1e12 ? raw * 1000 : raw
  return Number.isSafeInteger(ms) && ms >= 1e12 && ms <= Date.now() ? ms : undefined
}

// A missing article page only prevents time verification. Conflicting identities must still fail.
async function publicationTime(link: string, account: WeReadAccount, signal: AbortSignal): Promise<number | undefined> {
  const expected = new URL(link)
  let html: string
  try {
    const page = await fetchPublicUrl(link, {
      headers: BROWSER_HEADERS, signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    })
    const target = new URL(page.url)
    if (!page.response.ok || target.origin !== expected.origin || !/^\/s(?:\/[\w-]+)?$/.test(target.pathname)) {
      await page.response.body?.cancel()
      return
    }
    for (const field of ['__biz', 'mid', 'idx']) {
      const value = target.searchParams.get(field)
      const original = field === '__biz' ? account.biz : expected.searchParams.get(field)
      if (value && original && original !== value) {
        await page.response.body?.cancel()
        throw new ReaderError('微信原文跳转到了其他账号或文章。')
      }
    }
    html = await readLimitedText(page.response, 8_000_000, true)
  } catch (error) {
    if (error instanceof ReaderError) throw error
    return
  }
  const publisher = html.match(/\b(?:var|let|const)\s+biz\s*=\s*(?:["']{2}\s*\|\|\s*)?["']([\w+/=]+)["']/)?.[1]
  const mid = html.match(/\b(?:var|let|const)\s+mid\s*=\s*["']?(\d+)\b/)?.[1]
  const idx = html.match(/\b(?:var|let|const)\s+idx\s*=\s*["']?(\d+)\b/)?.[1]
  if ((publisher && publisher !== account.biz) ||
      (mid && expected.searchParams.has('mid') && mid !== expected.searchParams.get('mid')) ||
      (idx && expected.searchParams.has('idx') && idx !== expected.searchParams.get('idx'))) {
    throw new ReaderError('微信原文与「' + account.name + '」目录中的账号或文章编号不匹配。')
  }
  if (!publisher) return
  const ct = html.match(/\b(?:var|let|const)\s+ct\s*=\s*["']?(\d{10}|\d{13})\b/)?.[1]
  const created = html.match(/\b(?:var|let|const)\s+create_time\s*=\s*["']?(\d{10}|\d{13})\b/)?.[1]
  return timestamp(ct) ?? timestamp(created)
}

function authHeaders({ vid, accessToken, skey, deviceId }: WeReadSession): Record<string, string> {
  return { vid, accessToken, skey, deviceId, Cookie: 'wr_vid=' + vid + '; wr_skey=' + skey }
}

// Only the main process handles session secrets. Startup restores local state without polling.
export class WeRead {
  private auth?: Record<string, string>
  private pending?: { id: string; controller: AbortController; expires: number; account: Target }
  private active = false
  private initialized = false
  private saved = false
  private readonly verified = new Map<WeReadAccount['id'], { reviewId: string; link: string; time: number }>()

  constructor(
    private readonly store?: WeReadSessionStore,
    private readonly add?: (account: WeReadAccount) => boolean,
    private readonly onArticle?: (account: WeReadAccount, article: WechatArticle) => void
  ) {
    const session = store?.load()
    if (session) {
      this.auth = authHeaders(session)
      this.saved = true
    }
  }

  private releaseSession(): void {
    this.auth = undefined
    this.saved = false
    this.initialized = false
    this.verified.clear()
  }

  stop(): void {
    this.pending?.controller.abort()
    this.pending = undefined
    this.releaseSession()
  }

  private async request(url: string, signal: AbortSignal, body?: object, headers?: Record<string, string>): Promise<Reply> {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-cache', ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal, redirect: 'error'
    })
    const stage = url.includes('/mp/chapters') ? '读取目录' : url.includes('/review/') ? '读取原文' :
      url.includes('/mobileSync') ? '初始化' : url.includes('/store/search') ? '搜索公众号' : '登录'
    const value = await response.json().catch(() => null) as Reply | null
    const code = Number(value?.errcode ?? value?.errCode ?? 0)
    if (code === -2041) {
      throw new ReaderError('微信读书暂未提供该账号的数据（' + stage + '，-2041）。可在手机微信读书中打开该公众号的文章后再试。')
    }
    if (code === -2010 || (response.status === 401 && !url.includes('/store/search'))) {
      if (headers && headers === this.auth) {
        this.releaseSession()
        this.store?.clear()
      }
      throw new ReaderError('微信读书授权无效，请重新点击查询并扫码。')
    }
    if (!response.ok || !value || (headers && code)) {
      throw new ReaderError('微信读书' + stage + '失败（HTTP ' + response.status + (code ? '，' + code : '') + '），请稍后重试。')
    }
    return value
  }

  private async begin(account: Target): Promise<WechatLatest> {
    const signal = AbortSignal.timeout(15000)
    const ticket = await this.request(origin + '/wxticket?nonceStr=weread', signal)
    if (!ticket.signature || !ticket.timeStamp) throw new ReaderError('暂时无法启动微信读书登录。')
    const params = new URLSearchParams({
      appid: 'wxab9b71ad2b90ff34', scope: 'snsapi_userinfo', noncestr: 'weread',
      signature: ticket.signature, timestamp: String(ticket.timeStamp)
    })
    const qr = await this.request('https://open.weixin.qq.com/connect/sdk/qrconnect?' + params, signal)
    const image = qr.qrcode?.qrcodebase64
    if (!qr.uuid || !image || !/^[a-zA-Z0-9+/=]+$/.test(image)) throw new ReaderError('微信读书未返回有效二维码。')
    this.pending?.controller.abort()
    this.pending = { id: qr.uuid, controller: new AbortController(), expires: Date.now() + 180000, account }
    return { ok: false, qr: 'data:image/jpeg;base64,' + image, message: '用手机微信扫码并确认登录微信读书，确认后查询「' + account.name + '」最新推文。' }
  }

  private async confirm(): Promise<WechatLatest> {
    const login = this.pending
    if (!login) throw new ReaderError('二维码已失效，请重新查询。')
    const signal = login.controller.signal
    const url = 'https://long.open.weixin.qq.com/connect/l/qrconnect?f=json&uuid=' + encodeURIComponent(login.id)
    while (Date.now() < login.expires) {
      const status = await this.request(url, AbortSignal.any([signal, AbortSignal.timeout(35000)])).catch(error => {
        if (error instanceof Error && error.name === 'TimeoutError') return undefined
        throw error
      })
      if (!status) continue
      const code = status.wx_errcode ?? status.errcode
      if (code === 405 && status.wx_code) {
        const deviceId = randomUUID().replaceAll('-', '')
        const timestamp = Date.now()
        const random = randomInt(1000)
        const session = await this.request(origin + '/login', AbortSignal.any([signal, AbortSignal.timeout(15000)]), {
          code: status.wx_code, deviceId, timestamp, random, installId: randomUUID(),
          signature: createHash('sha256').update(String(timestamp) + deviceId + random).digest('hex'),
          deviceName: 'AI Schedule', deviceType: 1, isFromQrcode: 1, wxToken: 1,
          trackId: '', virtualChannelId: '', appFirstInstall: 0, isAutoLogout: 0
        })
        if (!session.vid || !session.accessToken) throw new ReaderError('微信读书登录未完成，请重新扫码。')
        signal.throwIfAborted()
        const loginState = {
          vid: String(session.vid), accessToken: session.accessToken,
          skey: session.skey || session.accessToken, deviceId
        }
        this.initialized = false
        this.auth = authHeaders(loginState)
        this.saved = this.store?.save(loginState) ?? false
        return this.readLatest(this.auth, login.account)
      }
      if (code !== 404 && code !== 408) break
      await delay(1500, undefined, { signal })
    }
    throw new ReaderError('扫码已过期或取消，请重新查询。')
  }

  private async resolve(auth: Record<string, string>, name: string, signal: AbortSignal): Promise<WeReadAccount> {
    const preset = WE_READ_ACCOUNTS.find(item => item.name === name)
    if (preset) return preset
    // Search publishers first, then look for the exact publisher in article results.
    for (const scope of ['2', '4']) {
      if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
      const params = new URLSearchParams({ keyword: name, scope, maxIdx: '0', count: '15' })
      const data = await this.request(origin + '/store/search?' + params, signal, undefined, auth)
      const account = searchAccount(data, name)
      if (account || scope === '2') await delay(2500)
      if (account) return account
    }
    throw new ReaderError('微信读书没有找到全称为「' + name + '」的公众号。请核对全称，未收录的账号暂时无法添加。')
  }

  private async readLatest(auth: Record<string, string>, target: Target): Promise<WechatLatest> {
    const signal = AbortSignal.timeout(45000)
    if (!this.initialized) {
      await this.request(origin + '/mobileSync', signal, { inBackground: 0 }, auth)
      if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
      this.initialized = true
      await delay(2500)
    }
    if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
    const account = 'biz' in target ? target : await this.resolve(auth, target.name, signal)
    if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
    const article = await this.article(auth, account, signal)
    if (!article.ok) return article
    if (!('biz' in target) && !this.add?.(account)) throw new ReaderError('无法保存公众号，请检查列表是否重复或资料目录是否可写。')
    this.onArticle?.(account, article)
    return 'biz' in target ? article : { ...article, accountId: account.id }
  }

  private async article(auth: Record<string, string>, account: WeReadAccount, signal: AbortSignal): Promise<WechatLatest> {
    const bookId = 'MP_WXS_' + Buffer.from(account.biz, 'base64').toString('ascii')
    const list = await this.request(origin + '/mp/chapters?bookId=' + bookId + '&count=10&synckey=0', signal, undefined, auth)
    if (!Array.isArray(list.data) || !list.data.length) throw new ReaderError('微信读书暂无「' + account.name + '」目录数据，请稍后重试。')
    const newest = list.data.reduce((a, b) => Number(b.createTime) > Number(a.createTime) ? b : a)
    if (!newest.reviewId?.startsWith(bookId + '_')) throw new ReaderError('目录账号不匹配。')
    await delay(2500)
    if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
    const detail = await this.request(origin + '/review/single?commentsCount=0&likesCount=0&reviewId=' +
      encodeURIComponent(newest.reviewId), signal, undefined, auth)
    const info = detail.review?.mpInfo
    const id = detail.reviewId ?? detail.review?.reviewId
    if (auth !== this.auth || (id && id !== newest.reviewId) || info?.mp_name?.trim().normalize() !== account.name || !info.doc_url || !info.title?.trim()) {
      throw new ReaderError('未能核实「' + account.name + '」最新一篇的账号、标题或原文链接。')
    }
    const link = articleLink(info.doc_url, account)
    const title = info.title.trim()
    // Always refresh the directory and detail. Only the same article's publication time is immutable.
    const verified = this.verified.get(account.id)
    if (verified?.reviewId === newest.reviewId && verified.link === link) {
      return { ok: true, title, link, time: verified.time }
    }
    const time = await publicationTime(link, account, signal)
    if (auth !== this.auth) throw new ReaderError('已断开微信读书。')
    if (!time) {
      const directoryTime = timestamp(newest.createTime) ?? timestamp(info.time)
      return { ok: true, title, link, time: null, directoryTime }
    }
    this.verified.set(account.id, { reviewId: newest.reviewId, link, time })
    return { ok: true, time, title, link }
  }

  get connected(): boolean {
    return !!this.auth
  }

  async latest(account: Target = WE_READ_ACCOUNTS[0]): Promise<WechatLatest> {
    if (this.active) return { ok: false, message: '请先完成当前查询。' }
    this.active = true
    try {
      return await (this.auth ? this.readLatest(this.auth, account) : this.begin(account))
    } catch (error) {
      return failure(error)
    } finally {
      this.active = false
    }
  }

  async action(action: unknown): Promise<boolean | WechatLatest> {
    if (action === 'status') return this.connected
    if (action === 'saved') return !!this.auth && this.saved
    if (action === 'cancel') {
      if (!this.auth) this.pending?.controller.abort()
      return !!this.auth
    }
    if (action === 'disconnect') {
      if (this.auth) {
        try {
          this.store?.clear()
        } catch {
          return { ok: false, message: '无法清除本机登录，请检查资料目录写入权限后重试。' }
        }
      }
      this.stop()
      return false
    }
    if (action !== 'confirm' || this.active) return false
    this.active = true
    try {
      return await this.confirm()
    } catch (error) {
      return this.pending?.controller.signal.aborted || !this.pending
        ? { ok: false, message: '已取消扫码。' } : failure(error)
    } finally {
      this.active = false
      this.pending = undefined
    }
  }
}
