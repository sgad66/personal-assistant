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
    const card = await page.getByLabel('我的名片').inputValue()
    return { app, page, card }
  } catch (error) {
    await app.close()
    throw error
  }
}

test('two isolated desktop profiles pair, send a message and react', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-social-ui-'))
  const apps: Awaited<ReturnType<typeof launch>>[] = []
  try {
    for (const name of ['Alice','Bob']) apps.push(await launch(name, join(dir, name)))
    const [alice,bob] = apps
    for (const [self,peer] of [[alice,bob],[bob,alice]]) {
      await self.page.getByPlaceholder('粘贴好友名片').fill(peer.card)
      await self.page.getByText('添加或更新好友').click()
      await expect(self.page.getByLabel('选择好友')).toBeVisible()
    }
    await alice.page.getByPlaceholder('输入消息或表情').fill('hello Bob')
    await alice.page.getByText('发送', { exact: true }).click()
    await expect(bob.page.getByText('hello Bob', { exact: true })).toBeVisible()
    await bob.page.getByRole('button', { name: '👍' }).first().click()
    await expect(alice.page.locator('.social-body').filter({ hasText: '👍' })).toBeVisible()

    // Existing contacts, messages and the signed live state must also appear on the main page.
    const page = alice.page
    await page.locator('nav [data-page="friends"]').click()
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
    await expect(bob.page.locator('.social-body').filter({ hasText: '😊' })).toBeVisible()
    await bob.page.getByText('关闭连接', { exact: true }).click()
    await expect(page.locator('.fr-person [data-state="offline"]')).toBeVisible({ timeout: 15000 })
  } finally {
    await Promise.all(apps.map(({ app }) => app.close()))
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
