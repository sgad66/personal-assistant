import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import type { PaBridge } from '@shared/ipc-contracts'
import type { ScheduleEvent } from '@shared/domain/types'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function nextWeekDate(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + 7 - (date.getDay() + 6) % 7 + offset)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

async function withDesktop(run: (page: Page, app: ElectronApplication) => Promise<void>, events: ScheduleEvent[] = []): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pa-desktop-flow-'))
  // Both check-ins and daily summaries can populate the empty conversation on startup.
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  writeFileSync(join(dir, 'data.json'), JSON.stringify({ careSettings: { enabled: false }, events }))
  const executablePath = process.env.PA_TEST_EXECUTABLE
  const app = await electron.launch({
    executablePath,
    args: executablePath ? [] : ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.getByText('跳过教程', { exact: true }).click()
    await run(page, app)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('像素主题的在线字体未响应时仍可完成启动并输入对话', async () => {
  await withDesktop(async page => {
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'pixel16'))
    const fonts = 'https://fonts.googleapis.com/**'
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route(fonts, async route => {
      await pending
      await route.fulfill({ contentType: 'text/css', body: '' })
    })
    try {
      await Promise.all([
        page.waitForRequest(fonts, { timeout: 5000 }),
        page.reload({ waitUntil: 'commit' })
      ])
      await page.waitForLoadState('load', { timeout: 5000 })
      await page.locator('nav [data-page="agent"]').click({ timeout: 5000 })
      const input = page.getByLabel('对话输入框')
      await input.fill('离线草稿')
      await expect(input).toHaveValue('离线草稿')
    } finally {
      release()
      await page.unrouteAll({ behavior: 'wait' })
    }
  })
})

test('更多的工具、设置、模型连接和教程都能一键返回更多', async () => {
  await withDesktop(async page => {
    await page.locator('nav [data-page="more"]').click()
    const entries = page.locator('.more-service, .more-row')
    const count = await entries.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
      await entries.nth(i).click()
      await page.getByRole('button', { name: '返回更多', exact: true }).click()
      await expect(page.locator('.more-page')).toBeVisible()
    }
  })
})

test('桌面识别只列出监听产生的疑似文件误报，经详情确认才删除', async () => {
  const now = Date.now()
  const row: ScheduleEvent = {
    eventId: 'evt_file_scan', title: '应用安装程序_7.2.exe 14:54 应用程序 142MB',
    startAt: now + 86400000, endAt: now + 90000000, createdAt: now, updatedAt: now,
    sourceModality: 'image', importSourceLabel: '桌面监听', status: 'active', hasConflict: false,
    reminderStatus: 'not_reminded', snoozeCount: 0
  }
  await withDesktop(async page => {
    await page.locator('nav [data-page="more"]').click()
    await page.locator('.more-row').filter({ hasText: '通用' }).click()
    await page.locator('.settings-nav-item').filter({ hasText: '桌面识别' }).click()
    const review = page.locator('.monitor-file-review')
    await review.locator('summary').click()
    await expect(review.getByRole('listitem')).toHaveCount(1)
    await expect(review).toContainText(row.title)
    await page.setViewportSize({ width: 390, height: 800 })
    await expect.poll(() => review.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await review.getByRole('button', { name: '查看详情' }).click()
    const dialog = page.getByRole('dialog', { name: '事项详情' })
    await expect(dialog).toContainText(row.title)
    await dialog.getByRole('button', { name: '删除', exact: true }).click()
    await expect(review).toHaveCount(1)
    await dialog.getByRole('button', { name: '确认删除' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(review).toHaveCount(0)
  }, [
    row,
    { ...row, eventId: 'evt_manual', sourceModality: 'text', importSourceLabel: undefined },
    { ...row, eventId: 'evt_cancelled', status: 'cancelled' },
    { ...row, eventId: 'evt_notice', title: '提交实验报告.docx' }
  ])
})

test('使用指南跟随当前页面和设置，关闭后保留原窗口与草稿', async () => {
  await withDesktop(async page => {
    await page.setViewportSize({ width: 1240, height: 820 })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const go = (key: string) => page.locator('nav [data-page="' + key + '"]').click()
    const check = async (name: string) => {
      const trigger = button(name + '使用指南')
      await trigger.click()
      const modal = page.getByRole('dialog', { name: name + ' · 使用指南' })
      await expect(modal).toBeVisible()
      await expect(modal.getByRole('listitem').nth(2)).toBeVisible()
      await modal.getByRole('button', { name: '查看位置' }).click()
      await expect(page.locator('.guide-tour .ob-spotlight')).toBeVisible()
      await expect(page.locator('.guide-tour .ob-count')).toHaveText(/^1 \/ \d+$/)
      await page.keyboard.press('Escape')
      await expect(page.locator('.guide-tour, .page-guide')).toHaveCount(0)
      await expect(trigger).toBeFocused()
    }
    for (const [key, name] of Object.entries({
      home: '今天', agent: '对话', week: '日程', goals: '目标', friends: '好友', station: '监控站', community: '社群'
    })) {
      await go(key)
      await check(name)
    }
    await button('发布帖子').click()
    const draft = page.locator('.fw-editor [name=title]')
    await draft.fill('保留输入')
    await check('发布帖子')
    await expect(draft).toHaveValue('保留输入')
    await page.keyboard.press('Escape')
    await go('more')
    await check('更多')
    for (const name of ['自定义看板', '长期记忆', '插件市场']) {
      await page.locator('.more-row').filter({ hasText: name }).click()
      await check(name)
      await go('more')
    }
    await page.locator('.more-row').filter({ hasText: '通用' }).click()
    for (const name of ['通用', '提醒与打扰', '桌面识别', 'AI 与连接', '手机互通', '好友互联', '数据与隐私']) {
      await page.locator('.settings-nav-item').filter({ hasText: name }).click()
      await check(name)
    }
    await button('专注护盾').click()
    await check('专注护盾')
    await expect(page.locator('.tool-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await go('focus')
    await check('专注')
    await expect(page.locator('.focus-workspace')).toBeVisible()
  })
})

test('位置引导对齐实际控件，支持前后翻页、还原滚动和重看新手教程', async () => {
  await withDesktop(async page => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const spot = page.locator('.ob-spotlight')
    const title = page.locator('.ob-title')
    async function aligned(selector: string) {
      await expect.poll(async () => {
        const target = await page.locator(selector).boundingBox()
        const frame = await spot.boundingBox()
        const card = await page.locator('.ob-card').boundingBox()
        if (!target || !frame || !card) return false
        const separate = card.x >= frame.x + frame.width || card.y >= frame.y + frame.height ||
          card.x + card.width <= frame.x || card.y + card.height <= frame.y
        return separate && Math.abs(frame.x - target.x + 6) < 1 && Math.abs(frame.y - target.y + 6) < 1 &&
          Math.abs(frame.width - target.width - 12) < 1 && Math.abs(frame.height - target.height - 12) < 1
      }).toBe(true)
    }
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'classic'))
    await page.reload()
    await page.setViewportSize({ width: 1140, height: 760 })
    await button('今天使用指南').click()
    await expect(spot).toHaveCount(0)
    await button('查看位置').click()
    await expect(title).toHaveText('快速录入')
    await aligned('.quick-capture-field')
    await button('下一步').click()
    await aligned('.capture-add')
    await page.keyboard.press('ArrowLeft')
    await aligned('.quick-capture-field')
    await page.setViewportSize({ width: 420, height: 680 })
    await aligned('.quick-capture-field')
    await button('文字说明').click()
    await expect(page.getByRole('dialog', { name: '今天 · 使用指南' })).toBeVisible()
    await page.keyboard.press('Escape')
    // 切页还在淡入时打开指南，模块列表也应可用。
    await page.locator('nav [data-page="more"]').evaluate(async entry => {
      entry.click()
      await Promise.resolve()
      entry.ownerDocument.querySelector('[aria-label="更多使用指南"]').click()
    })
    await expect(button('查看位置')).toBeVisible()
    await page.keyboard.press('Escape')
    const more = page.locator('.more-page')
    await more.evaluate(el => { el.scrollTop = 70 })
    const before = await more.evaluate(el => el.scrollTop)
    await button('更多使用指南').click()
    await button('查看位置').click()
    const count = Number((await page.locator('.ob-count').innerText()).split('/')[1])
    for (let i = 1; i < count; i++) await page.keyboard.press('ArrowRight')
    await expect(title).toHaveText('新手教程')
    await aligned('[data-entry="tour"]')
    expect(await more.evaluate(el => el.scrollTop)).toBeGreaterThan(before)
    await button('完成').click()
    await expect(button('更多使用指南')).toBeFocused()
    expect(await more.evaluate(el => el.scrollTop)).toBe(before)
    await page.setViewportSize({ width: 1140, height: 760 })
    await page.locator('[data-entry="tour"]').click()
    const contents = page.getByRole('dialog', { name: '新手教程', exact: true })
    await expect(contents.getByRole('listitem')).toHaveCount(18)
    await contents.getByRole('button', { name: '开始教程' }).click()
    await expect(title).toHaveText('记下第一条日程')
    await aligned('.quick-capture-field')
    await button('下一步').click()
    await aligned('.agent-page .composer')
    await button('章节目录').click()
    await contents.getByRole('button', { name: '在监控站订阅更新' }).click()
    await expect(title).toHaveText('在监控站订阅更新')
    await aligned('.station-toolbar')
    await page.keyboard.press('Escape')
    await expect(more).toBeVisible()
    const tutorial = page.locator('[data-entry="tour"]')
    await expect(tutorial).toBeFocused()
    await tutorial.click()
    await contents.getByRole('button', { name: '小窗和后台提醒' }).click()
    await button('开始使用').click()
    await expect(more).toBeVisible()
    await page.reload()
    await expect(page.locator('.ob-layer')).toHaveCount(0)
  })
})

test('插件市场按类型查找和复制协议，导入、使用、分享和卸载', async () => {
  await withDesktop(async page => {
    page.setDefaultTimeout(8500)
    const go = (key: string) => page.locator('nav [data-page="' + key + '"]').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const market = async () => {
      await go('more')
      await page.locator('.more-row').filter({ hasText: '插件市场' }).click()
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        async writeText(text: string) {
          if (!text.includes('function check(') || !text.includes('delivery-text') || !text.includes('个人助理插件开发协议') ||
              !text.includes('提交稿文字 draft')) throw Error('文档不完整')
        }
      } })
    })
    await page.setViewportSize({ width: 1240, height: 820 })
    await market()
    const cards = page.locator('.plugin-card')
    await expect(cards).toHaveCount(9)
    const search = page.getByRole('searchbox', { name: '搜索插件' })
    await search.fill('高数')
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('课程表文本导入')
    await search.clear()
    await page.screenshot({ path: test.info().outputPath('market.png'), animations: 'disabled' })
    await button('交付检查').click()
    await expect(cards).toHaveCount(1)
    await button('AI 开发文档').click()
    await expect(page.getByLabel('开发类型')).toHaveValue('check')
    await button('复制给 AI').click()
    await expect(page.getByText('已复制规范、接口和示例')).toBeVisible()
    await page.keyboard.press('Escape')
    await button('安装').click()
    const modal = page.getByRole('dialog', { name: '安装插件', exact: true })
    await expect(modal).toContainText('所需权限')
    await button('确认导入').click()
    await button('使用').click()
    await page.getByLabel('任务要求').fill('提交截图和合照')
    await page.getByLabel('提交稿正文').fill('附上截图')
    await button('运行插件').click()
    await expect(page.locator('.plugin-questions')).toContainText('合照')
    await page.keyboard.press('Escape')
    await button('暂停').click()
    await expect(button('使用')).toHaveCount(0)
    await button('启用').click()
    await button('详情').click()
    await expect(page.getByLabel('已安装插件源码')).toHaveValue(/function check/)
    await page.keyboard.press('Escape')
    await button('导入插件').click()
    await modal.locator('input[type=file]').setInputFiles('examples/theme.plugin.json')
    await button('确认导入').click()
    const accent = () => page.locator('html').evaluate(el => el.style.getPropertyValue('--accent'))
    await expect.poll(accent).toBe('#7052B5')
    const theme = cards.filter({ hasText: '暮色鸢尾' })
    await theme.getByText('暂停', { exact: true }).click()
    await expect.poll(accent).toBe('')
    await page.setViewportSize({ width: 420, height: 680 })
    await page.screenshot({ path: test.info().outputPath('market-small.png'), animations: 'disabled' })
    expect(await page.locator('.plugins-page').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await theme.getByTitle('卸载').click()
    await button('确认卸载').click()
    await expect(cards).toHaveCount(1)
    await page.setViewportSize({ width: 1240, height: 820 })
    await go('community')
    await button('发布帖子').click()
    const editor = page.locator('.fw-editor')
    await editor.locator('[name=title]').fill('核对材料')
    await editor.getByRole('textbox', { name: '正文' }).fill('报告材料核查')
    await button('添加应用插件').click()
    await editor.getByLabel('从插件市场选择').selectOption('assistant.check')
    await expect(editor.locator('.fw-plugin')).toContainText('报告交付核对')
    await button('发布').click()
    await expect(page.locator('.fw-feed .fw-plugin')).toContainText('报告交付核对')
    await market()
    await button('本机社群').click()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('报告交付核对')
    await button('查看替换').click()
    await expect(button('确认替换')).toBeVisible()
    await button('取消').click()
    for (const style of ['classic', 'nebula']) {
      await page.evaluate(value => {
        localStorage.setItem('pa-ui-style-v1', value)
        localStorage.setItem('pa-nav-position-v1', 'center')
      }, style)
      await page.reload()
      await market()
      await expect(cards).toHaveCount(9)
      await page.screenshot({ path: test.info().outputPath('market-' + style + '.png'), animations: 'disabled' })
    }
  })
})

async function expectCompactChatHeader(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: '新对话', exact: true })).toBeInViewport({ ratio: 1 })
  await expect.poll(() => page.locator('.agent-rail').evaluate(rail => {
    const start = rail.querySelector('.agent-rail-actions')!.getBoundingClientRect().left
    return [...rail.querySelectorAll('h1, .chat-provider')].every(el => el.getBoundingClientRect().right <= start)
  })).toBe(true)
}

test('插件市场扩展日程、复盘、首页、交付检查、自动化和对话', async () => {
  await withDesktop(async (page, app) => {
    page.setDefaultTimeout(8500)
    const go = (key: string) => page.locator('nav [data-page="' + key + '"]').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const sources = ['import', 'review', 'widget', 'check', 'workflow', 'ai'].map(t => readFileSync('examples/' + t + '.plugin.js', 'utf8'))
    await page.evaluate(async files => {
      const { connectors } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
      for (const source of files) {
        const result = await connectors.installPlugin(source, false)
        if (!result.ok) throw Error(result.message)
      }
      localStorage.setItem('pa-ui-style-v1', 'classic')
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([{
        id: 'test', title: '实验', due: '2030-12-13T12:00', done: false,
        delivery: { source: '要求附合照', materials: [], receipt: false }
      }]))
    }, sources)
    await page.reload()
    await expect(page.locator('.plugin-widgets')).toContainText('今日安排')
    await page.locator('.tile-assignments').click()
    await button('交付检查').click()
    await button('插件检查').click()
    await expect(page.getByRole('textbox', { name: '任务要求', exact: true })).toHaveValue('要求附合照')
    await button('运行插件').click()
    await expect(page.locator('.plugin-questions')).toContainText('合照')
    await page.keyboard.press('Escape')
    await page.reload()
    await go('week')
    await button('插件导入').click()
    await page.getByLabel('选择数据文件').setInputFiles({ name: 'a.txt', mimeType: 'text/plain',
      buffer: Buffer.from('测试课程 ' + nextWeekDate(1) + ' 08:00 09:30 图书馆') })
    await button('运行插件').click()
    await expect(page.locator('.plugin-draft')).toContainText('图书馆')
    await button('确认加入日程').click()
    await expect(button('已加入日程')).toBeDisabled()
    await page.keyboard.press('Escape')
    await button('复盘分析').click()
    await button('运行插件').click()
    await expect(page.locator('.plugin-text')).toContainText('周')
    await page.keyboard.press('Escape')
    await go('station')
    await app.evaluate(() => {
      const original = globalThis.fetch
      let version = 0
      globalThis.fetch = async (url, options) => String(url) === 'https://registry.npmjs.org/typescript/latest'
        ? Response.json({ version: '5.8.' + ++version }) : original(url, options)
    })
    await page.evaluate(async source => {
      const { connectors } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
      await connectors.installPlugin(source, false)
      await connectors.checkFeeds('plugin:npm.typescript')
      await connectors.checkFeeds('plugin:npm.typescript')
    }, readFileSync('examples/typescript.monitor.js', 'utf8'))
    await button('自动化 · 1').click()
    await expect(page.locator('.plugin-draft')).toContainText('阅读 · TypeScript 5.8.2')
    await button('忽略').click()
    await expect(page.locator('.plugin-draft')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await button('自动化').click()
    await page.getByLabel('试运行动态标题').fill('新一期周报')
    await button('试运行').click()
    await expect(page.locator('.plugin-draft')).toContainText('阅读 · 新一期周报')
    await page.keyboard.press('Escape')
    await go('agent')
    await page.setViewportSize({ width: 374, height: 620 })
    await expect(button('AI 工具')).toBeInViewport({ ratio: 1 })
    await expectCompactChatHeader(page)
    await button('AI 工具').click()
    await page.setViewportSize({ width: 1240, height: 820 })
    await page.getByLabel('输入文字', { exact: true }).fill('期末笔记')
    await button('运行插件').click()
    await button('填入对话框').click()
    await expect(page.locator('textarea:visible').first()).toHaveValue(/期末笔记/)
  })
})

test('监控站导入本地插件、复制开发文档、监测、暂停和卸载', async () => {
  await withDesktop(async (page, app) => {
    await app.evaluate(() => {
      const original = globalThis.fetch
      let version = 0
      globalThis.fetch = async (url, options) => String(url) === 'https://registry.npmjs.org/typescript/latest'
        ? Response.json({ version: '5.8.' + ++version }) : original(url, options)
    })
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        async writeText(content: string) {
          if (!content.includes('function parse({ text })') || !content.includes('apiVersion')) throw Error('文档缺少示例')
        }
      } })
    })
    await page.locator('.side-pages [data-page="station"]').click()
    const open = page.getByRole('button', { name: '导入插件' })
    const dialog = page.getByRole('dialog', { name: '导入监控插件' })
    const picker = dialog.locator('input[type="file"]')
    const installed = page.getByRole('region', { name: '我的插件' })
    await open.click()
    await dialog.getByText('复制开发文档').click()
    await expect(dialog.getByText('已复制开发文档')).toBeVisible()
    await picker.setInputFiles({ name: 'invalid.monitor.js', mimeType: 'text/javascript', buffer: Buffer.from('not a plugin') })
    await expect(dialog.getByRole('alert')).toContainText('缺少')
    await dialog.getByText('预览示例').click()
    await expect(dialog.getByText('https://registry.npmjs.org/typescript/latest')).toBeVisible()
    await dialog.getByText('取消').click()
    await expect(installed).toHaveCount(0)
    await open.click()
    await picker.setInputFiles('examples/typescript.monitor.js')
    await dialog.getByText('确认导入').click()
    await expect(installed.getByText(/尚未监测/)).toBeVisible()
    await installed.getByRole('button', { name: '监测', exact: true }).click()
    await expect(installed.getByText(/TypeScript 5.8.1/)).toBeVisible()
    await page.getByText('立即监测').click()
    await expect(installed.getByText(/TypeScript 5.8.2/)).toBeVisible()
    await installed.getByText('暂停', { exact: true }).click()
    await expect(installed.getByText('启用')).toBeVisible()
    await page.setViewportSize({ width: 420, height: 680 })
    await open.click()
    await picker.setInputFiles('examples/typescript.monitor.js')
    await expect(dialog.getByText('确认替换')).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(installed.getByText(/TypeScript 5.8.2/)).toBeVisible()
    expect(await page.locator('.station').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await installed.getByRole('button', { name: /卸载 TypeScript/ }).click()
    await installed.getByText('确认卸载').click()
    await expect(installed).toHaveCount(0)
  })
})

test('助手处理已保存的日程冲突，重新打开对话后可继续确认改期', async () => {
  await withDesktop(async (page) => {
    const startAt = new Date(`${nextWeekDate(0)}T15:00:00`).getTime()
    const hour = 60 * 60_000
    const ids = await page.evaluate(async ({ startAt, hour }) => {
      const { schedule } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
      const first = await schedule.create({ title: '设计评审', startAt, endAt: startAt + hour })
      const second = await schedule.create({ title: '课程答疑', startAt: startAt + hour / 2, endAt: startAt + hour * 1.5 })
      return [first.eventId, second.eventId]
    }, { startAt, hour })
    const openAgent = () => page.locator('nav [data-page="agent"]').click()
    const details = () => page.evaluate((ids) => Promise.all(ids.map(eventId =>
      (globalThis as typeof globalThis & { pa: PaBridge }).pa.schedule.detail({ eventId }))), ids)
    await openAgent()
    await page.locator('.composer textarea').fill('处理日程冲突')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await page.getByRole('button', { name: '优先保留本次时段' }).click()
    const suggestion = page.getByRole('region', { name: '改期建议' })
    await expect(suggestion).toContainText('16:10-17:10')
    expect((await details()).map(event => event.startAt)).toEqual([startAt, startAt + hour / 2])

    await page.reload()
    await openAgent()
    await expect(suggestion).toContainText('16:10-17:10')
    await page.setViewportSize({ width: 420, height: 740 })
    expect(await suggestion.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await suggestion.getByRole('button', { name: '确认排期' }).click()
    await expect(suggestion).toHaveCount(0)
    expect(await details()).toMatchObject([
      { startAt, endAt: startAt + hour, hasConflict: false },
      { startAt: startAt + hour + 10 * 60_000, endAt: startAt + 2 * hour + 10 * 60_000, hasConflict: false }
    ])
  })
})

test('监控站校验公众号地址，按全称监控 GitHub，切换通知并查看未读', async () => {
  await withDesktop(async (page, app) => {
    await app.evaluate(({ net }) => {
      const original = globalThis.fetch
      const systemFetch = net.fetch.bind(net)
      const endpoint = 'https://api.github.com/repos/microsoft/vscode/releases'
      let version = 0
      globalThis.fetch = async (url, options) => {
        if (String(url) === endpoint) throw new TypeError('fetch failed')
        return original(url, options)
      }
      net.fetch = async (url, options) => {
        if (String(url) !== endpoint) return systemFetch(url, options)
        const tag = 'v' + ++version
        return Response.json([{ tag_name: tag, html_url: 'https://github.com/microsoft/vscode/releases/tag/' + tag }])
      }
    })
    const nav = page.locator('.side-pages [data-page="station"]')
    const dot = nav.locator('.station-dot')
    const check = () => page.evaluate(() => (globalThis as typeof globalThis & { pa: PaBridge }).pa.connectors.checkFeeds())
    await nav.click()
    const station = page.locator('.station')
    for (const name of ['北京邮电大学', '北邮青年']) {
      await expect(station.getByRole('region', { name, exact: true }).getByText('查询最新推文')).toBeVisible()
    }
    const publishers = station.getByRole('region', { name: '微信公众号' })
    const repos = station.getByRole('region', { name: '仓库与订阅' })
    const addRepo = repos.getByRole('button', { name: '添加仓库或订阅' })
    const addPublisher = publishers.getByRole('button', { name: '添加公众号' })
    await expect(addRepo).toHaveAttribute('aria-expanded', 'false')
    await expect(addPublisher).toHaveAttribute('aria-expanded', 'false')
    await expect(station.locator('form')).toHaveCount(0)
    await expect(publishers.locator('article')).toHaveCount(0)
    await addPublisher.click()
    await expect(repos.locator('form')).toHaveCount(0)
    await publishers.getByLabel('公众号全称').fill(' 北邮青年 ')
    await publishers.getByRole('button', { name: '添加并查询' }).click()
    await expect(publishers.getByRole('alert')).toContainText('已在列表')
    await publishers.getByRole('button', { name: '移除 北邮青年' }).click()
    await publishers.getByText('确认移除公众号').click()
    await expect(publishers.getByRole('region', { name: '北邮青年' })).toHaveCount(0)
    await publishers.getByRole('button', { name: '公众号 RSS' }).click()
    const bridge = publishers.getByLabel('公众号 RSS 桥地址')
    await bridge.fill('https://mp.weixin.qq.com/s/test')
    await publishers.getByText('保存公众号').click()
    await expect(publishers.getByRole('alert')).toContainText('RSS 桥')
    await expect(bridge).toHaveValue('https://mp.weixin.qq.com/s/test')
    await publishers.getByRole('button', { name: '收起添加公众号' }).click()
    await expect(publishers.getByRole('alert')).toHaveCount(0)
    await addPublisher.click()
    await publishers.getByRole('button', { name: '公众号 RSS' }).click()
    await bridge.fill('https://example.org/official.xml')
    await publishers.getByLabel('名称', { exact: true }).fill('示例公众号')
    await publishers.getByText('保存公众号').click()
    const rssAccount = publishers.getByRole('region', { name: '示例公众号' })
    await expect(rssAccount.getByText('查询最新推文')).toBeVisible()
    await expect(addPublisher).toHaveAttribute('aria-expanded', 'false')
    await expect(repos.getByText('示例公众号')).toHaveCount(0)
    await rssAccount.getByRole('button', { name: '移除 示例公众号' }).click()
    await rssAccount.getByText('确认移除公众号').click()
    await expect(rssAccount).toHaveCount(0)
    await addRepo.click()
    await expect(publishers.locator('form')).toHaveCount(0)
    await expect(repos.getByRole('button', { name: '公众号 RSS' })).toHaveCount(0)
    await repos.getByLabel('GitHub 仓库全称').fill('microsoft/vscode')
    await repos.getByLabel('监控事件').selectOption('releases')
    await repos.getByRole('button', { name: '开启监控' }).click()
    await expect(repos.locator('strong').first()).toHaveText('microsoft/vscode · 版本发布')
    await expect(repos.getByText('v1 ↗')).toBeVisible()
    await expect(dot).toHaveCount(0)
    await expect(addRepo).toHaveAttribute('aria-expanded', 'false')
    await expect(repos.locator('form')).toHaveCount(0)
    await expect(repos.getByRole('button', { name: '查询', exact: true })).toBeVisible()
    await station.getByText('监控设置').click()
    const frequency = page.getByLabel('监控站监测频率')
    const channel = page.getByLabel('监控站通知方式')
    await expect(frequency).toHaveValue('0')
    await expect(channel).toHaveValue('station')
    await check()
    await expect(dot).toBeVisible()
    await expect(page.locator('.station-toast')).toHaveCount(0)
    await nav.click()
    await expect(dot).toHaveCount(0)
    await expect(station.getByText('v2 ↗')).toBeVisible()
    await station.getByText('监控设置').click()
    await frequency.selectOption('60')
    await expect(frequency).toHaveValue('60')
    await channel.selectOption('app')
    await expect(channel).toHaveValue('app')
    await check()
    await expect(dot).toBeVisible()
    await page.getByText('查看监控站').click()
    await expect(dot).toHaveCount(0)
    await expect(station.getByText('每 1 小时 · 应用内弹窗')).toBeVisible()
    await expect(station.getByText('v3 ↗')).toBeVisible()
    await station.getByText('立即监测').click()
    await expect(station.getByText('v4 ↗')).toBeVisible()
    await page.locator('.station-toast').getByRole('button', { name: '关闭' }).click()
    await station.getByText('监控设置').click()
    await channel.selectOption('desktop')
    await expect(channel).toHaveValue('desktop')
    // Exercise native notification routing without displaying a test alert on the user's desktop.
    await app.evaluate(({ Notification }) => {
      Notification.isSupported = () => true
      Notification.prototype.show = function () { this.emit('click') }
    })
    await check()
    await expect(station.getByText('v5 ↗')).toBeVisible()
    await expect(page.locator('.station-toast')).toHaveCount(0)
    await expect(dot).toHaveCount(0)
    await page.setViewportSize({ width: 420, height: 680 })
    await addRepo.click()
    await repos.getByRole('button', { name: 'RSS / Atom' }).click()
    await expect(repos.getByLabel('订阅地址')).toBeVisible()
    expect(await station.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await repos.getByRole('button', { name: '收起添加仓库或订阅' }).click()
    await expect(publishers.getByText('北京邮电大学')).toBeVisible()
    await station.getByRole('button', { name: /移除 microsoft/ }).click()
    await station.getByText('确认移除订阅').click()
    await expect(repos.locator('article')).toHaveCount(0)
    await expect(addRepo).toBeVisible()
    await expect(station.locator('form')).toHaveCount(0)
  })
})

test('监控站独立添加邮箱、检查新邮件、展开摘要和确认断开', async () => {
  await withDesktop(async (page, app) => {
    // 仅替换隔离主进程的 IMAP 网络操作，保留表单、IPC、存储和监控站调度。
    await app.evaluate(({ app }) => {
      const load = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')
      const { ImapFlow } = load('imapflow')
      const batches = [[41], [42, 43, 44]]
      Object.assign(ImapFlow.prototype, {
        async connect(this: { mailbox: { uidNext: number } }) { this.mailbox = { uidNext: 41 } },
        async getMailboxLock() { return { release() {} } },
        async search() { return batches.shift() ?? [] },
        async fetchAll(ids: number[]) {
          const subjects = ['春季讲座报名确认', '图书馆预约成功', '课程资料已更新', '本周组会安排']
          return ids.map(id => ({ uid: id, envelope: { subject: subjects[id - 41], from: [{ name: '校园通知' }] } }))
        },
        async logout() {}
      })
    })
    const errors: string[] = []
    page.on('console', msg => {
      if (['error', 'warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) errors.push(msg.text())
    })
    await page.setViewportSize({ width: 1280, height: 940 })
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'classic'))
    await page.reload()
    await expect(page).toHaveTitle('时屿')
    await expect(page).toHaveURL(/^file:.*index\.html/)
    await page.locator('.side-pages [data-page="station"]').click()
    const station = page.locator('.station')
    const mail = station.getByRole('region', { name: '邮件监测' })
    const add = mail.getByRole('button', { name: '添加邮箱', exact: true })
    const shot = async (name: string) => {
      await expect(page.locator('vite-error-overlay,.fatal-screen')).toHaveCount(0)
      expect(await station.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      if (process.env.PA_TEST_SCREENSHOTS) await page.screenshot({
        animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png')
      })
    }
    await expect(add).toHaveAttribute('aria-expanded', 'false')
    await shot('station')
    await add.click()
    await expect(station.locator('form')).toHaveCount(1)
    await mail.getByLabel('邮箱类型').selectOption('custom')
    await expect(mail.getByLabel('端口')).toHaveValue('993')
    await mail.getByLabel('邮箱地址').fill('student@example.org')
    await mail.getByLabel('IMAP 服务器').fill('imap.example.org')
    await shot('custom')
    await page.setViewportSize({ width: 420, height: 820 })
    await mail.getByRole('button', { name: '连接邮箱' }).scrollIntoViewIfNeeded()
    await shot('narrow')
    await mail.getByLabel('授权码 / 应用密码').fill('test-only')
    await mail.getByRole('button', { name: '连接邮箱' }).click()
    await expect(mail.getByText('已连接')).toBeVisible()
    await expect(mail.locator('form')).toHaveCount(0)
    await mail.getByText('检查新邮件').click()
    await expect(mail.getByText('春季讲座报名确认')).toBeVisible()
    await expect(mail.getByRole('status')).toContainText('收到 1 封新邮件')
    await page.setViewportSize({ width: 1280, height: 940 })
    await station.getByText('立即监测').click()
    await expect(mail.getByText('本周组会安排')).toBeVisible()
    await expect(mail.getByRole('status')).toHaveCount(0)
    await mail.getByText('查看最近 4 封').click()
    await expect(mail.locator('article')).toHaveCount(4)
    await mail.scrollIntoViewIfNeeded()
    await shot('connected')
    await mail.getByRole('button', { name: '断开邮箱' }).click()
    await mail.getByText('取消').click()
    await mail.getByRole('button', { name: '断开邮箱' }).click()
    await mail.getByText('确认断开邮箱').click()
    await expect(add).toBeVisible()
    await expect(mail.locator('article')).toHaveCount(0)
    await station.getByText('监控设置').click()
    await page.getByRole('button', { name: 'AI 与连接' }).click()
    const email = page.locator('.connector-item').filter({ has: page.getByText('邮件', { exact: true }) })
    await email.getByRole('button', { name: '连接', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '连接邮箱' })
    await dialog.getByLabel('邮箱地址').fill('demo@example.org')
    await dialog.getByLabel('授权码 / 应用密码').fill('test-only')
    await dialog.getByRole('button', { name: '连接', exact: true }).click()
    await expect(email.getByText('已连接')).toBeVisible()
    await page.locator('.side-pages [data-page="station"]').click()
    await expect(mail.getByText('demo@example.org')).toBeVisible()
    await expect(mail.getByText(/每 2 分钟收取新邮件/)).toBeVisible()
    expect(errors).toEqual([])
  })
})

test('时屿在切换主题时保留名称，仅简约暖纸显示敦煌云纹', async () => {
  await withDesktop(async page => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.locator('nav [data-page="more"]').click()
    await page.getByRole('button', { name: /^通用/ }).click()
    const picker = page.getByRole('radiogroup', { name: '界面主题' })
    const shell = page.locator('.app-shell')
    for (const [name, count] of [[/简约暖纸/, 2], [/星云轨道/, 0], [/16-Bit 像素 RPG/, 0]] as const) {
      const option = picker.getByRole('radio', { name })
      await option.click()
      await expect(option).toBeChecked()
      await expect(page).toHaveTitle('时屿')
      await expect(page.locator('.dock-brand-name')).toHaveText('时屿')
      const clouds = await shell.evaluate(el => ['::before', '::after'].flatMap(pseudo => {
        const style = el.ownerDocument.defaultView!.getComputedStyle(el, pseudo)
        return style.backgroundImage.includes('dunhuang-') ? [style.pointerEvents] : []
      }))
      expect(clouds).toEqual(Array(count).fill('none'))
    }
    await page.getByRole('button', { name: '回到今天' }).click()
    await expect(page.locator('.home-page')).toBeVisible()
  })
})

test('三主题桌面小窗与侧边悬浮球复用真实日程、进度与独立皮肤', async () => {
  await withDesktop(async (page, app) => {
    const opened = app.waitForEvent('window', { predicate: w => w.url().startsWith('data:') })
    await page.getByRole('button', { name: '打开右下角小窗' }).click()
    const mini = await opened
    const errors: string[] = []
    mini.on('pageerror', error => errors.push(error.message))
    await expect(mini).toHaveTitle('时屿 · 今日概览')
    await expect(mini.locator('#next')).toHaveText('今天还没有安排')
    await expect(mini.locator('#orbCount')).toBeHidden()
    const id = await page.evaluate(async () => {
      const { schedule, goal } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
      const { eventId } = await schedule.create({
        title: '检查日程 <b>标题</b>', startAt: new Date().setHours(0, 0, 0, 0), endAt: new Date().setHours(24, 0, 0, 0)
      })
      const { goalId } = await goal.create({
        title: '阅读新书', instruction: '按章节读完这本书', cadence: 'daily', steps: ['第一章', '第二章']
      })
      await goal.setStep({ goalId, stepIndex: 0, done: true })
      return eventId
    })
    await expect(mini.locator('#next')).toHaveText('检查日程 <b>标题</b>')
    await expect(mini.locator('.card .when')).toHaveText('进行中')
    await expect(mini.locator('#count')).toHaveText('今日还剩 1 项')
    // Keep the cursor over the native caption without moving the host pointer.
    await app.evaluate(({ screen, BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find(w => w.isAlwaysOnTop())!
      screen.getCursorScreenPoint = () => {
        const { x, y, width } = win.getBounds()
        return { x: x + width - 32, y: y + 32 }
      }
    })
    for (const [style, skin] of [['classic', 'pixel16'], ['pixel16', 'nebula'], ['nebula', 'classic']] as const) {
      await page.evaluate(async ([style, skin]) => {
        const { desktop, community } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
        await desktop.setUiStyle(style, 'theme')
        await community.orbSkin(skin)
      }, [style, skin] as const)
      await expect(mini.locator('html')).toHaveAttribute('data-ui-theme', style)
      await expect(mini.locator('#open')).toBeInViewport({ ratio: 1 })
      await mini.getByRole('button', { name: '缩成侧边悬浮球' }).click()
      await expect(mini.locator('html')).toHaveAttribute('data-ui-theme', skin)
      await expect(mini.locator('#orbCount')).toHaveText('1')
      await expect(mini.locator('.orb-panel')).toBeVisible()
      await expect(mini.locator('#orbLabel')).toHaveText('进行中')
      await expect(mini.locator('#orbPercent')).toHaveText('50%')
      await expect(mini.locator('#orbOpen')).toBeInViewport({ ratio: 1 })
      await mini.locator('#orbExpand').click()
      await expect(mini.locator('html')).toHaveAttribute('data-ui-theme', style)
    }
    await page.evaluate(eventId => (globalThis as typeof globalThis & { pa: PaBridge }).pa.schedule.feedback({
      eventId, feedback: { status: 'done', note: '' }
    }), id)
    await expect(mini.locator('#next')).toHaveText('今天的安排已完成')
    await expect(mini.locator('#count')).toHaveText('今日还剩 0 项')
    await mini.emulateMedia({ reducedMotion: 'reduce' })
    await mini.locator('#collapse').click()
    await expect(mini.locator('#orbCount')).toBeHidden()
    await expect(mini.locator('#orbOpen')).toBeVisible()
    await expect.poll(() => mini.locator('body').evaluate(body => body.getAnimations({ subtree: true }).length)).toBe(0)
    await mini.locator('#orbOpen').click()
    await expect.poll(() => page.locator('body').evaluate(body => body.ownerDocument.hidden)).toBe(false)
    expect(errors).toEqual([])
  })
})

test('简约首页输入框独占一行，卡片和展开面板不被挤压', async () => {
  await withDesktop(async page => {
    await page.evaluate(() => {
      localStorage.setItem('pa-ui-style-v1', 'classic')
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
        { id: 'example', title: '实验报告与运行截图'.repeat(8), due: '2030-12-13T12:00', done: false }
      ]))
    })
    await page.reload()
    const cover = page.locator('.classic-home-content')
    await expect(cover.locator('.classic-home-tile')).toHaveCount(4)
    for (const width of [1162, 860, 400]) {
      await page.setViewportSize({ width, height: 779 })
      const bounds = await cover.evaluate(element => {
        const rect = (selector: string) => element.querySelector(selector)!.getBoundingClientRect()
        const grid = rect('.classic-home-grid')
        return {
          stacked: grid.top >= rect('.home-capture').bottom,
          centered: Math.abs(rect('.classic-home-clock').left + rect('.classic-home-clock').width / 2 - grid.left - grid.width / 2) < 1,
          fits: [...element.querySelectorAll('.classic-home-tile')].every(tile => tile.scrollWidth <= tile.clientWidth),
          fullWidth: grid.width === element.getBoundingClientRect().width
        }
      })
      expect(bounds, String(width)).toEqual({ stacked: true, centered: true, fits: true, fullWidth: true })
    }
    await cover.locator('.tile-assignments').click()
    await expect(cover.locator('.assignment-panel')).toBeVisible()
    await cover.getByText('返回封面').click()
    await expect(cover.locator('.tile-assignments')).toBeFocused()
  })
})

test('合并跨来源任务、按手机空档挑待办并沿用老师反馈', async () => {
  await withDesktop(async page => {
    await page.setViewportSize({ width: 1220, height: 800 })
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'classic'))
    await page.reload()
    const consoleErrors: string[] = []
    page.on('console', message => {
      if (message.type() === 'error' && !message.location().url.includes('fonts.')) consoleErrors.push(message.text())
    })
    const shot = async (file: string, region: ReturnType<Page['locator']>) => {
      await expect(page.locator('vite-error-overlay,.fatal-screen')).toHaveCount(0)
      expect(await region.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
      if (process.env.PA_TEST_SCREENSHOTS) await region.screenshot({
        animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, file + '.png')
      })
    }
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const send = async (text: string) => {
      const input = page.getByLabel('对话输入框')
      await input.fill(text)
      await button('发送').click()
      await expect(page.locator('.bubble.assistant').last()).toBeVisible()
    }
    await expect(page).toHaveTitle('时屿')
    await page.keyboard.press('Control+2')
    await send('截图文字：嵌入式实验答辩，明天下午两点，带学生证。')
    await send('邮件：发件人：实验通知\n主题：嵌入式实验答辩\n时间：明天下午两点\n地点：教三楼302')
    await send('手记：嵌入式实验答辩记得准备演示视频')
    const suggestion = page.locator('.task-merge-card').filter({ hasText: '建议合并「嵌入式实验答辩」 · 3 个来源' })
    await suggestion.locator('summary').first().click()
    for (const [name, fact] of [
      ['截图', '带学生证'], ['邮件', '教三楼302'], ['手记', '演示视频']
    ]) {
      const proof = suggestion.locator('.source-proof').filter({ hasText: '来源凭证 · ' + name })
      await proof.locator('summary').click()
      await expect(proof.locator('blockquote')).toContainText(fact)
    }
    await shot('merge-desktop', suggestion)
    await button('合并到待办').click()
    await expect(page.getByText('已合并到待办「嵌入式实验答辩」')).toBeVisible()

    await page.keyboard.press('Control+1')
    await page.locator('.tile-assignments').click()
    const row = (title: string) => page.getByRole('list', { name: '待办清单' })
      .getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: '完成：' + title, exact: true }) })
    const add = async (title: string) => {
      await page.getByPlaceholder('例如：交高数作业').fill(title)
      await button('添加待办').click()
      await expect(row(title)).toHaveCount(1)
    }
    const merged = row('嵌入式实验答辩')
    await expect(merged).toHaveCount(1)
    await merged.getByText('查看来源 · 3').click()
    await merged.getByText('来源凭证 · 邮件', { exact: false }).click()
    await expect(merged.getByText('教三楼302', { exact: false })).toBeVisible()
    await add('用电脑打开 MATLAB 整理讲义提纲')
    await add('回复导师确认答辩时间')
    await page.keyboard.press('Control+2')
    await send('还有 15 分钟，我现在只有手机')
    await expect(page.locator('.bubble.assistant').last()).toContainText('先推进待办「回复导师确认答辩时间」')
    await expect(page.locator('.bubble.assistant').last()).toContainText('预计约 5 分钟')
    await shot('quick-task-desktop', page.locator('.bubble.assistant').last())
    await send('还有 2 分钟，我现在只有手机')
    await expect(page.locator('.bubble.assistant').last()).toContainText('暂时没有找到')

    await page.keyboard.press('Control+1')
    await page.locator('.tile-assignments').click()
    await add('第一次嵌入式实验报告')
    await add('第二次嵌入式实验报告')
    await add('参观调研报告')
    const openDelivery = async (title: string) => {
      await row(title).getByRole('button', { name: '交付检查' }).click()
      return page.getByRole('dialog', { name: '交付检查' })
    }
    const first = await openDelivery('第一次嵌入式实验报告')
    await first.getByText('记录老师反馈', { exact: true }).click()
    await expect(first.getByLabel('报告类型')).toHaveValue('实验报告')
    await first.getByLabel('老师的原话').fill('图表没标单位')
    await first.getByRole('button', { name: '保存到同类报告' }).click()
    await expect(first.getByText('已保存，将用于后续实验报告。')).toBeVisible()
    await first.getByRole('button', { name: '关闭' }).click()

    const checkLabel = '检查图表的坐标轴、表头和数值是否标明单位。'
    const revision = await openDelivery('第二次嵌入式实验报告')
    const learned = revision.getByRole('checkbox', { name: checkLabel })
    await expect(learned).not.toBeChecked()
    await revision.getByText('查看老师反馈', { exact: true }).click()
    await expect(revision.getByText('第一次嵌入式实验报告 · 图表没标单位')).toBeVisible()
    await learned.check()
    await page.setViewportSize({ width: 390, height: 740 })
    await shot('report-feedback-narrow', revision)
    await revision.getByRole('button', { name: '关闭' }).click()

    await page.reload()
    await page.locator('.tile-assignments').click()
    await expect(merged).toHaveCount(1)
    const reopened = await openDelivery('第二次嵌入式实验报告')
    await expect(reopened.getByRole('checkbox', { name: checkLabel })).toBeChecked()
    await reopened.getByRole('button', { name: '关闭' }).click()
    const unrelated = await openDelivery('参观调研报告')
    await expect(unrelated.getByRole('checkbox', { name: checkLabel })).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
})

test('交付检查保留导入文件名和正文，替换失败可重选同一文件', async () => {
  await withDesktop(async page => {
    await page.evaluate(() => {
      localStorage.setItem('pa-ui-style-v1', 'classic')
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
        { id: 'lab', title: '实验', due: '2030-12-13T12:00', done: false,
          delivery: { source: '旧要求', materials: [], receipt: false } }
      ]))
    })
    const dialog = page.locator('.delivery-check')
    const status = dialog.getByRole('status')
    const open = async () => {
      await page.reload()
      await page.locator('.tile-assignments').click()
      await page.getByRole('button', { name: '交付检查' }).click()
    }
    const choose = async (button: string, name: string, text: string) => {
      const chooser = page.waitForEvent('filechooser')
      await dialog.getByRole('button', { name: button }).click()
      await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
    }
    await open()
    await expect(status).toHaveText('已有原文 · 3 字')
    await choose('选择文件', '实验要求.txt', '提交报告\n运行截图')
    await expect(status).toHaveText('已导入 实验要求.txt · 8 字')
    await expect(dialog.locator('input[type=file]')).toBeHidden()
    await open()
    await expect(status).toHaveText('已导入 实验要求.txt · 8 字')
    await choose('更换文件', '补充要求.txt', '')
    await expect(dialog.getByRole('alert')).toContainText('文件为空')
    await expect(status).toContainText('实验要求.txt')
    await expect(dialog.getByRole('textbox')).toHaveValue('提交报告\n运行截图')
    await choose('更换文件', '补充要求.txt', '源代码')
    await expect(status).toHaveText('已导入 补充要求.txt · 3 字')
    await dialog.getByRole('textbox').fill('手动输入')
    await expect(status).toHaveText('已有原文 · 4 字')
  })
})

test('交付检查过滤目录及操作步骤，临时导入提交稿关闭后不保存', async () => {
  await withDesktop(async page => {
    const source = [
      '1.1.4 提交的实验报告 11', '采集实验', '1. 监控平台温湿度记录结果：截图', '传感器必须配置在同一网段。',
      '仪表与平台记录合照，需增加一张合照，允许误差温度±0.2℃，湿度±0.5%RH。',
      '以“学号-姓名.docx”的形式命名并交由各班学委收齐，各班学委收齐后打包为“班级报告.zip”。',
      '编码与压缩：芯片依据标准的视频编码格式进行压缩编码。'
    ].join('\r\n')
    await page.evaluate(text => {
      localStorage.setItem('pa-ui-style-v1', 'classic')
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([{
        id: 'example', title: '实验', due: '2030-12-13T12:00', done: false,
        delivery: { source: text, materials: [{ quote: '采集实验', confirmed: true }], receipt: false }
      }]))
    }, source)
    await page.reload()
    await page.locator('.tile-assignments').click()
    const open = page.getByRole('button', { name: '交付检查' })
    await open.click()
    const dialog = page.locator('.delivery-check')
    const notes = dialog.getByRole('region', { name: '注意事项' })
    await expect(notes.locator('li')).toHaveCount(5)
    await expect(notes).toContainText('是否附上了监控平台温湿度记录结果的截图？')
    await expect(notes).not.toContainText('班级报告.zip')
    await expect(notes).not.toContainText('压缩编码')
    await notes.getByRole('button', { name: /温度±0\.2℃/ }).click()
    expect(await dialog.locator('.delivery-editor textarea').evaluate(t => t.value.slice(t.selectionStart, t.selectionEnd)))
      .toBe('允许误差温度±0.2℃，湿度±0.5%RH')
    await dialog.getByTitle('收起原文').click()
    const compare = notes.getByRole('button', { name: '对照提交稿' })
    await compare.click()
    const check = notes.getByRole('button', { name: 'AI 查漏' })
    await expect(check).toBeDisabled()
    await notes.getByLabel('导入提交稿', { exact: true }).setInputFiles({
      name: '报告.txt', mimeType: 'text/plain', buffer: Buffer.from('仅在弹窗中显示的报告文字')
    })
    await expect(notes.getByRole('textbox')).toHaveValue('仅在弹窗中显示的报告文字')
    await expect(check).toBeEnabled()
    await page.setViewportSize({ width: 420, height: 640 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await dialog.getByLabel('关闭', { exact: true }).click()
    await expect(notes.getByRole('textbox')).toHaveCount(0)
    await open.click()
    await expect(compare).toBeVisible()
    await expect(dialog.getByRole('checkbox', { name: '采集实验' })).toBeChecked()
    expect(await page.evaluate(() => localStorage.getItem('pa-home-assignments-v1'))).not.toContain('仅在弹窗中')
  })
})

test('交付检查能从 Windows 换行的长文档定位和添加原文选段', async () => {
  await withDesktop(async page => {
    const source = '实验指导书\r\n' + '记录并比较实验结果。\r\n'.repeat(80) + '请提交运行截图\r\n和程序源代码。'
    await page.evaluate(text => {
      localStorage.setItem('pa-ui-style-v1', 'classic')
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
        { id: 'lab', title: '实验', due: '2030-12-13T12:00', done: false,
          delivery: { source: text, materials: [{ quote: '运行截图' }],
            notes: [{ text: '同时提交源码', quote: '和程序源代码' }], receipt: false } }
      ]))
    }, source)
    await page.reload()
    await page.locator('.tile-assignments').click()
    await page.getByRole('button', { name: '交付检查' }).click()
    const dialog = page.locator('.delivery-check')
    const area = dialog.locator('textarea')
    const selection = () => area.evaluate(t => t.value.slice(t.selectionStart, t.selectionEnd))
    await expect(area).toBeHidden()
    await expect(dialog.getByText('转为待办')).toHaveCount(0)
    await dialog.getByRole('checkbox', { name: '运行截图' }).check()
    await expect(dialog.getByText('已核对 1 / 1')).toBeVisible()
    await page.reload()
    await page.locator('.tile-assignments').click()
    await page.getByRole('button', { name: '交付检查' }).click()
    await expect(dialog.getByRole('checkbox', { name: '运行截图' })).toBeChecked()
    await expect(dialog.getByRole('checkbox', { name: '已确认提交回执' })).not.toBeChecked()
    await dialog.getByRole('button', { name: '同时提交源码' }).click()
    expect(await selection()).toBe('和程序源代码')
    await dialog.getByTitle('收起原文').click()
    await dialog.getByRole('button', { name: '定位原文：运行截图' }).click()
    expect(await selection()).toBe('运行截图')
    expect(await area.evaluate(t => t.scrollTop)).toBeGreaterThan(0)
    await area.evaluate(t => t.setSelectionRange(t.value.indexOf('截图'), t.value.length - 1))
    await dialog.getByRole('button', { name: '添加选段' }).click()
    await expect(dialog.locator('.delivery-row')).toHaveCount(2)
    const quote = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('pa-home-assignments-v1')!)[0].delivery.materials[1].quote)
    expect(quote).toBe('截图\r\n和程序源代码')
    await dialog.locator('.delivery-row').last().getByTitle('定位原文').click()
    expect(await selection()).toBe('截图\n和程序源代码')
  })
})

test('按钮图标能重复响应键盘和点击，减弱动态时仍可切页', async () => {
  await withDesktop(async (page) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const tab = page.locator('nav [data-page="goals"]')
    // Sample during activation rather than racing a short animation on slow machines.
    await tab.evaluate(button => {
      button.addEventListener('click', () => {
        const icon = button.querySelector('svg')!
        // Hover can leave a 0.01 ms color transition on each SVG part even with reduced motion.
        const motion = icon.getAnimations({ subtree: true }).filter(
          (animation: { transitionProperty?: string }) => animation.transitionProperty !== 'color')
        button.dataset.motionCount = String(motion.length)
      })
    })
    await tab.press('Enter')
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(tab).toHaveAttribute('data-motion-count', '1')
    await tab.evaluate(button => { button.click(); button.click() })
    await expect(tab).toHaveAttribute('data-motion-count', '1')
    await expect.poll(() => tab.locator('svg').evaluate(icon => icon.getAnimations({ subtree: true }).length)).toBe(0)

    await page.locator('nav [data-page="week"]').click()
    const drift = await page.getByRole('button', { name: '时间轴', exact: true }).evaluate(button => {
      const clock = button.querySelector('svg')!
      const hands = clock.querySelector('path')!
      const pivot = clock.createSVGPoint()
      pivot.x = pivot.y = 12
      button.click()
      const turn = hands.getAnimations()[0]
      turn.pause()
      const distances = [60, 120, 190, 260, 320].map(time => {
        turn.currentTime = time
        const center = pivot.matrixTransform(clock.getCTM()!)
        const pin = pivot.matrixTransform(hands.getCTM()!)
        return Math.hypot(pin.x - center.x, pin.y - center.y)
      })
      turn.finish()
      return Math.max(...distances)
    })
    expect(drift).toBeLessThan(0.1)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('nav [data-page="home"]').click()
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(tab).toHaveAttribute('data-motion-count', '0')
  })
})

test('从选中周新建跨天日程，在小窗口修改、跨周移动并确认删除', async () => {
  await withDesktop(async (page) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const title = dialog.getByLabel('标题', { exact: true })
    await page.locator('nav [data-page="week"]').click()
    await expect(page.locator('.overview-day')).toHaveCount(7)
    await button('下一周').click()
    await expect(page.locator('.week-top h1')).toHaveText('下周安排')
    await button('新建').click()
    await expect(page.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(title).toBeFocused()
    await expect(dialog.getByLabel('开始日期')).toHaveValue(nextWeekDate(0))
    await page.keyboard.press('Control+1')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button('新建')).toBeFocused()

    await page.setViewportSize({ width: 400, height: 420 })
    await page.locator('.overview-day').nth(1).getByRole('button').click()
    await expect(dialog.getByLabel('开始日期')).toHaveValue(nextWeekDate(1))
    await title.fill('夜间值班')
    await dialog.getByLabel('开始时间').fill('23:30')
    await expect(dialog.getByLabel('结束日期')).toHaveValue(nextWeekDate(2))
    await expect(dialog.getByLabel('结束时间')).toHaveValue('00:30')
    await expect(button('创建日程')).toBeInViewport({ ratio: 1 })
    await button('创建日程').click()
    await expect(dialog).toHaveCount(0)
    const events = page.locator('.overview-event')
    await expect(events).toHaveCount(2)
    await expect(events.first()).toContainText('23:30–24:00')
    await expect(events.last()).toContainText('续至 00:30')
    await expect(page.locator('.pulse-stats strong').first()).toHaveText('1')

    await button('时间轴').click()
    const timeline = page.locator('.timeline-event')
    await timeline.first().click()
    await expect(dialog).toHaveAccessibleName('完成情况')
    await expect(button('保存反馈')).toBeDisabled()
    await dialog.getByLabel('部分完成').check()
    await dialog.getByLabel(/补充说明/).fill('已交接一半')
    await button('保存反馈').click()
    await expect(timeline.last()).toContainText('◐ 夜间值班')
    await timeline.last().click({ button: 'right' })
    await expect(dialog).toHaveAccessibleName('事项详情')
    await page.keyboard.press('Escape')
    await button('列表').click()
    await page.locator('.event-card').last().click()
    await expect(dialog.getByLabel('部分完成')).toBeChecked()
    await expect(dialog.getByLabel(/补充说明/)).toHaveValue('已交接一半')
    await dialog.getByLabel('已完成', { exact: true }).check()
    await button('保存反馈').click()
    await button('概览').click()
    await expect(events.first()).toContainText('✓ 夜间值班')
    await events.last().click({ button: 'right' })
    await button('编辑').click()
    await page.keyboard.press('Escape')
    await expect(button('编辑')).toBeFocused()
    await button('编辑').click()
    await title.fill('调班')
    await dialog.getByLabel('开始日期').fill(nextWeekDate(8))
    await expect(dialog.getByLabel('结束日期')).toHaveValue(nextWeekDate(9))
    await button('保存修改').click()
    await expect(dialog.locator('.drawer-title')).toHaveText('调班')
    await page.keyboard.press('Escape')
    await expect(events.first()).toContainText('调班')
    await events.first().click({ button: 'right' })
    await button('删除').click()
    await expect(button('确认删除')).toBeVisible()
    await page.keyboard.press('Escape')
    await button('删除').click()
    await button('确认删除').click()
    await expect(dialog).toHaveCount(0)
    await expect(events).toHaveCount(0)
    await expect(page.locator('.empty-week-banner')).toBeVisible()

    // The Windows frame can reduce a 400 × 420 window to a 374 × 349 viewport.
    await page.setViewportSize({ width: 374, height: 349 })
    await expect(button('打开右下角小窗')).toBeInViewport({ ratio: 1 })
    await button('列表').click()
    const list = page.locator('.week-grid-scroll')
    await expect(list).toBeInViewport({ ratio: 1 })
    expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await list.locator('.day-column').last().getByRole('button', { name: /空闲/ }).click()
    await expect(dialog.getByLabel('开始日期')).toHaveValue(nextWeekDate(13))
    await page.keyboard.press('Escape')
    await button('时间轴').click()
    await expect(page.locator('.timeline-scroll')).toBeInViewport({ ratio: 1 })
  })
})

test('对话缩窗后长标题和文件名可换行，跨天与截止时间可核对，勾选生效', async () => {
  await withDesktop(async page => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const scroll = page.locator('.agent-scroll')
    const send = async (text: string): Promise<void> => {
      await page.getByLabel('对话输入框').fill(text)
      await button('发送').click()
    }
    const checkFit = async (action: string): Promise<void> => {
      await page.setViewportSize({ width: 390, height: 740 })
      await expect(button(action)).toBeInViewport({ ratio: 1 })
      await expect.poll(() => scroll.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
    await page.setViewportSize({ width: 1220, height: 800 })
    await page.keyboard.press('Control+2')
    await send('明天下午3点前提交报告\n后天23:30-次日01:00 数据整理\n明天9:00-10:00 ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJ')
    const rows = page.locator('.candidate-item')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText(/截止 .*15:00/)
    await expect(rows.nth(1)).toContainText(/23:30 至 .*01:00/)
    await checkFit('写入 3 项')
    await expectCompactChatHeader(page)
    await rows.last().click()
    await expect(button('写入 2 项')).toBeEnabled()
    await button('全部放弃').click()
    await expect(rows).toHaveCount(0)
    await page.setViewportSize({ width: 1220, height: 800 })
    const fileName = 'project_overview_for_the_monthly_review_20261226_version_final_final_final.pdf'
    await send('明天上午10点到11点提醒我给同事发邮件，备注：' + fileName)
    await expect(page.locator('.preview-block')).toContainText(fileName)
    await checkFit('确认安排')
    await page.setViewportSize({ width: 374, height: 349 })
    await expectCompactChatHeader(page)
    await expect(button('确认安排')).toBeInViewport({ ratio: 1 })

    // Reading older messages must suspend automatic following until the user returns.
    await scroll.evaluate(el => { el.scrollTop = 0 })
    await expect(button('确认安排')).not.toBeInViewport()
    await page.setViewportSize({ width: 390, height: 580 })
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0)
    await expect(button('确认安排')).not.toBeInViewport()
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(button('确认安排')).toBeInViewport({ ratio: 1 })
    await page.setViewportSize({ width: 390, height: 510 })
    await expect(button('确认安排')).toBeInViewport({ ratio: 1 })
    await button('放弃').click()
    await expect(page.locator('.decision-card')).toHaveCount(0)
  })
})

test('小窗口一次选择六张图，发送按钮和超限提示可见，移除后恢复发送', async () => {
  await withDesktop(async page => {
    await page.keyboard.press('Control+2')
    await page.setViewportSize({ width: 390, height: 510 })
    const input = page.getByLabel('对话输入框')
    const send = page.getByRole('button', { name: '发送', exact: true })
    const buffer = await page.locator('.agent-empty').screenshot()
    await page.locator('.composer input[type=file]').setInputFiles(Array.from({ length: 6 }, (_, i) => ({
      name: 'sample' + i + '.png', mimeType: 'image/png', buffer
    })))
    await expect(page.locator('.attachment-chip')).toHaveCount(6)
    await expect(send).toBeEnabled()
    await expect(send).toBeInViewport({ ratio: 1 })
    await input.fill('帮我提取表中文字')
    await expect(send).toBeDisabled()
    await expect(page.locator('.composer-error')).toBeInViewport({ ratio: 1 })
    await expect(send).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: '移除附件 3' }).click()
    await expect(page.locator('.attachment-chip')).toHaveCount(5)
    await expect(send).toBeEnabled()
    await expect(page.locator('.composer-error')).toHaveCount(0)
  })
})

test('保留首页草稿，分层退出快捷菜单，最小窗口仍可输入并打开历史对话', async () => {
  await withDesktop(async (page) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const homeTab = (name: string) => page.getByRole('group', { name: '首页内容' }).getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await page.setViewportSize({ width: 400, height: 420 })
    await button('写随想').click()
    const thought = page.getByRole('textbox', { name: '想法' })
    await expect(thought).toBeFocused()
    await thought.fill('先整理草稿')
    await homeTab('待办事项').click()
    const todo = page.getByLabel('事项', { exact: true })
    await todo.fill('交报告')
    await page.locator('input[type=datetime-local]').fill('2020-01-01T12:00')
    await homeTab('随想').click()
    await expect(thought).toHaveText('先整理草稿')
    await thought.press('Control+Enter')
    await button('删除随想').click()
    await expect(dialog).toContainText('先整理草稿')
    await page.keyboard.press('Escape')
    await expect(page.locator('.thought-list')).toContainText('先整理草稿')
    await homeTab('待办事项').click()
    await expect(todo).toHaveValue('交报告')
    await button('添加待办').click()
    await expect(page.locator('.todo-list')).toContainText('已逾期')
    await button('删除待办').click()
    await button('确认删除').click()
    await expect(page.locator('.todo-list')).toHaveCount(0)

    await homeTab('编辑').click()
    await dialog.locator('input[name=dockedCapture]').last().check()
    await button('保存').click()
    await button('展开输入框').click()
    await expect(page.getByLabel('快速记录一件事')).toBeFocused()
    await page.locator('.capture-add button').first().click()
    await page.keyboard.press('Escape')
    await expect(button('收起输入框')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button('展开输入框')).toBeFocused()

    await page.keyboard.press('Control+2')
    // A morning plan can already be in the conversation even with scheduled check-ins disabled.
    await button('新对话').click()
    const prompt = page.locator('.prompt-chips button').first()
    await prompt.click()
    await expect(page.getByLabel('对话输入框')).toHaveValue(await prompt.innerText())
    await expect(button('发送')).toBeInViewport({ ratio: 1 })
    await expect(button('发送')).toBeEnabled()
    await button('历史对话').click()
    await page.keyboard.press('Control+1')
    await expect(dialog).toHaveAccessibleName('历史对话')
    await page.keyboard.press('Escape')
    await expect(button('历史对话')).toBeFocused()
  })
})
