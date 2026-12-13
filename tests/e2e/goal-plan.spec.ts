import { expect, test } from '@playwright/test'
import { _electron as electron, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PaBridge } from '@shared/ipc-contracts'

async function withGoals(run: (page: Page) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pa-goal-plan-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    await page.getByText('跳过教程', { exact: true }).click()
    await run(page)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

function listGoals(page: Page) {
  return page.evaluate(() => (globalThis as typeof globalThis & { pa: PaBridge }).pa.goal.list())
}

test('目标拆解后先编辑再确认，逐步完成、撤销和刷新都保留真实进度', async () => {
  await withGoals(async (page) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const goalsTab = page.locator('nav [data-page="goals"]')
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
    await button('确认并开始跟进').click()
    await expect(page.getByRole('alert')).toContainText('请补全空白步骤')
    await inputs.last().fill('把初稿发给导师')
    expect(await listGoals(page)).toHaveLength(0)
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
    await expect.poll(async () => (await listGoals(page))[0]?.runCount).toBe(1)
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
  })
})

test('对话草稿在窄窗口中可以调整顺序、删除步骤并原地确认', async () => {
  await withGoals(async (page) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.keyboard.press('Control+2')
    await page.getByLabel('对话输入框').fill('每天 21:00 提醒我复盘今天完成的事')
    await button('发送').click()
    await page.locator('.goal-chip').first().click()
    await expect(page.locator('.goal-status')).toHaveText('待确认')
    const [draft] = await listGoals(page)
    expect(draft.status).toBe('draft')
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await button('编辑并确认').click()
    const steps = page.getByRole('textbox', { name: /^步骤 \d+$/ })
    await expect(steps.first()).toHaveValue(/\S/)
    const first = await steps.first().inputValue()
    const count = await steps.count()
    await button('下移步骤 1').click()
    await expect(steps.nth(1)).toHaveValue(first)
    await button('删除步骤 1').click()
    await expect(steps).toHaveCount(count - 1)
    await expect(steps.first()).toHaveValue(first)
    expect(await page.locator('.goal-composer').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button('确认并开始跟进').click()
    await expect(page.locator('.goal-status')).toHaveText('跟进中')
    expect(await listGoals(page)).toMatchObject([{ goalId: draft.goalId, status: 'active', hour: 21 }])
    await expect(page.locator('.goal-card').getByRole('checkbox')).toHaveCount(count - 1)
  })
})
