import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { PaBridge } from '@shared/ipc-contracts'

// Serve a synthetic site entirely inside the isolated Electron session.
async function fakeCampus(desktop: ElectronApplication, attachment: string) {
  await desktop.evaluate(({ app }, document) => {
    const fixture = { updated: false, downloads: 0 }
    Object.assign(globalThis, { campusFixture: fixture })
    app.on('session-created', partition => {
      if (partition.getStoragePath()) return
      partition.protocol.handle('https', async req => {
        const url = new URL(req.url)
        if (!['campus.example', 'auth.campus.example'].includes(url.hostname)) return new Response('', { status: 404 })
        const loggedIn = (await partition.cookies.get({ url: url.href })).some(c => c.name === 'session' && c.value === 'fixture-on-device')
        const signIn = url.hostname === 'auth.campus.example'
          ? '<title>登录</title><input type="password"><button onclick="document.cookie=\'session=fixture-on-device; Domain=campus.example; Path=/; Secure; SameSite=Lax\'; location.replace(\'https://campus.example/list.jsp\')">测试登录</button>'
          : '<title>统一身份认证</title><script>location.replace("https://auth.campus.example/login")</script>'
        if (url.pathname === '/notice.docx' && loggedIn) {
          fixture.downloads++
          return new Response(Buffer.from(document, 'base64'))
        }
        const first = '<li><a href="/info/1.html">上期竞赛通知</a><span>2026-11-11</span></li>'
        const second = '<li><a href="/info/2.html">新一期竞赛通知</a><span>2026-12-14</span></li>'
        const exam = '<li><a href="/info/3.html">期末考试安排</a><span>2026-12-10</span></li>'
        const list = '<ul>' + (fixture.updated ? second : '') + first + exam + '</ul>'
        const detail = '<article>通信竞赛报名截止时间：2026年12月20日 16:30，结果于2026年12月25日公示。请认真阅读相关要求，准备好参赛材料后按通知指定的方式提交报名信息，逾期不再受理。<a href="/notice.docx">细则.docx</a></article>'
        const html = !loggedIn ? signIn : url.pathname.startsWith('/info/') ? detail : list
        return new Response('<!doctype html><html><meta charset="utf-8">' + html + '</html>',
          { headers: { 'content-type': 'text/html; charset=utf-8' } })
      })
    })
  }, attachment)
}

test('网站监听 · 旧北邮订阅经确认切换原网址，统一认证后保留设置并建立基线', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pa-portal-'))
  const local = join(root, 'local')
  const profile = join(root, 'profile')
  mkdirSync(local)
  mkdirSync(profile)
  writeFileSync(join(profile, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: ['--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '.'],
      env: { ...process.env, PA_USER_DATA: profile, LOCALAPPDATA: local, PA_SHARED_DIR: join(root, 'shared'), PA_SPLASH_MS: '100' }
    })
    // Both protocols are served locally. No request or credential reaches the actual portal.
    await app.evaluate(({ app }) => {
      let failLoginFrame = true
      app.on('session-created', partition => {
        if (partition.getStoragePath()) return
        const origin = 'http://my.bupt.edu.cn'
        const auth = 'https://auth.bupt.edu.cn/authserver/login'
        const html = (body: string) => new Response('<!doctype html><meta charset="utf-8">' + body,
          { headers: { 'content-type': 'text/html; charset=utf-8' } })
        let attempted = false
        partition.protocol.handle('https', req => {
          if (req.url === auth) {
            if (attempted) return new Response('', { status: 400 })
            attempted = true
            return html('<title>统一身份认证</title><iframe src="/authserver/cas/login-normal.html"></iframe>')
          }
          if (req.url === 'https://auth.bupt.edu.cn/authserver/cas/login-normal.html') {
            // An empty 400 inside a 200 document previously left a permanently white login window.
            if (failLoginFrame) {
              failLoginFrame = false
              return new Response('', { status: 400 })
            }
            return html('<button onclick="document.querySelector(\'form\').hidden=false">密码登录</button>' +
              '<form hidden><input type="password"><button type="button" onclick="top.location.replace(\'http://my.bupt.edu.cn/return.jsp\')">模拟认证</button></form>')
          }
          return new Response('', { status: 503 })
        })
        partition.protocol.handle('http', async req => {
          const url = new URL(req.url)
          if (url.origin !== origin || req.method !== 'GET') return new Response('', { status: 403 })
          if (url.pathname === '/return.jsp') {
            await partition.cookies.set({ url: origin + '/', name: 'portal', value: 'fixture-only', httpOnly: true })
          }
          const loggedIn = (await partition.cookies.get({ url: origin + '/' })).some(c => c.name === 'portal')
          if (!loggedIn) return Response.redirect(auth, 302)
          return html('<ul><li><a href="/info/1.html">校园竞赛通知</a><span>2026-12-14</span></li></ul>')
        })
      })
    })
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    await page.getByText('跳过教程', { exact: true }).click()
    await page.locator('.side-pages [data-page="station"]').click()
    const panel = page.getByRole('region', { name: '网站监听' })
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    const url = 'https://my.bupt.edu.cn/list.jsp?urltype=tree.TreeTempUrl&wbtreeid=1154'
    await button('添加网站').click()
    await panel.getByLabel('通知列表网址').fill(url)
    await panel.getByLabel('关注关键词').fill('选课')
    await button('添加并检查').click()
    await button('改用北邮原网址').click()
    await expect(panel.getByLabel('通知列表网址')).toHaveValue(url.replace('https:', 'http:'))
    await expect(panel.getByLabel('关注关键词')).toHaveValue('选课')
    await expect(panel.getByLabel('网站检查频率')).toHaveValue('5')
    const consent = panel.getByRole('checkbox', { name: /可信校园网/ })
    await expect(consent).not.toBeChecked()
    await button('保存并登录').click()
    expect(await consent.evaluate(input => input.matches(':invalid'))).toBe(true)
    await consent.check()
    await button('保存并登录').click()
    await expect(panel.getByRole('alert')).toContainText('北邮登录框未能加载')
    await expect(panel.getByText('待登录', { exact: true })).toBeVisible()
    const retry = app.waitForEvent('window')
    await button('打开网站登录').click()
    const cancelled = await retry
    await expect(cancelled.frameLocator('iframe').getByText('密码登录')).toBeVisible()
    await cancelled.close()
    await expect(panel.getByText(/登录已过期/)).toBeVisible()
    const opened = app.waitForEvent('window')
    await button('打开网站登录').click()
    const login = await opened
    const frame = login.frameLocator('iframe')
    await frame.getByText('密码登录').click()
    await expect(frame.locator('input[type="password"]')).toBeEditable()
    expect(login.url()).toBe('https://auth.bupt.edu.cn/authserver/login')
    await frame.getByText('模拟认证').click()
    await expect(login.getByText('校园竞赛通知')).toBeVisible()
    await expect(button('检查网站')).toBeDisabled()
    await login.close()
    await expect(panel.getByText('暂无匹配的通知。')).toBeVisible()
    await expect(panel.getByText('最近读取的通知')).toBeVisible()
    await expect(panel.getByRole('button', { name: /校园竞赛通知/ })).toBeEnabled()
    await expect(panel.getByText(/每 5 分钟.*读取 1 条通知.*关注关键词 选课/)).toBeVisible()
    await button('编辑网站 my.bupt.edu.cn').click()
    await panel.getByLabel('关注关键词').fill('竞赛')
    await button('保存设置').click()
    await expect(panel.getByText('已有通知', { exact: false })).toBeVisible()
    await expect(panel.getByText('暂无匹配的通知。')).toHaveCount(0)
    await expect(panel.getByText('登录状态已在本机加密保存')).toBeVisible()
    await expect(panel.getByText(/每 5 分钟.*关注关键词 竞赛/)).toBeVisible()
    await expect(panel.getByRole('alert')).toHaveCount(0)
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('网站监听 · 手动认证、加密恢复、列表变化、待办和清除', async () => {
  test.setTimeout(150000)
  const root = mkdtempSync(join(tmpdir(), 'pa-campus-'))
  const profile = join(root, 'profile')
  const local = join(root, 'local')
  const mediaTest = process.env.PA_TEST_WEBSITE_MEDIA
  const attachment = mediaTest ? readFileSync(join(mediaTest, 'notice.docx')).toString('base64') : ''
  mkdirSync(profile)
  mkdirSync(local)
  writeFileSync(join(profile, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const failures: string[] = []
  try {
    for (const restart of [false, true]) {
      const app = await electron.launch({
        args: ['--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '.'],
        env: { ...process.env, LOCALAPPDATA: local, PA_USER_DATA: profile, PA_SHARED_DIR: mediaTest || join(root, 'shared'), PA_SPLASH_MS: '100' }
      })
      try {
        await fakeCampus(app, attachment)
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
          expect(login.url()).toBe('https://auth.campus.example/login')
          expect(await login.evaluate(() => 'pa' in globalThis || 'require' in globalThis)).toBe(false)
          const isolated = await app.evaluate(({ BrowserWindow }) => {
            const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('https://auth.campus.example'))
            return win?.webContents.session.getStoragePath() === null && !win.webContents.session.isPersistent()
          })
          expect(isolated).toBe(true)
          await login.getByText('测试登录').click()
          await expect(login.getByText('上期竞赛通知')).toBeVisible()
          await login.close()
          await expect(sites.getByText('已有通知', { exact: false })).toBeVisible()
          await expect(sites.getByText('登录状态已在本机加密保存')).toBeVisible()
          const view = await page.evaluate(() => (globalThis as typeof globalThis & { pa: PaBridge }).pa.connectors.getView())
          expect(JSON.stringify(view)).not.toContain('fixture-on-device')
          expect(readFileSync(join(profile, 'connectors.json'), 'utf8')).not.toMatch(/campus\.example|fixture-on-device/)
          const path = join(local, 'PersonalAssistant', 'website-sessions')
          const dir = join(path, readdirSync(path)[0]!)
          expect(readdirSync(dir)).toHaveLength(2)
          for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file)).includes('fixture-on-device')).toBe(false)

          // Connect a synthetic text provider through the same settings path as the assistant.
          await app.evaluate(({ net }) => {
            const requests: string[] = []
            Object.assign(globalThis, { websiteRequests: requests })
            const original = net.fetch.bind(net)
            net.fetch = async (input, init) => {
              if (!String(input).startsWith('https://model.example/')) return original(input, init)
              const body = String(init?.body)
              requests.push(body)
              const result = body.includes('matches') ? { matches: [1] } : { summary: '请准备参赛材料并按时报名。', important: true }
              return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] })
            }
          })
          const setModel = (model: string) => page.evaluate(async model => {
            const { pa } = globalThis as typeof globalThis & { pa: PaBridge }
            const saved = await pa.app.setAiConfig({
              baseUrl: 'https://model.example/v1', model, apiKey: 'test-only', visionModel: 'vision', asrModel: 'asr'
            })
            return saved.ok
          }, model)
          expect(await setModel('title-test')).toBe(true)
          await button('设置助手 AI').click()
          await expect(sites.getByText(/助手文字模型 · title-test/)).toBeVisible()
          const useAI = sites.getByRole('checkbox', { name: /助手当前的文字 AI/ })
          await expect(useAI).not.toBeChecked()
          await sites.getByLabel('关注关键词').fill('赛事')
          await useAI.check()
          await button('保存设置').click()
          await expect(sites.getByText(/AI 匹配.*已有通知/)).toBeVisible()
          expect(await setModel('summary-test')).toBe(true)
          await button('AI 摘要').click()
          await expect(sites.getByText('助手 AI 摘要 · 请准备参赛材料并按时报名。')).toBeVisible()
          await button('检查网站').click()
          await expect(button('检查网站')).toBeEnabled()
          await expect(sites.getByText(/助手 AI 摘要/)).toBeVisible()
          const requests = await app.evaluate(() => (globalThis as typeof globalThis & { websiteRequests: string[] }).websiteRequests)
          expect(requests.map(body => JSON.parse(body).model)).toEqual(['title-test', 'summary-test'])
          expect(requests.join('')).not.toMatch(/fixture-on-device|campus\.example|示例校园门户|test-only|list\.jsp|https?:|cookie/i)
          await shot('website-ai')
          await button('助手 AI 已开启').click()
          await expect(sites.getByText(/助手文字模型 · summary-test/)).toBeVisible()
          await expect(useAI).toBeChecked()
          await url.fill('https://other.example/list')
          await expect(useAI).not.toBeChecked()
          await url.fill('https://campus.example/list.jsp')
          await useAI.uncheck()
          await sites.getByLabel('关注关键词').fill('竞赛，选课')
          await button('保存设置').click()
          await expect(button('设置助手 AI')).toBeEnabled()
          await expect(button('AI 摘要')).toHaveCount(0)

          await button('添加主题').click()
          await sites.getByLabel('主题名称').fill('教务')
          await sites.getByLabel('关注关键词').fill('选课，竞赛')
          await button('保存主题').click()
          await expect(sites.getByRole('alert')).toContainText('已有相同的关注关键词')
          await sites.getByLabel('关注关键词').fill('期末，报名')
          await button('保存主题').click()
          await expect(button('教务')).toHaveAttribute('aria-pressed', 'true')
          await expect(sites.locator('.website-notice')).toHaveCount(1)
          await expect(sites.locator('.website-notice')).toContainText('期末考试安排')
          await button('编辑主题').click()
          await sites.getByLabel('主题名称').fill('考试')
          await sites.getByLabel('关注关键词').fill('考试，报名')
          await button('保存主题').click()
          await expect(button('考试')).toHaveAttribute('aria-pressed', 'true')
          await button('竞赛、选课').click()
          await expect(sites.locator('.website-notice')).toHaveCount(1)
          await expect(sites.locator('.website-notice')).toContainText('上期竞赛通知')
          await button('全部主题').click()
          await expect(sites.locator('.website-notice')).toHaveCount(2)
          await expect(sites.getByText('登录状态已在本机加密保存')).toBeVisible()
          await shot('website-topics')
          const search = page.getByRole('searchbox', { name: '搜索监控' })
          await search.fill('报名 期末')
          await expect(sites.locator('.website-notice')).toHaveCount(1)
          await expect(sites.locator('.website-notice')).toContainText('期末考试安排')
          await search.press('Escape')

          await button('添加网站').click()
          await url.fill('https://campus.example/list.jsp')
          await expect(sites.getByText(/已在监听，可直接添加新主题/)).toBeVisible()
          await sites.getByLabel('关注关键词').fill('奖学金')
          await button('保存主题').click()
          await expect(sites.locator('.website-source')).toHaveCount(1)
          await button('奖学金').click()
          await expect(sites.getByText('暂无匹配的通知。')).toBeVisible()
          await expect(sites.locator('.website-notice')).toHaveCount(0)
          await page.setViewportSize({ width: 390, height: 800 })
          await shot('website-topics-narrow')
          await button('移除主题').click()
          await button('确认移除主题').click()
          await expect(button('奖学金')).toHaveCount(0)
          await expect(sites.locator('.website-notice')).toHaveCount(2)
          expect(readdirSync(dir)).toHaveLength(2)
        } else {
          await expect(sites.getByText('上期竞赛通知', { exact: false })).toBeVisible()
          await expect(button('考试')).toBeVisible()
          await expect(sites.getByText('期末考试安排', { exact: false })).toBeVisible()
          await app.evaluate(() => { (globalThis as typeof globalThis & { campusFixture: { updated: boolean } }).campusFixture.updated = true })
          await button('检查网站').click()
          const notice = sites.locator('.website-notice').filter({ hasText: '新一期竞赛通知' })
          await expect(notice.getByText(/截止时间参考/)).toContainText('2026年12月20日 16:30')
          await expect(notice.locator('.website-notice-meta span')).toHaveText(['竞赛、选课', '考试'])
          expect(await app.evaluate(() => (globalThis as typeof globalThis & { campusFixture: { downloads: number } }).campusFixture.downloads)).toBe(1)
          if (mediaTest) await expect(notice.getByText('已读附件 · 细则.docx')).toBeVisible()
          else await expect(notice.getByText(/部分正文或附件未能读取/)).toBeVisible()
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
          await button('考试').click()
          await expect(notice.getByRole('button', { name: '已加入待办' })).toBeVisible()
          await button('移除主题').click()
          await button('确认移除主题').click()
          await expect(button('考试')).toHaveCount(0)
          await expect(notice).toHaveCount(1)
          await expect(sites.getByText('登录状态已在本机加密保存')).toBeVisible()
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
