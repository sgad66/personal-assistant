import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PaBridge } from '@shared/ipc-contracts'

test('高德步行 · 本机加密，保存后显式查询，重启可更换和移除', async () => {
  test.setTimeout(90000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-amap-test-'))
  const file = join(dir, 'amap-key.enc')
  const secret = randomBytes(16).toString('hex')
  const failures: string[] = []
  try {
    writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
    for (const restart of [false, true]) {
      const app = await electron.launch({
        args: ['.'], env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_AMAP_KEY: '', PA_SPLASH_MS: '100' }
      })
      try {
        // The walking service uses Node fetch in the main process, outside page.route().
        await app.evaluate((_, expected) => {
          const calls: string[] = []
          Object.assign(globalThis, { amapCalls: calls })
          const original = globalThis.fetch
          globalThis.fetch = async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : String(input))
            if (url.hostname !== 'restapi.amap.com') return original(input, init)
            calls.push(url.searchParams.get('key') === expected ? url.pathname : 'wrong key')
            if (url.pathname.endsWith('/geo')) return Response.json({
              status: '1', geocodes: [{ location: calls.length === 1 ? '116,39' : '116,39.01' }]
            })
            return Response.json({ status: '1', route: { paths: [{ duration: '610', steps: [{ polyline: '116,39;116,39.01' }] }] } })
          }
        }, secret)
        const calls = () => app.evaluate(() => (globalThis as typeof globalThis & { amapCalls: string[] }).amapCalls)
        const page = app.windows().find(w => w.url().startsWith('file:')) ??
          await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
        page.on('pageerror', e => failures.push(e.message))
        page.on('console', msg => {
          if (['error', 'warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) failures.push(msg.text().slice(0, 180))
        })
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        const key = page.getByLabel('高德 Web 服务 Key')
        const query = button('同意查询并保存路线')
        const editor = page.locator('form.ctx-card')
        const shot = async (name: string) => {
          await expect(page.locator('vite-error-overlay,.fatal-screen')).toHaveCount(0)
          expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
          if (process.env.PA_TEST_SCREENSHOTS) await editor.screenshot({
            animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png')
          })
        }
        await expect(page).toHaveTitle('AI 日程助手')
        await page.setViewportSize({ width: restart ? 390 : 1320, height: 880 })
        if (!restart) {
          await page.getByText('跳过教程', { exact: true }).click()
          await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'classic'))
          await page.reload()
          await page.evaluate(async () => {
            const startAt = Math.floor(Date.now() / 60000) * 60000 + 3600000
            await (globalThis as typeof globalThis & { pa: PaBridge }).pa.schedule.create({
              title: '算法课', startAt, endAt: startAt + 2700000, location: '教学楼'
            })
          })
        }
        await page.locator('.tile-assignments').click()
        await button('顺路安排').click()
        await expect(page.getByRole('dialog', { name: '顺路安排' })).toBeVisible()
        if (!restart) {
          await button('高德步行').click()
          await page.getByLabel('从哪里出发').fill('图书馆')
          await page.getByLabel('所在城市').fill('北京市')
          const canSave = await app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable() &&
            (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'))
          if (!canSave) {
            await expect(editor).toContainText('系统加密不可用')
            await expect(key).toHaveCount(0)
            expect(await calls()).toEqual([])
            return
          }
          await expect(key).toHaveAttribute('type', 'password')
          await expect(query).toHaveCount(0)
          await shot('amap-entry')
          await key.fill('unsaved-example')
          await button('手填路线').click()
          await button('高德步行').click()
          await expect(key).toHaveValue('')
          await key.fill(secret)
          await key.press('Enter')
          await expect(query).toBeEnabled()
          await expect(key).toHaveCount(0)
          await expect(editor).toContainText('已加密保存在本机')
          expect(readFileSync(file, 'utf8')).not.toContain(secret)
          expect(readFileSync(file, 'utf8')).not.toBe(Buffer.from(secret).toString('base64'))
          await page.getByLabel('所在城市').press('Enter')
          expect(await calls()).toEqual([])
          await expect(query).toBeEnabled()
          await shot('amap-saved')
          await query.click()
          await expect(page.getByLabel('顺路方案')).toContainText('高德步行 · 已保存')
          expect(await calls()).toEqual(['/v3/geocode/geo', '/v3/geocode/geo', '/v3/direction/walking'])
          expect(await page.evaluate(value => JSON.stringify(localStorage).includes(value), secret)).toBe(false)
        } else {
          await button('编辑路线').click()
          await expect(editor).toContainText('已加密保存在本机')
          await expect(key).toHaveCount(0)
          await shot('amap-narrow')
          await button('更换 Key').click()
          await expect(key).toHaveValue('')
          await key.fill(randomBytes(16).toString('hex'))
          await button('保存 Key').click()
          await button('移除 Key').click()
          await button('确认移除').click()
          await expect(key).toHaveValue('')
          expect(existsSync(file)).toBe(false)
          expect(await calls()).toEqual([])
          await shot('amap-removed')
        }
      } finally { await app.close() }
    }
    expect(failures).toEqual([])
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})

test('待办排期、实况天气、节奏缓冲、邀约、护盾与溯源', async ({ request }) => {
  test.setTimeout(120000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-context-test-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const app = await electron.launch({
    args: ['--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    page.setDefaultTimeout(12000)
    const failures: string[] = []
    page.on('pageerror', e => failures.push(e.message))
    page.on('console', msg => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        if (msg.text().includes('ERR_') && msg.location().url.includes('fonts.')) return
        failures.push(msg.text().slice(0, 240))
      }
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const go = (name: string) => page.locator('nav [data-page="' + name + '"]').click()
    const inBounds = async (selector: string) => {
      const el = page.locator(selector)
      await expect(el).toBeVisible()
      expect(await el.evaluate(node => node.scrollWidth <= node.clientWidth + 1), selector).toBeTruthy()
    }
    const shot = async (name: string) => {
      if (process.env.PA_TEST_SCREENSHOTS) await page.screenshot({
        animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png'), mask: name === 'invite' ? [page.getByLabel('邀请链接')] : []
      })
      await expect(page.locator('vite-error-overlay,.fatal-screen')).toHaveCount(0)
    }
    await page.getByText('跳过教程', { exact: true }).click()
    await expect(page).toHaveTitle('AI 日程助手')
    expect(page.url()).toMatch(/^file:/)
    await page.setViewportSize({ width: 1320, height: 880 })
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1','classic'))
    await page.reload()
    const { id, start } = await page.evaluate(async () => {
      const start = Math.floor(Date.now() / 60000) * 60000 + 50 * 60000
      const create = (title: string, minutes: number, duration: number, location?: string) =>
        (globalThis as typeof globalThis & { pa: PaBridge }).pa.schedule.create({
          title, startAt:start + minutes*60000, endAt:start + (minutes+duration)*60000, location
        })
      await create('算法课', 0, 45, '教三楼')
      const later = await create('整理笔记', 50, 30)
      return {id:later.eventId, start:later.event.startAt}
    })
    const checkTime = () => page.evaluate(async eventId => {
      const { pa } = globalThis as typeof globalThis & { pa: PaBridge }
      return (await pa.schedule.detail({eventId})).startAt
    }, id)
    await go('more')
    await expect(page.locator('.more-page')).not.toContainText('情境助手')
    await go('home')
    await page.locator('.tile-assignments').click()
    await page.getByLabel('事项', {exact:true}).fill('去南门驿站取快递')
    await expect(page.locator('input[placeholder="如南门驿站"]')).toHaveValue('南门驿站')
    await page.getByLabel('办理分钟').fill('6')
    await button('添加待办').click()
    await expect(page.locator('.errand-suggestion')).toContainText('AI 建议')
    await shot('suggestion')
    const proposal = await page.locator('.errand-suggestion').textContent()
    await go('more')
    await page.getByRole('button', { name: /^自定义看板/ }).click()
    const suggestions = page.getByRole('list', { name: '待办安排建议' })
    await expect(suggestions).toContainText('去南门驿站取快递')
    await expect(suggestions.locator('.errand-suggestion')).toHaveText(proposal!)
    await suggestions.scrollIntoViewIfNeeded()
    await shot('board')
    await go('home')
    await page.locator('.tile-assignments').click()
    await button('顺路安排').click()
    await page.getByLabel('从哪里出发').fill('宿舍')
    await button('＋ 南门驿站').click()
    await button('保存路线').click()
    await expect(page.getByLabel('顺路方案')).toContainText('提前 6 分钟')
    await button('关闭顺路安排').click()
    await expect(page.locator('.errand-suggestion')).toContainText('去教三楼时顺路办')
    await page.reload()
    await page.locator('.context-notice button').first().click()
    await expect(page.locator('.ctx-line')).toContainText('去南门驿站取快递')
    await shot('route')
    await button('安排出发提醒').click()
    await button('确认加入日程').click()
    await expect(page.getByLabel('顺路方案')).toContainText('已安排')
    await button('查看清单与来源').click()
    await expect(page.locator('.source-proof mark')).toHaveText('算法课')
    await button('关闭详情').click()
    await page.locator('.tile-assignments').click()
    await expect(page.locator('.errand-suggestion')).toContainText('已安排')
    await page.getByLabel('事项', { exact: true }).fill('还书')
    await button('添加待办').click()
    await button('加入日程').click()
    await expect(page.locator('.errand-suggestion').filter({ hasText: '已安排' })).toHaveCount(2)
    await page.reload()
    await page.locator('.tile-assignments').click()
    await expect(page.locator('.errand-suggestion').filter({ hasText: '已安排' })).toHaveCount(2)
    await go('week')
    await inBounds('.week-top')
    await button('节奏缓冲').click()
    await expect(page.getByRole('dialog').getByRole('switch', { name: '专注护盾' })).toHaveCount(0)
    await page.getByRole('switch', { name: '节奏缓冲' }).click()
    await page.getByText('设置固定与弹性日程').click()
    await page.getByLabel('整理笔记的调整权限').selectOption('low')
    await button('确认标记').click()
    await expect(button('确认标记')).toHaveCount(0)
    await shot('buffer')
    await button('关闭节奏缓冲').click()
    await app.evaluate(() => {
      const original = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        if (url.hostname === 'geocoding-api.open-meteo.com') return Response.json({
          results: [{ name: '北京', latitude: 39.9, longitude: 116.4, timezone: 'Asia/Shanghai' }]
        })
        if (url.hostname === 'api.open-meteo.com') return Response.json({
          current: { time: Math.floor(Date.now() / 1000), weather_code: 95, temperature_2m: 15, wind_gusts_10m: 45 }
        })
        return original(input, init)
      }
    })
    await button('天气提醒').click()
    await page.getByLabel('天气城市').fill('北京')
    await button('开启天气提醒').click()
    await expect(page.locator('.weather-event').filter({ hasText: '整理笔记' })).toBeVisible()
    await shot('weather')
    await button('关闭天气提醒').click()
    await expect(page.locator('.weather-notice')).toContainText('北京有雷暴')
    await shot('question')
    await button('有，查看日程').click()
    await page.locator('.weather-event').filter({ hasText: '整理笔记' }).click()
    await button('关闭详情').click()
    expect(await checkTime()).toBe(start)
    await expect(page.locator('.weather-notice')).toHaveCount(0)
    await page.reload()
    await go('week')
    await expect(button('天气提醒')).toContainText('雷暴')
    await expect(page.locator('.weather-notice')).toHaveCount(0)
    await button('天气提醒').click()
    await button('关闭提醒并清除城市').click()
    await expect(button('开启天气提醒')).toBeVisible()
    await button('关闭天气提醒').click()
    const sideSwitch = page.locator('.side-dock').getByRole('switch', { name: '专注护盾' })
    await expect(sideSwitch).not.toBeChecked()
    await sideSwitch.click()
    await expect(sideSwitch).toBeChecked()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await inBounds('.side-shield')
    await shot('sidebar-on')
    await page.reload()
    await expect(sideSwitch).toBeChecked()
    await button('专注护盾').click()
    const panelSwitch = page.getByRole('dialog').getByRole('switch', { name: '专注护盾' })
    await expect(panelSwitch).toBeChecked()
    await button('立即保护 25 分钟').click()
    await expect(page.locator('.shield-status')).toContainText('正在保护')
    await shot('shield')
    await button('暂停 30 分钟').click()
    await expect(page.locator('.shield-status')).toContainText('暂停至')
    await button('关闭专注护盾').click()
    await expect(sideSwitch).not.toBeChecked()
    await expect(sideSwitch).toHaveAttribute('title', '恢复专注护盾')
    await sideSwitch.press('Space')
    await expect(sideSwitch).toBeChecked()
    await expect(button('专注护盾')).toContainText('保护中')
    await sideSwitch.click()
    await expect(sideSwitch).not.toBeChecked()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await shot('sidebar-off')
    await sideSwitch.click()
    await expect(sideSwitch).toBeChecked()
    await go('focus')
    const quickShield = page.getByRole('switch', { name: '专注护盾' })
    await expect(quickShield).toBeChecked()
    await inBounds('.focus-top')
    await shot('focus-shield')
    await quickShield.click()
    await expect(quickShield).not.toBeChecked()
    await page.locator('.focus-top').getByRole('button', { name: '返回' }).click()
    await expect(sideSwitch).not.toBeChecked()
    await go('friends')
    await expect(button('多人邀约')).toBeVisible()
    await shot('friends')
    await button('多人邀约').click()
    await button('填入聚餐示例').click()
    await page.locator('.gather-panel select').selectOption('127.0.0.1')
    await button('生成邀请链接').click()
    const link = await page.getByLabel('邀请链接').inputValue()
    expect(link.startsWith('http://127.0.0.1:')).toBe(true)
    const vote = await request.post(link + 'vote', { headers: { Origin: new URL(link).origin }, data: {
      alias:'小满', slots:[0,1], budget:60, choices:[{kind:'prefer',minutes:15},{kind:'accept',minutes:10},{kind:'avoid'}]
    } })
    expect(vote.ok()).toBeTruthy()
    await expect(button('选择此方案')).toHaveCount(3)
    await shot('invite')
    await button('选择此方案').first().click()
    await button('确认定稿并添加日程').click()
    await expect(page.locator('.gather-panel')).toContainText('已定稿并添加到我的日程')
    expect(await (await request.get(link + 'event.ics')).text()).toContain('BEGIN:VEVENT')
    await button('关闭邀请').click()
    await button('确认关闭').click()
    await expect(button('生成邀请链接')).toBeVisible()

    await button('关闭多人邀约').click()
    await go('more')
    await page.getByRole('button', { name: /^数据与隐私/ }).click()
    await expect(page.getByText('隐私与来源', { exact: true })).toBeVisible()
    await shot('privacy')
    await button('查看隐私沙盒设置').click()
    await expect(page.getByRole('checkbox', { name:/在本机处理截图/ })).toBeChecked()
    await page.keyboard.press('Escape')
    await button('前往对话').click()
    await page.getByLabel('对话输入框').fill('明天下午三点开会')
    await button('发送').click()
    await button('日程与来源凭证').first().click()
    await expect(page.locator('.source-proof mark').last()).toHaveText('开会')
    await shot('evidence')
    await button('关闭详情').click()
    await page.getByLabel('对话输入框').fill('取消明天的会议')
    await button('发送').click()
    await button('保留原安排').click()

    for (const style of ['pixel16','nebula']) {
      await page.evaluate(style => {
        localStorage.setItem('pa-ui-style-v1', style)
        localStorage.setItem('pa-nav-position-v1', style === 'pixel16' ? 'center' : 'left')
      }, style)
      await page.reload()
      await page.setViewportSize({ width: style === 'pixel16' ? 1180 : 390, height: 844 })
      await go('week')
      await inBounds('.week-top')
      await shot(style + '-week')
      if (style === 'pixel16') {
        await page.setViewportSize({ width: 900, height: 700 })
        await inBounds('.week-top')
        const nav = await page.locator('.app-topbar-nav').boundingBox()
        const tools = await page.locator('.app-topbar-actions').boundingBox()
        expect(nav!.x + nav!.width).toBeLessThanOrEqual(tools!.x)
        await shot('top-nav')
      } else {
        await expect(sideSwitch).toBeInViewport({ ratio: 1 })
        await sideSwitch.click()
        await expect(sideSwitch).toBeChecked()
        await sideSwitch.click()
        await expect(sideSwitch).not.toBeChecked()
      }
      for (const name of ['节奏缓冲','专注护盾','天气提醒','多人邀约']) {
        if (name === '多人邀约') await go('friends')
        await button(name).click()
        await inBounds('.tool-dialog')
        await shot(style + '-' + name)
        await button('关闭' + name).click()
      }
    }
    await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'pixel16'))
    await page.reload()
    await page.setViewportSize({ width: 374, height: 349 })
    await expect(sideSwitch).toBeInViewport({ ratio: 1 })
    await expect(button('打开右下角小窗')).toBeInViewport({ ratio: 1 })
    await sideSwitch.click()
    await expect(sideSwitch).toBeChecked()
    await shot('sidebar-compact')
    expect(failures).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive:true, force:true, maxRetries:5 })
  }
})
