import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PaBridge } from '@shared/ipc-contracts'

test('目标拆解后先编辑再确认，逐步完成、撤销和刷新都保留真实进度', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-goal-plan-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const goalsTab = page.locator('nav [data-page="goals"]')
    const listGoals = () => page.evaluate(() => (globalThis as typeof globalThis & { pa: PaBridge }).pa.goal.list())
    await page.getByText('跳过教程', { exact: true }).click()
    await goalsTab.click()
    await button('新建目标').click()
    await page.getByLabel('目标名称', { exact: true }).fill('写完论文初稿')
    await button('AI 拆解目标').click()

    const inputs = page.getByRole('textbox', { name: /^步骤 \d+$/ })
    await expect(inputs.first()).toHaveValue(/\S/)
    const proposed = await inputs.count()
    expect(proposed).toBeGreaterThan(1)
    await inputs.first().fill('整理五篇参考文献')
    await button('添加步骤').click()
    await expect(inputs).toHaveCount(proposed + 1)
    await inputs.last().fill('把初稿发给导师')
    expect(await listGoals()).toHaveLength(0)
    await button('确认并开始跟进').click()

    const card = page.locator('.goal-card').filter({ hasText: '写完论文初稿' })
    const checks = card.getByRole('checkbox')
    const total = proposed + 1
    const expectProgress = (done: number) => expect(card.getByRole('progressbar'))
      .toHaveAttribute('aria-valuenow', String(Math.round(done * 100 / total)))
    await expect(checks).toHaveCount(total)
    await expect(card).toContainText('整理五篇参考文献')
    await expect(card).toContainText('把初稿发给导师')
    await expectProgress(0)
    await checks.first().click()
    await expectProgress(1)
    await button('立即跟进').click()
    await expect.poll(async () => (await listGoals())[0]?.runCount).toBe(1)
    await expectProgress(1)
    await expect(checks.first()).toBeChecked()

    for (let index = 1; index < total; index++) {
      await checks.nth(index).click()
      await expectProgress(index + 1)
    }
    await expect(card.locator('.goal-status')).toHaveText('已完成')
    await checks.first().click()
    await expectProgress(total - 1)
    await expect(card.locator('.goal-status')).toHaveText('跟进中')

    await page.reload()
    await goalsTab.click()
    await expectProgress(total - 1)
    await expect(checks.first()).not.toBeChecked()
    await expect(checks.last()).toBeChecked()
    await expect(card).toContainText('把初稿发给导师')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
