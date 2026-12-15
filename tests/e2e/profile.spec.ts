import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PaBridge } from '@shared/ipc-contracts'

function launchProfile(dir: string) {
  return electron.launch({
    args: ['--disable-backgrounding-occluded-windows', '.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
}

async function profileWindow(app: ElectronApplication, errors: string[]) {
  const page = app.windows().find(w => w.url().startsWith('file:')) ??
    await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
  // Keep animation frames running when the test window is behind the editor.
  const win = await app.browserWindow(page)
  await win.evaluate(window => window.webContents.setBackgroundThrottling(false))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (['error', 'warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) errors.push(msg.text().slice(0,200))
  })
  return page
}

test('头像、个人造物与时间地质共用完成记录，跨主题重启可恢复', async () => {
  test.setTimeout(240000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-profile-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const errors: string[] = []
  try {
    for (const restart of [false,true]) {
      const app = await launchProfile(dir)
      try {
        const page = await profileWindow(app, errors)
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        const canvas = page.locator('.art-canvas')
        const total = page.locator('.art-total strong')
        const glyphs = page.locator('.art-count .art-glyph use')
        await page.setViewportSize({ width: 1360, height: 850 })
        await expect(page).toHaveTitle('时屿')
        if (restart) {
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await button('个人主页').click()
          await expect(button('时间地质')).toHaveAttribute('aria-pressed', 'true')
          await expect(total).toHaveText('4')
          await expect(page.locator('.art-me')).toContainText('造物测试')
          await expect(page.locator('.profile-entry img')).toHaveAttribute('src', /^data:image\/webp/)
          await expect(page.locator('.art-count').filter({ hasText: '大事' })).toContainText('02')
          await button('回放').click()
          await button('暂停').click()
          await button('继续').click()
          const timeline = page.getByLabel('完成时间轴')
          await timeline.press('Home')
          await expect(page.locator('.art-label')).toHaveCount(0)
          await timeline.press('ArrowRight')
          await expect(page.locator('.art-label')).toContainText('写作')
          await timeline.press('End')
          await expect(button('回放')).toBeVisible()
          await button('人生造物').click()
          for (const [theme,nav,width,height] of [
            ['classic','center',1090,690], ['pixel16','left',374,349], ['nebula','center',390,844],
            ['nebula','left',1170,820], ['pixel16','center',900,700]
          ] as const) {
            await page.evaluate(([theme,nav]) => {
              localStorage.setItem('pa-ui-style-v1', theme)
              localStorage.setItem('pa-nav-position-v1', nav)
            }, [theme,nav])
            await page.setViewportSize({width,height})
            await page.reload()
            await button('个人主页').click()
            await expect(total).toHaveText('4')
            if (theme === 'nebula') {
              await expect(button('成就星图')).toHaveAttribute('aria-pressed', 'true')
              await expect(canvas).toHaveAttribute('aria-label', '成就星图')
              for (const element of [canvas, button('星图图鉴'), button('放大星图'), button('回放')]) {
                await expect(element).toBeInViewport({ ratio: .99 })
              }
              await button('星图图鉴').click()
              await expect(page.locator('.atlas-catalog li')).toHaveCount(5)
              await page.keyboard.press('Escape')
              await timeline.press('Home')
              await expect(page.locator('.art-label')).toHaveCount(0)
              await timeline.press('ArrowRight')
              await expect(page.locator('.art-label')).toContainText('写作')
              await expect(page.locator('.art-label')).toHaveAttribute('data-star', '微光')
              await timeline.press('End')
              if (nav === 'left') {
                const id = await page.evaluate(async () => {
                  const { goal } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
                  const { goalId } = await goal.create({ title: '拍摄短片', instruction: '跟进进度',
                    cadence: 'daily', steps: ['分镜', '录制', '剪辑', '放映'] })
                  await goal.setStep({ goalId, stepIndex: 0, done: true })
                  return goalId
                })
                await button('星图图鉴').click()
                await expect(page.locator('.atlas-goal')).toContainText('25%')
                await expect(total).toHaveText('4')
                await page.locator('.atlas-goal').click()
                await expect(page.locator('.atlas-progress progress')).toHaveAttribute('value', '25')
                await page.keyboard.press('Escape')
                await page.evaluate(async goalId => {
                  const { goal } = (globalThis as typeof globalThis & { pa: PaBridge }).pa
                  for (const stepIndex of [1, 2, 3]) await goal.setStep({ goalId, stepIndex, done: true })
                }, id)
                await expect(total).toHaveText('5')
                await expect(page.locator('.atlas-key span[data-star="胚星"] b')).toHaveText('0')
                await expect(page.locator('.atlas-key span[data-star="奇点"] b')).toHaveText('1')
                await canvas.click()
                await expect(page.locator('.atlas-detail')).toContainText('奇点')
                await page.keyboard.press('Escape')
                await page.evaluate(goalId => (globalThis as typeof globalThis & { pa: PaBridge }).pa.goal.remove({ goalId }), id)
                await expect(total).toHaveText('4')
              }
              await button('人生造物').click()
              await button('成就星图').click()
              await expect(page.locator('.art-page')).toHaveAttribute('data-view', 'atlas')
              await button('人生造物').click()
            }
            if (theme === 'pixel16') {
              await expect(button('像素世界')).toHaveAttribute('aria-pressed', 'true')
              await expect(canvas).toHaveAttribute('data-count', '4')
              await button('完成记录').click()
              await page.getByLabel('搜索完成记录').fill('月牙池')
              await expect(page.locator('.art-entries')).toContainText('写作')
              await page.locator('.art-sheet').getByRole('button', { name: '关闭' }).click()
              await page.getByLabel('季节', { exact: true }).selectOption('冬季')
              await page.getByLabel('天气', { exact: true }).selectOption('飘雪')
              await expect(canvas).toHaveAttribute('data-season', '冬季')
              await expect(canvas).toHaveAttribute('data-weather', '飘雪')
              await timeline.press('Home')
              await expect(canvas).toHaveAttribute('data-count', '0')
              await expect(page.locator('.art-label')).toHaveCount(0)
              await timeline.press('ArrowRight')
              await expect(page.locator('.art-label')).toContainText('写作')
              await expect(page.locator('.art-label b')).toHaveText(/^(形成|迎来)/)
              // The first meadow feature sits just below the centre, even with extra sky on tall canvases.
              const pond = await canvas.evaluate(c => ({
                x: c.clientWidth / 2, y: c.clientHeight * (.5 + 45 / Number(c.getAttribute('height')))
              }))
              await canvas.click({ position: pond })
              await expect(page.locator('.art-detail h3')).toHaveText('写作')
              await page.keyboard.press('Escape')
              await timeline.press('End')
              await page.locator('.art-label').click()
              await expect(page.locator('.world-feature')).toHaveText(/^(形成|迎来)/)
              await page.keyboard.press('Escape')
              await button('人生造物').click()
            }
            for (const glyph of await page.locator('.art-count .art-glyph').all()) {
              await expect(glyph).toBeInViewport({ ratio: .99 })
            }
            for (const element of [canvas, button('时间地质'), button('完成记录'), button('回放'), button('材质')]) {
              await expect(element).toBeInViewport({ ratio: .99 })
            }
            await expect(page.locator('.art-page [role="alert"]')).toHaveCount(0)
            await button('时间地质').click()
            await button('俯视').click()
            await button('人生造物').click()
          }
          continue
        }
        await button('跳过教程').click()
        // Check persisted three-dimensional views in the classic theme first.
        await page.evaluate(() => localStorage.setItem('pa-ui-style-v1', 'classic'))
        await page.reload()
        await button('个人主页').click()
        await expect(total).toHaveText('0')
        await expect(button('预览演化')).toBeVisible()
        await button('预览演化').click()
        await expect(total).toHaveText('36')
        await expect(glyphs).toHaveCount(3)
        const silhouettes = () => glyphs.evaluateAll(nodes => nodes.map(node => {
          const { width, height } = node.getBoundingClientRect()
          return [width, height]
        }))
        const morph = await silhouettes()
        await button('时间地质').click()
        const strata = await silhouettes()
        for (const [i, bounds] of strata.entries()) {
          expect(Math.min(...bounds, ...morph[i])).toBeGreaterThan(0)
          expect(bounds).not.toEqual(morph[i])
        }
        await button('人生造物').click()
        expect(await silhouettes()).toEqual(morph)
        await page.locator('.art-count').filter({hasText: '目标'}).click()
        await button('完成记录').click()
        await expect(page.locator('.art-entries button')).toHaveCount(3)
        await expect(page.locator('.art-entries .art-glyph[data-kind="目标"] use').first()).toBeVisible()
        await page.keyboard.press('Escape')
        await page.getByLabel('完成时间范围').selectOption('2026-01')
        await expect(total).toHaveText('4')
        await button('示例演示 · 退出').click()
        await expect(total).toHaveText('0')
        await button('编辑头像和昵称').click()
        await page.getByLabel('昵称', { exact: true }).fill('造物测试')
        await page.getByLabel('选择头像文件').setInputFiles(join(process.cwd(), 'src/renderer/assets/profile/materials.png'))
        await expect(page.getByAltText('头像预览')).toBeVisible()
        await button('保存').click()
        const eventId = await page.evaluate(async () => {
          const host = globalThis as typeof globalThis & { pa: PaBridge; dispatchEvent(e: Event): boolean }
          const pa = host.pa
          const startAt = Date.now() + 86400000
          const event = await pa.schedule.create({ title: '实验报告', startAt, endAt: startAt + 7200000 })
          await pa.schedule.feedback({ eventId: event.eventId, feedback: { status: 'done', note: '' } })
          const goal = await pa.goal.create({ title: '读完一本书', instruction: '记录阅读', cadence: 'daily' })
          await pa.goal.setStatus({ goalId: goal.goalId, action: 'complete' })
          localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
            { id: 'a', title: '取件', done: true, due: '', completedAt: startAt - 3*86400000 },
            { id: 'b', title: '写作', done: true, due: '', completedAt: startAt - 5*86400000 }
          ]))
          host.dispatchEvent(new Event('pa:assignments'))
          return event.eventId
        })
        await expect(total).toHaveText('4')
        await canvas.click()
        await expect(page.getByRole('dialog', { name: '完成详情' })).toBeVisible()
        await page.keyboard.press('Escape')
        await button('编辑头像和昵称').click()
        await button('用当前作品').click()
        await expect(page.getByAltText('头像预览')).toHaveAttribute('src', /^data:image\/webp/)
        await page.keyboard.press('Escape')
        await button('完成记录').click()
        await page.getByLabel('搜索完成记录').fill('取件')
        await page.locator('.art-entries button').click()
        await button('大事').click()
        await button('挑战').click()
        await button('保存调整').click()
        await button('解剖').click()
        await expect(page.locator('.art-analysis')).toContainText('全部目标完成率 100%')
        await button('时间').click()
        await expect(button('暂停')).toBeVisible()
        await button('暂停').click()
        await button('继续').click()
        // On a throttled desktop each frame advances the simulation by at most 130 ms.
        await expect(button('回放')).toBeVisible({ timeout: 25000 })
        await button('时间地质').click()
        await button('剖切').click()
        await page.getByLabel('选择地层日期').selectOption({ index: 0 })
        await button('本层 1 件').click()
        await expect(page.locator('.art-entries')).toContainText('写作')
        await page.keyboard.press('Escape')
        await button('地貌').click()
        await button('材质').click()
        await page.getByRole('slider', { name: '光照' }).press('ArrowLeft')
        await page.keyboard.press('Escape')
        for (const done of [false, true]) {
          await page.evaluate(async ({eventId, done}) => {
            await (globalThis as typeof globalThis & { pa: PaBridge }).pa.schedule.feedback({
              eventId, feedback: done ? { status: 'done', note: '' } : null
            })
          }, {eventId, done})
          await expect(total).toHaveText(done ? '4' : '3')
        }
      } finally { await app.close() }
    }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
  expect(errors).toEqual([])
})

test('四种成就演示独立播放，退出恢复个人筛选、视图和偏好', async () => {
  test.setTimeout(240000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-achievement-demo-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const errors: string[] = []
  const app = await launchProfile(dir)
  try {
    const page = await profileWindow(app, errors)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const total = page.locator('.art-total strong')
    const range = page.getByLabel('完成时间轴')
    const period = page.getByLabel('完成时间范围')
    const minor = page.locator('.art-count').filter({ hasText: '小事' })
    const prefs = () => page.evaluate(() => ['pa-art-view-v1', 'pa-artwork-v1', 'pa-achievement-ratings-v1']
      .map(key => localStorage.getItem(key)))
    const capture = async (name: string) => {
      if (process.env.PA_TEST_SCREENSHOTS) {
        await page.screenshot({ path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png') })
      }
    }
    await page.setViewportSize({ width: 1280, height: 820 })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(page).toHaveTitle('时屿')
    await button('跳过教程').click()
    await page.evaluate(() => {
      localStorage.setItem('pa-home-assignments-v1', JSON.stringify([
        { id: 'private', title: '个人记录', done: true, due: '', completedAt: new Date(2025, 2, 1, 12).getTime() }
      ]))
    })
    for (const [style, view, label] of [
      ['classic', 'morph', '人生造物'], ['classic', 'strata', '时间地质'],
      ['pixel16', 'world', '像素世界'], ['nebula', 'atlas', '成就星图']
    ]) {
      await page.evaluate(theme => localStorage.setItem('pa-ui-style-v1', theme), style)
      await page.reload()
      await button('个人主页').click()
      await expect(total).toHaveText('1')
      await button(label).click()
      await period.selectOption('2025-03')
      await minor.click()
      if (view === 'morph') await button('解剖').click()
      const before = await prefs()
      const enter = button('演示' + label)
      await expect(enter).toBeInViewport({ ratio: .99 })
      if (view === 'morph') await capture('entry')
      await enter.click()
      await expect(page.locator('.art-page')).toHaveAttribute('data-view', view)
      await expect(total).toHaveText('36')
      await expect(period).toHaveValue('')
      await expect(minor).toHaveAttribute('aria-pressed', 'false')
      await expect(range).toHaveAttribute('max', '36')
      await button('暂停').click()
      await button('继续').click()
      await range.press('Home')
      await range.press('ArrowRight')
      await expect(page.locator('.art-label')).toContainText('晨跑三公里')
      await range.press('End')
      await expect(button('回放')).toBeVisible()
      await expect(page.locator('.art-label')).toContainText('举办个人作品展')
      if (view === 'world') await expect(page.locator('.art-label')).toContainText('青龙')
      if (view === 'atlas') {
        await expect(page.locator('.art-label')).toHaveAttribute('data-star', '奇点')
        await button('星图图鉴').click()
        await expect(page.locator('.atlas-goal')).toContainText('45%')
        await page.keyboard.press('Escape')
      }
      await expect(page.locator('vite-error-overlay, .art-page [role="alert"]')).toHaveCount(0)
      await page.mouse.move(1, 1)
      await capture(view)
      if (view === 'morph') {
        await button('完成记录').click()
        await page.getByLabel('搜索完成记录').fill('晨跑三公里')
        await page.locator('.art-entries button').click()
        await button('大事').click()
        await button('挑战').click()
        await button('应用到演示').click()
        await button('时间地质').click()
        await button('材质').click()
        await page.getByRole('checkbox', { name: '石墨背景' }).check()
        await page.keyboard.press('Escape')
        await expect(page.locator('.art-page')).toHaveAttribute('data-charcoal', 'true')
        await button('完成记录').click()
        await page.getByLabel('搜索完成记录').fill('晨跑三公里')
        await expect(page.locator('.art-entries')).toContainText('大事 · 健康 · 挑战')
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
        await button('人生造物').click()
      }
      await page.setViewportSize({ width: 390, height: 844 })
      const exit = button('示例演示 · 退出')
      await expect(exit).toBeInViewport({ ratio: .99 })
      await capture(view + '-narrow')
      await exit.click()
      await expect(total).toHaveText('1')
      await expect(period).toHaveValue('2025-03')
      await expect(minor).toHaveAttribute('aria-pressed', 'true')
      await expect(button(label)).toHaveAttribute('aria-pressed', 'true')
      if (view === 'morph') await expect(button('解剖')).toHaveAttribute('aria-pressed', 'true')
      expect(await prefs()).toEqual(before)
      await expect(enter).toBeInViewport({ ratio: .99 })
      await page.setViewportSize({ width: 1280, height: 820 })
    }
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
