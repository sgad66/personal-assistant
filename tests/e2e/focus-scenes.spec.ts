import { expect, test } from '@playwright/test'
import { _electron as electron, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('写代码自动匹配场景，暂停冻结动画，浮窗与主窗口共享计时', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-focus-scenes-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    const captureError = (error: Error) => errors.push(error.message)
    page.on('pageerror', captureError)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const button = (name: string, target: Page = page) => target.getByRole('button', { name, exact: true })
    await page.getByText('跳过教程', { exact: true }).click()
    await button('专注').click()
    await page.getByLabel('专注事项', { exact: true }).fill('写代码')
    const scene = page.locator('.focus-backdrop[data-scene="code"][data-activity="code"]')
    await expect(scene).toBeVisible()
    await button('开始专注').click()
    await expect(button('暂停计时')).toBeVisible()
    const timer = page.getByRole('timer')
    const canvas = scene.locator('canvas.focus-effects')
    await expect(canvas).toBeVisible()

    // Compare the effects layer in the renderer so clock changes cannot affect the frame check.
    const framesDiffer = (interval: number) => canvas.evaluate(async (el, ms) => {
      const layer = el as typeof el & { toDataURL(): string }
      const first = layer.toDataURL()
      await new Promise(resolve => setTimeout(resolve, ms))
      return layer.toDataURL() !== first
    }, interval)
    await expect.poll(() => framesDiffer(350)).toBe(true)
    await button('暂停计时').click()
    await expect(button('继续计时')).toBeVisible()
    const frozen = await timer.innerText()
    await expect.poll(() => framesDiffer(1200)).toBe(false)
    expect(await timer.innerText()).toBe(frozen)
    await button('继续计时').click()
    await expect.poll(() => framesDiffer(350)).toBe(true)
    await expect.poll(() => timer.innerText()).not.toBe(frozen)

    const nextWindow = app.waitForEvent('window')
    await button('切换到置顶浮窗').click()
    const floating = await nextWindow
    floating.on('pageerror', captureError)
    await expect(floating).toHaveURL(/#focus-timer$/)
    await button('暂停计时', floating).click()
    await expect(button('继续计时', floating)).toBeVisible()
    const remaining = await floating.getByRole('timer').textContent()
    await Promise.all([floating.waitForEvent('close'), button('恢复专注界面', floating).click()])
    await expect(button('继续计时')).toBeVisible()
    await expect.poll(() => timer.textContent()).toBe(remaining)
    await expect(scene).toBeVisible()
    await button('结束专注').click()
    await button('结束并退出').click()
    await expect(button('专注')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
