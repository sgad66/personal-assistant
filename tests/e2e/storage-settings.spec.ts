import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Use a temporary destination outside the checkout, just like the native folder picker.
let root: string
test.afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

test('存储管理在三主题下显示用量，清缓存保留记录，迁移可取消并在重启后校验切换', async () => {
  test.setTimeout(240000)
  root = mkdtempSync(join(tmpdir(), 'shiyu-test-'))
  const home = join(root, 'shared')
  const original = join(home, 'data')
  const chosen = join(root, '新位置 带空格')
  const target = join(chosen, '时屿资料')
  mkdirSync(original, { recursive: true })
  mkdirSync(chosen)
  writeFileSync(join(original, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false, screenWatchEnabled: false } }))
  writeFileSync(join(original, 'sample.bin'), 'sample')
  const errors: string[] = []
  for (const restart of [false, true]) {
    const app = await electron.launch({
      args: ['--disable-backgrounding-occluded-windows', '--disable-gpu', '.'],
      env: { ...process.env, PA_SHARED_DIR: home, PA_USER_DATA: '', PA_SPLASH_MS: '100' }
    })
    try {
      const page = app.windows().find(w => w.url().startsWith('file:')) ??
        await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
      const win = await app.browserWindow(page)
      await win.evaluate(window => window.webContents.setBackgroundThrottling(false))
      page.setDefaultTimeout(18000)
      page.on('pageerror', e => errors.push(e.message))
      page.on('console', msg => {
        if (['error', 'warning'].includes(msg.type()) && !msg.location().url.includes('fonts.')) {
          errors.push(msg.text().slice(0, 180))
        }
      })
      await expect(page).toHaveTitle('时屿')
      expect(page.url()).toMatch(/^file:/)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const panel = page.getByRole('region', { name: '存储管理' })
      const shot = async (name: string) => {
        if (process.env.PA_TEST_SCREENSHOTS) {
          await panel.evaluate(async el => {
            const view = el.ownerDocument.defaultView!
            await el.ownerDocument.fonts.ready
            for (const animation of el.ownerDocument.getAnimations()) {
              if ('animationName' in animation && animation.animationName === 'page-in') await animation.finished.catch(() => {})
            }
            await new Promise<void>(done => view.requestAnimationFrame(() => view.requestAnimationFrame(() => done())))
          })
          const png = await win.evaluate(async (window, width) => {
            const image = await window.webContents.capturePage(undefined, { stayAwake: true })
            return image.resize({ width }).toPNG().toString('base64')
          }, page.viewportSize()?.width ?? 1180)
          writeFileSync(join(process.env.PA_TEST_SCREENSHOTS, name + '.png'), Buffer.from(png, 'base64'))
        }
      }
      const visit = async () => {
        await page.locator('nav [data-page="more"]').click()
        await page.locator('.more-row').filter({ hasText: '数据与隐私' }).click()
        await expect(panel.locator('.storage-location .storage-path').first()).toHaveText(restart ? target : original)
        await expect(panel.locator('.storage-size').first()).toContainText('占用')
        await expect(page.locator('vite-error-overlay')).toHaveCount(0)
      }
      await page.setViewportSize({ width: 1180, height: 810 })
      if (restart) {
        await visit()
        expect(await app.evaluate(({ app }) => [app.getPath('userData'), app.getPath('sessionData')])).toEqual([target, target])
        expect(await page.evaluate(() => localStorage.getItem('storage-test'))).toBe('last write')
        await panel.locator('summary').click()
        await expect(panel.locator('.storage-backup')).toContainText(original)
        await shot('migrated')
        expect(readFileSync(join(target, 'sample.bin'), 'utf8')).toBe('sample')
        expect(readFileSync(join(original, 'sample.bin'), 'utf8')).toBe('sample')
        continue
      }
      await button('跳过教程').click()
      await page.evaluate(() => localStorage.setItem('storage-test', 'saved'))
      await app.evaluate(({ dialog, shell }, paths) => {
        // Stub only the native chooser and Explorer. Storage and Electron sessions are real.
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.chosen] })
        shell.openPath = async path => {
          if (path !== paths.original) return 'unexpected'
          process.env.PA_TEST_OPENED_DIR = path
          return ''
        }
      }, { original, chosen })
      for (const [style, width] of [['classic', 1180], ['pixel16', 418], ['nebula', 1180]] as const) {
        await page.evaluate(value => localStorage.setItem('pa-ui-style-v1', value), style)
        await page.setViewportSize({ width, height: 810 })
        await page.reload()
        await visit()
        await expect(page.locator('html')).toHaveAttribute('data-ui-theme', style)
        expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
        await expect(button('更改位置')).toBeInViewport()
        await shot(style)
      }
      await button('打开文件夹').click()
      await expect.poll(() => app.evaluate(() => process.env.PA_TEST_OPENED_DIR)).toBe(original)
      await button('清理缓存').click()
      await button('确认清理').click()
      await expect(panel.getByRole('status')).toContainText('已清理')
      expect(await page.evaluate(() => localStorage.getItem('storage-test'))).toBe('saved')
      await button('更改位置').click()
      await expect(panel.locator('.storage-confirm')).toContainText(target)
      await shot('confirm')
      await panel.getByRole('button', { name: '取消', exact: true }).click()
      await button('更改位置').click()
      await button('确认迁移').click()
      await button('取消迁移').click()
      await expect(panel.getByRole('status')).toContainText('已取消迁移')
      expect(existsSync(target)).toBe(false)
      await button('更改位置').click()
      await button('确认迁移').click()
      await expect(button('取消迁移')).toBeVisible()
      await page.evaluate(() => localStorage.setItem('storage-test', 'last write'))
      expect(existsSync(target)).toBe(false)
    } finally { await app.close() }
  }
  expect(errors).toEqual([])
})
