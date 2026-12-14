import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { repositoryFeed } from '../../src/shared/monitor-source'

test('监控站 · 三主题、四类本地搜索、切换保留草稿和就地编辑', async () => {
  test.setTimeout(120_000)
  const root = mkdtempSync(join(tmpdir(), 'pa-station-ui-'))
  const data = join(root, 'data')
  const local = join(root, 'local')
  mkdirSync(data)
  mkdirSync(local)
  const time = new Date(2026, 11, 14, 9, 42).getTime()
  writeFileSync(join(data, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  writeFileSync(join(data, 'connectors.json'), JSON.stringify({
    version: 1, station: { notification: 'station', intervalMinutes: 0 },
    feeds: [{ id: 'repo', ...repositoryFeed('microsoft/vscode', 'releases'), received: 1, lastSyncAt: time,
      keywords: [], seen: [], updates: [{ title: 'v1.105', link: 'https://github.com/microsoft/vscode/releases/tag/v1.105', time }] }],
    email: {
      stationOnly: true, email: 'student@example.org', provider: 'custom', host: 'imap.example.org', port: 993,
      lastUid: 24, received: 4, lastSyncAt: time, seen: [],
      updates: [
        { subject: '关于期末考试安排的通知', sender: '教务处', time },
        { subject: '下学期选课将于下周开始', sender: '教学系统', time: time - 3600000 },
        { subject: '图书馆开放时间调整', sender: '图书馆', time: time - 5400000 },
        { subject: '比赛报名确认', sender: '竞赛组委会', time: time - 7200000 }
      ]
    }
  }))
  const app = await electron.launch({
    args: ['--disable-backgrounding-occluded-windows', '.'],
    env: { ...process.env, PA_USER_DATA: data, PA_SHARED_DIR: join(root, 'shared'), LOCALAPPDATA: local, PA_SPLASH_MS: '100' }
  })
  try {
    await app.evaluate(({ app }) => {
      app.on('session-created', partition => {
        if (partition.getStoragePath()) return
        partition.protocol.handle('https', () => new Response(
          '<!doctype html><meta charset="utf-8"><ul><li><a href="/info/1.html">关于期末考试安排的通知</a><span>2026-12-14</span></li></ul>',
          { headers: { 'content-type': 'text/html; charset=utf-8' } }))
      })
      const load = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')
      Object.assign(load('imapflow').ImapFlow.prototype, {
        async connect(this: { mailbox: { uidNext: number } }) { this.mailbox = { uidNext: 25 } },
        async getMailboxLock() { return { release() {} } },
        async logout() {}
      })
    })
    const page = app.windows().find(win => win.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: win => win.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => {
      if (['error', 'warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) errors.push(msg.text())
    })
    const station = page.locator('main.station')
    const button = (name: string) => station.getByRole('button', { name, exact: true })
    const open = () => page.locator('nav [data-page="station"]').click()
    const search = station.getByRole('searchbox')
    const shot = async (name: string) => {
      await expect(page.locator('vite-error-overlay,.fatal-screen')).toHaveCount(0)
      for (const el of await station.locator('.station-toolbar, .station-grid, .station-box:visible').all()) {
        expect(await el.evaluate(node => node.scrollWidth <= node.clientWidth + 1), name).toBe(true)
      }
      if (process.env.PA_TEST_SCREENSHOTS) await page.screenshot({
        animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png')
      })
    }
    await page.getByText('跳过教程', { exact: true }).click()
    await open()
    await button('添加网站').click()
    await station.getByLabel('通知列表网址').fill('https://campus.example/news')
    await station.getByLabel('网站名称').fill('北邮校园门户')
    await station.getByLabel(/读取正文和同站/).uncheck()
    await button('添加并检查').click()
    await expect(station.locator('.website-notice')).toContainText('期末考试')
    for (const [theme, nav, color] of [
      ['classic', 'left', 'light'], ['classic', 'center', 'dark'], ['pixel16', 'left', 'light'], ['nebula', 'center', 'dark']
    ] as const) {
      const variant = theme === 'classic' && color === 'dark' ? 'classic-dark' : theme
      await page.evaluate(([theme, nav, color]) => {
        localStorage.setItem('pa-ui-style-v1', theme)
        localStorage.setItem('pa-nav-position-v1', nav)
        localStorage.setItem('pa-theme-v2', color)
      }, [theme, nav, color])
      await page.setViewportSize({ width: 1536, height: 1024 })
      await page.reload()
      await expect(page).toHaveURL(/^file:.*index\.html/)
      await expect(page).toHaveTitle('AI 日程助手')
      await expect(page.locator('html')).toHaveAttribute('data-ui-theme', theme)
      await open()
      await expect(station.locator('.station-grid > section:visible')).toHaveCount(4)
      await expect(station.locator('.station-email h2')).toBeInViewport()
      await shot('overview-' + variant)
      await page.keyboard.press('Control+f')
      await expect(search).toBeFocused()
      await search.fill('期末考试')
      await expect(station.locator('.station-grid > section:visible')).toHaveCount(2)
      await button('邮件').click()
      await expect(station.locator('.station-grid > section:visible')).toHaveCount(1)
      await search.fill('组委会 报名')
      await expect(station.locator('.station-mail-list article')).toHaveCount(1)
      await expect(station.getByText('比赛报名确认')).toBeVisible()
      await page.setViewportSize({ width: 390, height: 800 })
      await shot('search-' + variant)
      await search.press('Escape')
      await expect(search).toHaveValue('')
      await button('全部').click()
      await shot('narrow-' + variant)
      await station.evaluate(node => node.scrollTo(0, node.scrollHeight))
      await expect(search).toBeInViewport({ ratio: 0.99 })
      await button('公众号').click()
      await expect(station.locator('.station-wechat h2')).toBeInViewport({ ratio: 0.99 })
      await button('编辑公众号 北邮青年').click()
      await station.getByLabel('本地备注').fill('社团活动')
      await button('网站').click()
      await button('公众号').click()
      await expect(station.getByLabel('本地备注')).toHaveValue('社团活动')
      await button('取消').click()
    }
    await button('编辑公众号 北邮青年').click()
    await station.getByLabel('本地备注').fill('社团活动')
    await button('保存修改').click()
    await expect(station.locator('.station-wechat small')).toHaveText('社团活动')
    await button('全部').click()
    await search.fill('社团活动')
    await expect(station.locator('.station-wechat [data-account]')).toHaveCount(1)
    await search.fill('不存在的来源')
    await expect(station.getByText('没有找到匹配的来源或动态')).toBeVisible()
    await button('清空搜索').click()
    await button('仓库与订阅').click()
    await expect(station.getByText('公众号备注已保存')).toHaveCount(0)
    await search.fill('VSCode 1.105')
    await button('编辑订阅 microsoft/vscode · 版本发布').click()
    await station.getByLabel('关键词（可选）').fill('稳定版')
    await shot('edit-feed')
    await button('保存修改').click()
    await expect(station.getByText('关键词 · 稳定版')).toBeVisible()
    await expect(search).toHaveValue('VSCode 1.105')
    await expect(station.getByText('v1.105 ↗')).toBeVisible()
    await search.press('Escape')
    await button('邮件').click()
    await button('更新邮箱授权码').click()
    await station.getByLabel('新授权码 / 应用密码').fill('fixture-only')
    await button('验证并保存').click()
    await expect(station.getByText(/授权码已更新/)).toBeVisible()
    await expect(button('查看最近 4 封')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
