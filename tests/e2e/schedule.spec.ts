import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function nextWeekDate(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + 7 - (date.getDay() + 6) % 7 + offset)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

test('从选中周新建跨天日程，在小窗口修改、跨周移动并确认删除', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-week-flow-'))
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const title = dialog.getByLabel('标题', { exact: true })
    await page.getByText('跳过教程', { exact: true }).click()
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

    await events.last().click()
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
    await events.first().click()
    await button('删除').click()
    await expect(button('确认删除')).toBeVisible()
    await page.keyboard.press('Escape')
    await button('删除').click()
    await button('确认删除').click()
    await expect(dialog).toHaveCount(0)
    await expect(events).toHaveCount(0)
    await expect(page.locator('.empty-week-banner')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
