import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { BUPT_PORTAL, type WebsiteView } from '@shared/website'
import { WebsiteAnalysis, type SummarizeNotice, type WebsiteAssistant } from './website-ai'
import type { WebsiteBrowser } from './website-browser'
import { baseline, match, readNotice, type StoredNotice } from './website-notices'
import { WebsiteError, websiteRows, websiteUrl } from './website-rules'
import type { WebsiteVault } from './website-vault'

const id = z.string().uuid()
const settings = {
  confirmCampusHttp: z.boolean().optional(),
  name: z.string().trim().max(80), keywords: z.string().trim().max(300),
  intervalMinutes: z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(60), z.literal(1440)]),
  details: z.boolean(), useAssistant: z.boolean().optional()
}
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), url: z.string().trim().max(2048), ...settings }).strict(),
  z.object({ action: z.literal('edit'), id, url: z.string().trim().max(2048).optional(), ...settings }).strict(),
  z.object({ action: z.literal('login'), id }).strict(),
  z.object({ action: z.enum(['open', 'summarize']), id, itemId: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
  z.object({ action: z.literal('clear'), id }).strict(),
  z.object({ action: z.literal('remove'), id }).strict()
])

interface Site extends Omit<WebsiteView, 'updates' | 'recent' | 'checking' | 'browsing'> {
  updates: StoredNotice[]
  recent?: { count: number; notices: StoredNotice[] }
  seen: string[]
  screened?: Record<string, boolean>
  lastAttempt?: number
}

export interface WebsiteRuntime {
  browser: WebsiteBrowser
  vault: Pick<WebsiteVault, 'read' | 'write'>
  summarize?: SummarizeNotice
  assistant?: WebsiteAssistant
}

interface Events {
  changed(): void
  publish(changes: string[]): void
  clock(): number
}

export class WebsiteMonitor {
  private sites: Site[] = []
  private readonly checks = new Set<string>()
  private readonly windows = new Set<string>()
  private stopped = false
  private started = false
  private timer?: NodeJS.Timeout
  private locked = false
  private volatile = false

  constructor(private readonly runtime: WebsiteRuntime, private readonly events: Events) {
    try {
      const stored = runtime.vault.read('sites') as Site[] | undefined
      if (stored === undefined) return
      if (!Array.isArray(stored) || !stored.every(site => id.safeParse(site.id).success &&
        websiteUrl(site.url) === site.url && Array.isArray(site.updates) && Array.isArray(site.seen))) throw new Error()
      this.sites = stored
      for (const site of this.sites) {
        if (site.session === 'memory') {
          site.session = 'none'
          site.requiresLogin = true
          site.lastError = '上次登录仅保存在内存，请重新登录。'
        }
      }
    } catch {
      this.locked = true
    }
  }

  get warning(): string | undefined {
    if (this.locked) return '无法读取本机加密的网站记录。请检查系统账户和加密服务后重启助手，已有记录将保留。'
    if (this.volatile) return '本机加密或写入不可用，本次网站设置和结果暂时仅在内存中。'
    return undefined
  }

  view(): WebsiteView[] {
    const publicNotices = (notices: StoredNotice[]) => notices.map(({ link: _link, ...notice }) => notice)
    return this.sites.map(({ id, url, name, intervalMinutes, keywords, details, useAssistant, aiWarning, lastError, lastSyncAt, session, requiresLogin, updates, recent }) => ({
      id, url, name, intervalMinutes, keywords, details, useAssistant, aiWarning, lastError, lastSyncAt, session, requiresLogin,
      checking: this.checks.has(id), browsing: this.windows.has(id),
      updates: publicNotices(updates),
      recent: recent && { count: recent.count, notices: publicNotices(recent.notices) }
    }))
  }

  private save() {
    this.volatile = !this.runtime.vault.write('sites', this.sites)
    this.events.changed()
    this.schedule()
  }

  action(input: unknown): { ok: boolean; message: string } {
    const parsed = actionSchema.safeParse(input)
    const fail = (message: string) => ({ ok: false, message })
    const ok = (message: string) => ({ ok: true, message })
    if (!parsed.success || this.stopped) return fail('网站设置无效，请检查后重试。')
    if (this.locked) return fail(this.warning!)
    const data = parsed.data
    if (data.action === 'add' || data.action === 'edit') {
      const existing = data.action === 'edit' ? this.sites.find(site => site.id === data.id) : undefined
      if (data.action === 'edit' && !existing) return fail('没有找到这个网站。')
      const url = data.url === undefined ? existing?.url : websiteUrl(data.url)
      if (!url) return fail('请填写有效的通知列表地址，不要包含账号、密钥、登录票据或跳转地址。')
      const campusLogin = url !== existing?.url && new URL(url).origin === BUPT_PORTAL
      if (campusLogin && !data.confirmCampusHttp) return fail('北邮门户使用 HTTP，请先确认网络可信。')
      if (existing && this.busy(existing)) return fail(new WebsiteError('busy').message)
      if (this.sites.some(site => site !== existing && site.url === url)) return fail('已添加该网址，请直接编辑现有网站。')
      const keywords = [...new Set(data.keywords.split(/[,，、;；\n]/).map(word => word.trim()).filter(Boolean))]
      if (keywords.length > 20) return fail('最多设置 20 个关键词。')
      const useAssistant = data.useAssistant === true
      const fields = { url, keywords, name: data.name || new URL(url).hostname, intervalMinutes: data.intervalMinutes, details: data.details, useAssistant }
      if (existing && url === existing.url) {
        const rescreen = existing.keywords.join('\n') !== keywords.join('\n') || !!existing.useAssistant !== useAssistant
        if (rescreen) {
          delete existing.screened
          delete existing.aiWarning
        }
        Object.assign(existing, fields)
        this.save()
        if (rescreen && !existing.requiresLogin) {
          void this.run([existing])
          return ok('已更新筛选设置，正在重新检查通知列表。')
        }
        return ok('已更新网站设置。')
      }
      const site: Site = { ...fields, id: existing?.id ?? randomUUID(), session: 'none', updates: [], seen: [] }
      if (existing) {
        if (new URL(existing.url).origin !== new URL(url).origin) {
          // Never replay an HTTPS cookie in a different origin, even on the same hostname.
          if (existing.session !== 'none') return fail('切换网站或协议前，请先清除原网站的本机登录。')
          try { this.runtime.browser.clear(existing.id) }
          catch { return fail('不能清除旧会话，网址未更改。') }
        } else {
          site.session = existing.session
        }
        this.sites[this.sites.indexOf(existing)] = site
      } else {
        this.sites.unshift(site)
      }
      this.save()
      if (campusLogin) {
        void this.browse(site)
        return ok('请在北邮统一身份认证页面登录。')
      }
      void this.run([site])
      return ok('网址已保存，正在读取通知列表。')
    }
    const site = this.sites.find(row => row.id === data.id)
    if (!site) return fail('没有找到这个网站。')
    if (data.action === 'remove' || data.action === 'clear') {
      try {
        this.runtime.browser.clear(site.id)
      } catch {
        return fail('无法清除本机加密登录，请检查目录权限并重试。')
      }
      // Replacing the object also invalidates late results of an outstanding check or sign-in.
      this.sites = data.action === 'remove' ? this.sites.filter(row => row !== site) :
        this.sites.map(row => row !== site ? row : {
          ...site, requiresLogin: true, session: 'none', lastError: '已清除本机登录，自动检查已暂停。'
        })
      this.save()
      if (this.volatile) return fail('已清除登录，但网站设置未能保存，请检查本机加密和目录权限。')
      return ok(data.action === 'remove' ? '已移除网站和本机登录。' : '已清除该网站的本机登录。')
    }
    if (this.busy(site)) return fail(new WebsiteError('busy').message)
    if (data.action === 'login') {
      void this.browse(site)
      return ok('请核对窗口顶部的域名，完成登录后关闭窗口，助手会自动检查。')
    }
    const notice = site.updates.find(item => item.id === data.itemId) ?? site.recent?.notices.find(item => item.id === data.itemId)
    if (!notice) return fail('没有找到这条通知。')
    if (data.action === 'summarize') {
      if (!site.useAssistant || !site.details || site.requiresLogin) return fail('请先完成登录并开启助手 AI 和正文读取。')
      void this.run([site], { summarize: notice })
      return ok('正在生成通知摘要。')
    }
    void this.browse(site, notice.link)
    return ok('已请求打开原文。')
  }

  private busy(site: Site) {
    return this.checks.has(site.id) || this.windows.has(site.id)
  }

  private active(site: Site) {
    return !this.stopped && this.sites.includes(site)
  }

  private async browse(site: Site, link?: string) {
    this.windows.add(site.id)
    this.events.changed()
    try {
      await this.runtime.browser.open(site, link)
      this.windows.delete(site.id)
      if (!link && this.active(site)) await this.run([site], { login: true })
    } catch (error) {
      if (this.active(site)) {
        const failure = this.error(error)
        site.lastError = failure.message
        if (failure.kind === 'loginFrame') site.requiresLogin = true
        this.save()
      }
    } finally {
      this.windows.delete(site.id)
      if (!this.stopped) this.events.changed()
      this.schedule()
    }
  }

  has(sourceId?: unknown): boolean {
    return this.sites.some(site => sourceId === undefined || site.id === sourceId)
  }

  check(sourceId: unknown, changes: string[]): Promise<number> {
    return this.run(this.sites.filter(site => sourceId === undefined || site.id === sourceId), { batch: changes })
  }

  private async run(sites: Site[], { login = false, batch, summarize }: {
    login?: boolean; batch?: string[]; summarize?: StoredNotice
  } = {}): Promise<number> {
    let failed = 0
    const changes = batch ?? []
    for (const site of sites) {
      if (!this.active(site)) continue
      if (this.busy(site)) { failed++; continue }
      this.checks.add(site.id)
      this.events.changed()
      try {
        const analysis = new WebsiteAnalysis(this.runtime.summarize,
          site.useAssistant === true ? this.runtime.assistant : undefined, () => this.active(site))
        if (summarize) {
          const result = await readNotice(this.runtime.browser, { ...site, keywords: [] }, summarize, analysis, () => this.active(site))
          if (this.active(site) && result) {
            Object.assign(summarize, result)
            site.aiWarning = analysis.warning
          }
          continue
        }
        const count = await this.sync(site, login, analysis)
        if (count && this.active(site)) changes.push('网站有 ' + count + ' 条新通知')
      } catch (error) {
        if (!this.active(site)) continue
        failed++
        const failure = this.error(error)
        site.lastError = failure.message
        if (failure.kind === 'login' || failure.kind === 'locked') {
          if (!site.requiresLogin) changes.push('网站登录需要重新确认')
          site.requiresLogin = true
        }
      } finally {
        this.checks.delete(site.id)
        if (this.active(site)) {
          if (!summarize) site.lastAttempt = this.events.clock()
          this.save()
        } else if (!this.stopped) {
          this.events.changed()
        }
      }
    }
    if (!batch && !this.stopped && changes.length) this.events.publish(changes)
    return failed
  }

  private error(err: unknown): WebsiteError {
    return err instanceof WebsiteError ? err : new WebsiteError('network')
  }

  private async sync(site: Site, login: boolean, analysis: WebsiteAnalysis): Promise<number> {
    const { browser } = this.runtime
    const rows = websiteRows(await browser.read(site), site.url)
    const active = () => this.active(site)
    if (!active()) return 0
    const first = site.lastSyncAt === undefined
    const seen = new Set(site.seen)
    const fresh = rows.filter(row => !seen.has(row.id))
    const batch = first ? rows : fresh.slice(0, site.details ? 5 : 100)
    const history = site.updates.filter(notice => !notice.baseline)
    const published = new Set(history.map(notice => notice.id))
    const candidates = rows.filter(row => !published.has(row.id) && !match(row.title, site.keywords))
    const screened = await analysis.screen(site.keywords, candidates, site.screened)
    const next: StoredNotice[] = []
    if (!first) {
      for (const row of batch) {
        if (!active()) return 0
        const notice = await readNotice(browser, site, row, analysis, active, screened[row.id])
        if (notice) next.push(notice)
      }
    }
    if (!active()) return 0
    if (login || site.session !== 'none') site.session = await browser.remember(site)
    if (!active()) return 0
    // Reuse manually requested summaries, without carrying over old match labels.
    const summaries = new Map<string, StoredNotice>()
    for (const { baseline: _old, semantic: _match, ...notice } of [...(site.recent?.notices ?? []), ...site.updates]) {
      if (notice.summary) summaries.set(notice.id, notice)
    }
    const current = rows.map(row => summaries.get(row.id) ?? row)
    const existingRows = current.filter(row => (first || seen.has(row.id)) && !published.has(row.id))
    site.updates = [...next, ...history, ...baseline(existingRows, site, screened)].slice(0, 20)
    site.recent = { count: rows.length, notices: current.slice(0, 3) }
    site.screened = site.useAssistant ? screened : undefined
    site.aiWarning = analysis.warning
    site.seen = [...batch.map(row => row.id), ...site.seen].slice(0, 500)
    site.lastSyncAt = this.events.clock()
    delete site.requiresLogin
    delete site.lastError
    return next.length
  }

  start() {
    this.started = true
    this.schedule()
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer)
    if (!this.started || this.stopped) return
    const now = this.events.clock()
    const due = (site: Site) => Math.min(site.lastAttempt ?? 0, now) + site.intervalMinutes * 60_000
    const enabled = this.sites.filter(site => site.intervalMinutes && !site.requiresLogin && !this.busy(site))
    if (!enabled.length) return
    const delay = Math.max(0, Math.min(...enabled.map(due)) - now)
    this.timer = setTimeout(() => {
      void this.run(enabled.filter(site => due(site) <= this.events.clock() && !site.requiresLogin))
    }, delay)
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.runtime.browser.stop()
  }
}
