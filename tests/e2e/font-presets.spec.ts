import { expect, test } from '@playwright/test'
import { _electron as electron, type Locator, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const styles = [
  ['sans', '清朗黑体'], ['serif', '书页宋体'], ['kai', '手记楷体'], ['mono', '终端等宽']
] as const

async function openAppearance(page: Page): Promise<Locator> {
  await page.locator('nav [data-page="more"]').click()
  await page.getByRole('button', { name: /^通用/ }).click()
  return page.getByRole('radiogroup', { name: '界面字体' })
}

async function fontFamily(element: Locator): Promise<string> {
  return element.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).fontFamily)
}

async function withDesktop(dir: string, run: (page: Page) => Promise<void>): Promise<void> {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() !== 'error' && message.type() !== 'warning') return
      // The existing pixel theme requests optional Google Fonts when offline.
      if (message.text().includes('ERR_') && /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(message.location().url)) return
      errors.push(message.text())
    })
    await expect(page).toHaveTitle('AI 日程助手')
    await run(page)
    await expect(page.locator('vite-error-overlay, .fatal-screen')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
}

test('字体预览与实际文字一致，切换主题、小窗口和重启后保留选择', async () => {
  test.setTimeout(90_000)
  const dir = mkdtempSync(join(tmpdir(), 'pa-fonts-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  try {
    await withDesktop(dir, async page => {
      await page.getByText('跳过教程', { exact: true }).click()
      await page.setViewportSize({ width: 1320, height: 880 })
      const fonts = await openAppearance(page)
      const heading = page.getByRole('heading', { name: '设置', exact: true })
      const themes = page.getByRole('radiogroup', { name: '界面主题' })
      await themes.getByRole('radio', { name: /简约暖纸/ }).click()
      const follow = fonts.getByRole('radio', { name: '跟随主题', exact: true })
      await expect(follow).toBeChecked()
      await follow.focus()
      const families = new Set<string>()
      for (const [id, name] of styles) {
        await page.keyboard.press('ArrowRight')
        const option = fonts.getByRole('radio', { name, exact: true })
        await expect(option).toBeChecked()
        await expect(option).toBeFocused()
        const family = await fontFamily(fonts.locator('.font-preset-sample.is-' + id))
        await expect(heading).toHaveCSS('font-family', family)
        await expect(page.getByRole('button', { name: '通用', exact: true })).toHaveCSS('font-family', family)
        families.add(family)
      }
      expect(families.size).toBe(styles.length)

      await fonts.getByText('手记楷体', { exact: true }).click()
      const expectedFamily = await fontFamily(heading)
      for (const [theme, name, width] of [
        ['classic', '简约暖纸', 1320], ['pixel16', '16-Bit 像素 RPG', 1180], ['nebula', '星云轨道', 390]
      ] as const) {
        await page.setViewportSize({ width, height: 844 })
        await themes.getByRole('radio', { name: new RegExp(name) }).click()
        await expect(fonts.getByRole('radio', { name: '手记楷体' })).toBeChecked()
        await expect(heading).toHaveCSS('font-family', expectedFamily)
        await fonts.scrollIntoViewIfNeeded()
        const bounds = (await fonts.boundingBox())!
        expect(bounds.x).toBeGreaterThanOrEqual(0)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1)
        expect(await fonts.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
        if (process.env.PA_TEST_SCREENSHOTS) {
          await page.screenshot({ animations: 'disabled', path: join(process.env.PA_TEST_SCREENSHOTS, theme + '.png') })
        }
      }
      await page.locator('nav [data-page="more"]').click()
      await expect(page.getByRole('heading', { name: '更多' })).toHaveCSS('font-family', expectedFamily)
    })
    await withDesktop(dir, async page => {
      const fonts = await openAppearance(page)
      await expect(fonts.getByRole('radio', { name: '手记楷体' })).toBeChecked()
      const heading = page.getByRole('heading', { name: '设置', exact: true })
      await expect(heading).toHaveCSS('font-family', await fontFamily(fonts.locator('.font-preset-sample.is-kai')))
      await fonts.getByText('跟随主题', { exact: true }).click()
      await expect(fonts.getByRole('radio', { name: '跟随主题' })).toBeChecked()
      await expect(heading).not.toHaveCSS('font-family', await fontFamily(fonts.locator('.font-preset-sample.is-kai')))
    })
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
