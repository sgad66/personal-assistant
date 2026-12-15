import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function dialog(page: Page) {
  return page.getByRole('dialog', { name: '连接设置', exact: true })
}

async function capture(page: Page, name: string): Promise<void> {
  if (!process.env.PA_TEST_SCREENSHOTS) return
  await page.screenshot({ path: join(process.env.PA_TEST_SCREENSHOTS, name + '.png'), animations: 'disabled' })
}

async function desktop(dir: string, first: boolean, run: (page: Page, app: ElectronApplication) => Promise<void>): Promise<void> {
  const executablePath = process.env.PA_TEST_EXECUTABLE
  const app = await electron.launch({
    ...(executablePath ? { executablePath, args: [] } : { args: ['.'] }),
    env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100',
      LOCALAPPDATA: join(dir, 'local'), ARK_API_KEY: '' }
  })
  try {
    if (executablePath) {
      expect(await app.evaluate(({ app }) => app.isPackaged && app.getAppPath().endsWith('app.asar'))).toBe(true)
    }
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) errors.push(msg.text())
    })
    // Stub at the transport boundary, keeping the real IPC, on-disk vault, resolver and providers.
    await app.evaluate(({ net }) => {
      const calls: string[] = []
      Object.assign(globalThis, { aiTestCalls: calls })
      net.fetch = async (url, init) => {
        const endpoint = String(url)
        const headers = new Headers(init?.headers)
        const key = headers.get('x-api-key') ?? headers.get('authorization')?.replace(/^Bearer /, '')
        if (!key) return new Response('', { status: 404 })
        calls.push(endpoint)
        const validKey = endpoint.includes('anthropic.com') ? 'claude-test'
          : endpoint.includes('deepseek.com') ? 'deepseek-test' : 'other-test'
        if (key !== validKey) return Response.json({ error: 'invalid ' + key }, { status: 401 })
        if (endpoint.endsWith('/models')) {
          return Response.json({ data: ['deepseek-pro', 'deepseek-flash', 'another-model', 'chat-test'].map(id => ({ id })) })
        }
        if (endpoint.endsWith('/audio/transcriptions')) return Response.json({ text: '一二三四五六' })
        const body = String(init?.body)
        const content = body.includes('image/png') ? '2026' : body.includes('replyText')
          ? JSON.stringify({ replyText: '练习回答已收到', intentKind: 'chitchat', candidates: [], confidence: 1 })
          : JSON.stringify({ ok: true })
        return Response.json(endpoint.endsWith('/messages')
          ? { content: [{ type: 'text', text: content }] }
          : { choices: [{ message: { content } }] })
      }
    })
    if (first) await page.getByText('跳过教程', { exact: true }).click()
    await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ body: '', contentType: 'text/css' }))
    await run(page, app)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
}

async function openFromChat(page: Page, style = 'classic', width = 1240, height = 840): Promise<void> {
  await page.setViewportSize({ width, height })
  await page.evaluate(value => {
    localStorage.setItem('pa-ui-style-v1', value)
    localStorage.setItem('pa-theme-v2', value === 'nebula' ? 'dark' : 'light')
  }, style)
  await page.reload()
  await page.locator('nav [data-page="agent"]').click()
  await page.getByRole('button', { name: '连接设置', exact: true }).click()
  await expect(dialog(page).getByLabel('服务商', { exact: true })).toBeVisible()
}

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pa-ai-connect-'))
  writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
  writeFileSync(join(dir, 'data.json'), JSON.stringify({ careSettings: { enabled: false }, events: [] }))
  return dir
}

test('测试草稿、选模型、启用、重启、跨厂商对话及回到本机', async () => {
  const dir = fixture()
  try {
    await desktop(dir, true, async page => {
      await openFromChat(page)
      const modal = dialog(page)
      const key = modal.getByLabel('API Key', { exact: true })
      const provider = modal.getByLabel('服务商', { exact: true })
      const model = modal.getByLabel('模型 ID', { exact: true })
      const testButton = modal.getByRole('button', { name: '测试连接' })
      await expect(provider).toHaveValue('local')
      await capture(page, 'local')
      await modal.getByRole('button', { name: /DeepSeek/ }).click()
      await expect(provider).toHaveValue('deepseek')
      await key.fill('invalid-test')
      await testButton.click()
      await expect(modal.locator('.api-test-row')).toContainText('认证失败')
      await expect(modal).not.toContainText('invalid-test')
      await key.fill('deepseek-test')
      await expect(key).toHaveAttribute('type', 'password')
      await modal.getByRole('button', { name: '获取模型' }).click()
      const search = modal.getByRole('combobox', { name: '搜索模型' })
      await expect(search).toBeFocused()
      await capture(page, 'models')
      await search.fill('deepseek')
      await search.press('ArrowDown')
      await search.press('Enter')
      await expect(model).toHaveValue('deepseek-pro')
      await testButton.click()
      await expect(modal.locator('.api-success')).toContainText('连接成功')
      await model.fill('deepseek-flash')
      await expect(modal.locator('.api-success')).toHaveCount(0)
      await expect(page.locator('.chat-provider')).toContainText('本地解析')
      await testButton.click()
      await expect(modal.locator('.api-success')).toBeVisible()
      await capture(page, 'classic')
      await modal.getByRole('button', { name: '保存并使用' }).click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator('.chat-provider')).toContainText('DeepSeek')
    })
    await desktop(dir, false, async (page, app) => {
      await openFromChat(page)
      const modal = dialog(page)
      const key = modal.getByLabel('API Key', { exact: true })
      const provider = modal.getByLabel('服务商', { exact: true })
      const save = modal.getByRole('button', { name: '保存并使用' })
      await expect(provider).toHaveValue('deepseek')
      await expect(key).toHaveValue('')
      await expect(key).toHaveAttribute('placeholder', /已保存/)
      await modal.getByRole('button', { name: '测试连接' }).click()
      await expect(modal.locator('.api-success')).toBeVisible()
      await capture(page, 'saved')
      await provider.selectOption('anthropic')
      await expect(key).not.toHaveAttribute('placeholder', /已保存/)
      await key.fill('claude-test')
      await save.click()
      await expect(modal).toHaveCount(0)
      await expect(page.locator('.chat-provider')).toContainText('Claude')
      const input = page.getByLabel('对话输入框')
      await input.fill('如何练习深呼吸')
      await input.press('Enter')
      await expect(page.getByText('练习回答已收到', { exact: true }).first()).toBeVisible()
      const calls = await app.evaluate(() => (globalThis as typeof globalThis & { aiTestCalls: string[] }).aiTestCalls)
      expect(calls).toContain('https://api.deepseek.com/v1/chat/completions')
      expect(calls).toContain('https://api.anthropic.com/v1/messages')
      await page.locator('nav [data-page="more"]').click()
      await page.locator('.more-row').filter({ hasText: '通用' }).click()
      await page.getByRole('button', { name: 'AI 与连接' }).click()
      await page.getByRole('button', { name: '管理连接' }).click()
      await expect(provider).toHaveValue('anthropic')
      await provider.selectOption('deepseek')
      await expect(key).toHaveAttribute('placeholder', /已保存/)
      await modal.getByRole('button', { name: '移除密钥' }).click()
      await modal.getByRole('button', { name: '移除并切回本机' }).click()
      await expect(provider).toHaveValue('local')
      await save.click()
      await expect(modal).toHaveCount(0)
      await page.locator('nav [data-page="agent"]').click()
      await expect(page.locator('.chat-provider')).toContainText('本地解析')
    })
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('自定义 API 的地址校验、模型选择和跨来源密钥隔离', async () => {
  const dir = fixture()
  try {
    await desktop(dir, true, async (page, app) => {
      await openFromChat(page, 'classic', 975, 685)
      const modal = dialog(page)
      await modal.getByLabel('服务商', { exact: true }).selectOption('custom')
      const key = modal.getByLabel('API Key', { exact: true })
      const address = modal.getByLabel('API 地址', { exact: true })
      await address.fill('http://gateway.example/v1')
      await expect(key).toBeDisabled()
      await modal.getByRole('button', { name: '保存并使用' }).click()
      await expect(address).toBeFocused()
      await expect(modal.getByRole('alert')).toContainText('HTTPS')
      await address.fill('https://gateway.example/v1/chat/completions')
      await key.fill('other-test')
      await modal.getByRole('button', { name: '获取模型' }).click()
      const list = modal.getByRole('listbox')
      await expect(list).toBeInViewport({ ratio: 1 })
      await capture(page, 'custom-models')
      await modal.getByRole('option', { name: 'chat-test' }).click()
      await modal.getByRole('button', { name: '测试连接' }).click()
      await expect(modal.locator('.api-success')).toBeVisible()
      await address.fill('https://gateway.example:8443/v1')
      await expect(key).toHaveValue('')
      await expect(modal.locator('.api-success')).toHaveCount(0)
      await modal.getByRole('button', { name: '测试连接' }).click()
      await expect(modal.getByRole('alert')).toContainText('API Key')
      const calls = await app.evaluate(() => (globalThis as typeof globalThis & { aiTestCalls: string[] }).aiTestCalls)
      expect(calls).toEqual(['https://gateway.example/v1/models', 'https://gateway.example/v1/chat/completions'])
    })
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('三主题的宽窄窗口、键盘切换、沙盒和独立语音服务', async () => {
  const dir = fixture()
  try {
    await desktop(dir, true, async page => {
      for (const style of ['nebula', 'pixel16', 'classic']) {
        await openFromChat(page, style, 1024, 720)
        const modal = dialog(page)
        const provider = modal.getByLabel('服务商', { exact: true })
        await provider.selectOption('openai')
        await modal.getByLabel('API Key', { exact: true }).fill('other-test')
        await modal.getByRole('button', { name: /三项都用/ }).click()
        await modal.getByRole('tab', { name: /文字对话/ }).press('ArrowRight')
        await expect(modal.getByRole('tab', { name: /图片识别/ })).toBeFocused()
        await expect(modal.getByText(/日常图片仍在本机/)).toBeVisible()
        await expect(provider.locator('option[value="deepseek"]')).toHaveCount(0)
        await modal.getByRole('button', { name: '测试连接' }).click()
        await expect(modal.locator('.api-success')).toBeVisible()
        await capture(page, style + '-vision')
        await modal.getByRole('tab', { name: /语音转写/ }).click()
        await modal.getByRole('button', { name: '测试连接' }).click()
        await expect(modal.locator('.api-success')).toBeVisible()
        await provider.selectOption('openspeech')
        await expect(modal.getByLabel('资源 ID', { exact: true })).toBeVisible()
        await expect(modal.getByRole('button', { name: '获取模型' })).toHaveCount(0)
        for (const [width, height] of [[660, 460], [390, 760]]) {
          await page.setViewportSize({ width, height })
          await expect(modal.getByRole('button', { name: '保存并使用' })).toBeInViewport({ ratio: 1 })
          await expect.poll(() => modal.evaluate(el => [el, ...el.querySelectorAll('.api-body, .api-editor, .api-form')]
            .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true)
          await capture(page, style + '-' + width)
        }
        await page.keyboard.press('Escape')
        await expect(modal.getByRole('alertdialog')).toBeVisible()
        await expect(modal.getByRole('button', { name: '继续编辑' })).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(modal.getByRole('alertdialog')).toHaveCount(0)
        await page.keyboard.press('Escape')
        await modal.getByRole('button', { name: '放弃更改' }).click()
        await expect(modal).toHaveCount(0)
      }
    })
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
