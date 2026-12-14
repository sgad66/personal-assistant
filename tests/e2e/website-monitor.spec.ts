import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { PaBridge } from '@shared/ipc-contracts'

// Serve a synthetic site entirely inside the isolated Electron session.
async function fakeCampus(desktop: ElectronApplication) {
  await desktop.evaluate(({ app }) => {
    const fixture = { updated: false, expire: false }
    Object.assign(globalThis, { campusFixture: fixture })
    app.on('session-created', partition => {
      if (partition.getStoragePath()) return
      partition.protocol.handle('https', async req => {
        const url = new URL(req.url)
        if (url.hostname !== 'campus.example') return new Response('', { status: 404 })
        const loggedIn = (await partition.cookies.get({ url: url.href })).some(c => c.name === 'session' && c.value === 'fixture-on-device')
        const signIn = '<title>登录</title><input type="password"><button onclick="document.cookie=\'session=fixture-on-device; Path=/; Secure; SameSite=Lax\'; location.reload()">测试登录</button>'
        const first = '<li><a href="/info/1.html">上期竞赛通知</a><span>2026-11-11</span></li>'
        const second = '<li><a href="/info/2.html">新一期竞赛通知</a><span>2026-12-14</span></li>'
        const list = '<ul>' + (fixture.updated ? second : '') + first + '</ul>'
        const detail = '<article>通信竞赛报名截止时间：2026年12月20日 16:30。请认真阅读相关要求，准备好参赛材料后按通知指定的方式提交报名信息，逾期不再受理。</article>'
        const html = !loggedIn || fixture.expire ? signIn : url.pathname.startsWith('/info/') ? detail : list
        return new Response('<!doctype html><html><meta charset="utf-8">' + html + '</html>',
          { headers: { 'content-type': 'text/html; charset=utf-8' } })
      })
    })
  })
}

test('网站监听 · 手动认证、加密恢复、列表变化、待办和清除', async () => {
  test.setTimeout(150000)
  const root = mkdtempSync(join(tmpdir(), 'pa-campus-'))
  const profile = join(root, 'profile')
  const local = join(root, 'local')
  mkdirSync(profile)
  mkdirSync(local)
  writeFileSync(join(profile, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const failures: string[] = []
  try {
    for (const restart of [false, true]) {
      const app = await electron.launch({
        args: ['--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '.'],
        env: { ...process.env, LOCALAPPDATA: local, PA_USER_DATA: profile, PA_SHARED_DIR: join(root, 'shared'), PA_SPLASH_MS: '100' }
      })
      try {
        await fakeCampus(app)
        const page = app.windows().find(w => w.url().startsWith('file:')) ??
          await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
        page.on('pageerror', err => failures.push(err.message))
        if (!restart) await page.getByText('跳过教程', { exact: true }).click()
        await page.locator('.side-pages [data-page="station"]').click()
        const sites = page.getByRole('region', { name: '网站监听' })
        const button = (name: string) => sites.getByRole('button', { name, exact: true })
        const shot = async (name: string) => {
          expect(await sites.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
          if (process.env.PA_TEST_SCREENSHOTS) await sites.screenshot({
            animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png'), timeout: 10000
          })
        }
        await expect(sites).toBeVisible()
        if (!restart) {
          await button('添加网站').click()
          await button('填入北邮校园门户').click()
          const url = sites.getByLabel('通知列表网址')
          await expect(url).toHaveValue(/my\.bupt\.edu\.cn\/list.jsp\?.*wbtreeid=1154/)
          await page.setViewportSize({ width: 1280, height: 840 })
          await shot('website-add')
          await url.fill('https://campus.example/list.jsp?token=test')
          await button('添加并检查').click()
          await expect(sites.getByRole('alert')).toContainText('登录票据')
          await url.fill('https://campus.example/list.jsp')
          await sites.getByLabel('网站名称').fill('示例校园门户')
          await sites.getByLabel('关注关键词').fill('竞赛，选课')
          await sites.getByLabel('网站检查频率').selectOption('0')
          await button('添加并检查').click()
          await expect(sites.getByText('待登录', { exact: true })).toBeVisible()
          const opened = app.waitForEvent('window')
          await button('打开网站登录').click()
          const login = await opened
          await expect(login.getByText('测试登录')).toBeVisible()
          expect(await login.evaluate(() => 'pa' in globalThis || 'require' in globalThis)).toBe(false)
          const isolated = await app.evaluate(({ BrowserWindow }) => {
            const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('https://campus.example'))
            return win?.webContents.session.getStoragePath() === null && !win.webContents.session.isPersistent()
          })
          expect(isolated).toBe(true)
          await login.getByText('测试登录').click()
          await expect(login.getByText('上期竞赛通知')).toBeVisible()
          await login.close()
          await expect(sites.getByText('首次记录', { exact: false })).toBeVisible()
          await expect(sites.getByText('登录状态已在本机加密保存')).toBeVisible()
          const view = await page.evaluate(() => (globalThis as typeof globalThis & { pa: PaBridge }).pa.connectors.getView())
          expect(JSON.stringify(view)).not.toContain('fixture-on-device')
          expect(readFileSync(join(profile, 'connectors.json'), 'utf8')).not.toMatch(/campus\.example|fixture-on-device/)
          const path = join(local, 'PersonalAssistant', 'website-sessions')
          const dir = join(path, readdirSync(path)[0]!)
          expect(readdirSync(dir)).toHaveLength(2)
          for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file)).includes('fixture-on-device')).toBe(false)
        } else {
          await expect(sites.getByText('上期竞赛通知', { exact: false })).toBeVisible()
          await app.evaluate(() => { (globalThis as typeof globalThis & { campusFixture: { updated: boolean } }).campusFixture.updated = true })
          await button('检查网站').click()
          const notice = sites.locator('.website-notice').filter({ hasText: '新一期竞赛通知' })
          await expect(notice.getByText(/截止时间参考/)).toContainText('2026年12月20日 16:30')
          await expect(sites.getByText('登录状态已在本机加密保存')).toBeVisible()
          await page.setViewportSize({ width: 1150, height: 840 })
          await shot('website-list')
          await page.setViewportSize({ width: 480, height: 840 })
          await notice.getByRole('button', { name: '加入待办' }).click()
          await expect(notice.getByLabel('截止时间（可选）')).toHaveValue('2026-12-20T16:30')
          await shot('website-narrow')
          const todos = () => page.evaluate(() => localStorage.getItem('pa-home-assignments-v1') ?? '[]')
          expect(await todos()).not.toContain('新一期竞赛通知')
          await notice.getByRole('button', { name: '确认加入待办' }).click()
          expect(await todos()).toContain('新一期竞赛通知')
          await button('检查网站').click()
          await expect(notice).toHaveCount(1)
          await expect(button('检查网站')).toBeEnabled()
          await button('清除本机登录').click()
          await button('确认清除登录').click()
          await expect(sites.getByText(/自动检查已暂停/)).toBeVisible()
          await button('检查网站').click()
          await expect(sites.getByText(/登录已过期/)).toBeVisible()
          await button('移除网站 示例校园门户').click()
          await button('确认移除网站').click()
          await expect(sites.getByText('示例校园门户')).toHaveCount(0)
          expect(existsSync(join(profile, 'website-sessions'))).toBe(false)
          const path = join(local, 'PersonalAssistant', 'website-sessions')
          expect(readdirSync(join(path, readdirSync(path)[0]!))).toEqual(['website-session-sites.enc'])
        }
      } finally {
        await app.close()
      }
    }
    expect(failures).toEqual([])
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
