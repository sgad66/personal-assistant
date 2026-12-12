import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'

async function loopback() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  server.close()
  if (!addr || typeof addr === 'string') throw new Error('没有可用端口')
  return 'http://127.0.0.1:' + addr.port
}

async function launch(name: string, dir: string) {
  const app = await electron.launch({ args: ['.'], env: { ...process.env,
    PA_USER_DATA: dir, PA_SPLASH_MS: '100', PA_WINDOW_TITLE: name } })
  try {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: win => win.url().startsWith('file:') })
    await page.getByText('跳过教程', { exact: true }).click()
    await page.keyboard.press('Control+5')
    await page.getByText('好友互联', { exact: true }).click()
    await page.getByLabel('我的昵称').fill(name)
    await page.getByLabel('本机地址').fill(await loopback())
    await page.getByText('开启连接', { exact: true }).click()
    await expect(page.getByText('关闭连接', { exact: true })).toBeVisible()
    await expect(page.locator('.social-panel button')).toHaveCount(1)
    await expect(page.locator('.social-panel details, .social-panel textarea, .social-panel select')).toHaveCount(0)
    await page.keyboard.press('Control+6')
    await page.getByTitle('添加好友').click()
    const card = await page.getByLabel('我的名片').inputValue()
    return { app, page, card }
  } catch (error) {
    await app.close()
    throw error
  }
}

test('connect in settings, then pair, chat, send cards and remove a contact in Friends', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-social-ui-'))
  const apps: Awaited<ReturnType<typeof launch>>[] = []
  try {
    for (const name of ['Alice','Bob']) apps.push(await launch(name, join(dir, name)))
    const [alice,bob] = apps
    for (const [self,peer] of [[alice,bob],[bob,alice]]) {
      await self.page.getByPlaceholder('粘贴好友名片').fill(peer.card)
      await self.page.getByText('添加或更新好友').click()
      await expect(self.page.getByLabel('好友会话')).toBeVisible()
    }
    const page = alice.page
    await page.getByLabel('输入消息', { exact: true }).fill('hello Bob')
    await page.getByTitle('发送消息').click()
    const received = bob.page.locator('.fr-msg').filter({ hasText: 'hello Bob' })
    await received.hover()
    await received.getByRole('button', { name: '👍' }).click()
    await expect(page.locator('.fr-person')).toContainText('Bob')
    await expect(page.locator('.fr-person [data-state="online"]')).toBeVisible()
    await expect(page.locator('.fr-bubble').filter({ hasText: '👍' })).toBeVisible()
    await page.getByTitle('查看聊天记录').click()
    await page.getByPlaceholder('搜索聊天记录').fill('hello Bob')
    await expect(page.locator('.fr-archive article')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await page.getByTitle('快捷表情').click()
    await page.locator('.fr-emojis').getByText('😊').click()
    await page.getByLabel('输入消息', { exact: true }).press('Enter')
    await expect(bob.page.locator('.fr-bubble').filter({ hasText: '😊' })).toBeVisible()

    await page.getByTitle('发送卡片或紧急消息').click()
    const dialog = page.getByRole('dialog', { name: '发送卡片或紧急消息' })
    await expect(dialog.getByLabel('消息类型')).toHaveValue('schedule_invite')
    await dialog.getByLabel('标题').fill('下周会议')
    await dialog.getByLabel('开始时间').fill('2030-01-12T10:00')
    await dialog.getByLabel('结束时间').fill('2030-01-12T09:00')
    const send = dialog.getByRole('button', { name: '发送', exact: true })
    await send.click()
    await expect(dialog.getByRole('alert')).toContainText('结束时间须晚于开始时间')
    await dialog.getByLabel('结束时间').fill('2030-01-12T11:00')
    await send.click()
    await expect(dialog).toHaveCount(0)
    await expect(bob.page.locator('.fr-bubble').filter({ hasText: '下周会议' })).toBeVisible()

    await page.getByTitle('发送卡片或紧急消息').click()
    await dialog.getByLabel('消息类型').selectOption('chat')
    await dialog.getByLabel('紧急').check()
    await dialog.getByLabel('消息内容').fill('请确认时间')
    await send.click()
    await expect(bob.page.locator('.fr-bubble').filter({ hasText: '【紧急】请确认时间' })).toBeVisible()

    await bob.page.keyboard.press('Control+,')
    await expect(bob.page.locator('.social-panel')).not.toContainText('下周会议')
    await expect(bob.page.locator('.social-panel button')).toHaveCount(1)
    await bob.page.getByText('关闭连接', { exact: true }).click()
    await expect(bob.page.getByLabel('本机地址')).toBeEditable()
    await expect(page.locator('.fr-person [data-state="offline"]')).toBeVisible({ timeout: 15000 })

    const profile = page.getByLabel('好友资料', { exact: true })
    if (!await profile.isVisible()) await page.getByTitle('好友资料卡').click()
    await expect(profile.locator('details')).not.toHaveAttribute('open')
    const remove = profile.getByRole('button', { name: '移除好友' })
    await expect(profile.locator('details + button')).toHaveText('移除好友')
    await remove.click()
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
    await expect(page.locator('.fr-person')).toContainText('Bob')
    await remove.click()
    await page.getByRole('dialog').getByRole('button', { name: '确认移除' }).click()
    await expect(page.locator('.fr-person')).toHaveCount(0)
  } finally {
    await Promise.all(apps.map(({ app }) => app.close()))
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
