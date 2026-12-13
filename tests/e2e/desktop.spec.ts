import { expect, test } from '@playwright/test'
import { _electron as electron, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function nextWeekDate(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + 7 - (date.getDay() + 6) % 7 + offset)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

async function withDesktop(run: (page: Page) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pa-desktop-flow-'))
  // Scheduled check-ins run at startup and would replace the empty conversation.
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' }
  })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.getByText('跳过教程', { exact: true }).click()
    await run(page)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('按钮图标能重复响应键盘和点击，减弱动态时仍可切页', async () => {
  await withDesktop(async (page) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const tab = page.locator('nav [data-page="goals"]')
    // Sample during activation rather than racing a short animation on slow machines.
    await tab.evaluate(button => {
      button.addEventListener('click', () => {
        const icon = button.querySelector('svg')!
        button.dataset.motionCount = String(icon.getAnimations({ subtree: true }).length)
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
