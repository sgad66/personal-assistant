import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PaBridge } from '@shared/ipc-contracts'

test('头像、个人造物与时间地质共用完成记录，跨主题重启可恢复', async () => {
  test.setTimeout(120000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-profile-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const errors: string[] = []
  try {
    for (const restart of [false,true]) {
      const app = await electron.launch({
        args: ['--disable-backgrounding-occluded-windows', '.'],
        env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
      })
      try {
        const page = app.windows().find(w => w.url().startsWith('file:')) ??
          await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        const canvas = page.locator('.art-canvas')
        const total = page.locator('.art-total strong')
        const glyphs = page.locator('.art-count .art-glyph use')
        page.on('pageerror', error => errors.push(error.message))
        page.on('console', msg => {
          if (['error','warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) errors.push(msg.text().slice(0,200))
        })
        await page.setViewportSize({ width: 1360, height: 850 })
        await expect(page).toHaveTitle('AI 日程助手')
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
        await expect(button('回放')).toBeVisible()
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
