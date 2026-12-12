import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('社群导入、图文发帖、互动持久化与独立重置', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-forum-demo-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env,
    PA_USER_DATA: dir, PA_SHARED_DIR: join(dir, 'shared'), PA_SPLASH_MS: '100' } })
  let app = await launch()
  const mainWindow = async () => {
    const page = app.windows().find(w => w.url().startsWith('file:')) ??
      await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
    page.setDefaultTimeout(8000)
    return page
  }
  try {
    let page = await mainWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByText('跳过教程', { exact: true }).click()
    await page.locator('nav [data-page="community"]').click()
    let posts = page.locator('.fw-feed .fw-post')
    await expect(posts).toHaveCount(5)
    for (let i = 0; i < 4; i++) {
      const apply = posts.nth(i).locator('.fw-apply')
      await apply.click()
      await expect(page.locator('.fw-notice').first()).toHaveAttribute('role', 'status', { timeout: 1800 })
      await expect(apply).toHaveText('已应用')
    }
    await button('发布帖子').click()
    const editor = page.locator('.fw-editor')
    await editor.locator('[name=title]').fill('本地分享')
    await editor.locator('[name=body]').fill('分享我的过滤规则')
    await editor.locator('input[type=file]').setInputFiles('src/renderer/assets/forum-orbit.png')
    await expect(editor.locator('.fw-preview')).toBeVisible()
    await editor.locator('#fw-json').fill('{')
    await button('发布').click()
    await expect(editor).toContainText('JSON 格式有误')
    await button('填入当前助手配置').click()
    await expect(editor.locator('#fw-json')).toHaveValue(/答辩/)
    await button('发布').click()
    let post = posts.filter({ hasText: '本地分享' })
    await post.getByLabel('收藏', { exact: true }).click()
    await post.getByLabel('点赞', { exact: true }).click()
    await post.locator('.fw-read').click()
    await page.locator('dialog .fw-config-title').click()
    await expect(page.locator('dialog pre')).toContainText('答辩')
    await page.getByLabel('评论内容').fill('测试评论')
    await button('发表评论').click()
    await expect(page.locator('.fw-comments')).toContainText('测试评论')
    await page.keyboard.press('Escape')
    await app.close()
    app = await launch()
    page = await mainWindow()
    posts = page.locator('.fw-feed .fw-post')
    post = posts.filter({ hasText: '本地分享' })
    await page.waitForSelector('.app-shell')
    await page.keyboard.press('Control+7')
    await button('我的收藏').click()
    await expect(posts).toHaveCount(1)
    await expect(post.getByLabel('取消点赞')).toBeVisible()
    await post.getByLabel('预览大图').click()
    await expect(page.locator('dialog img')).toBeVisible()
    await page.keyboard.press('Escape')
    await post.locator('.fw-read').click()
    await expect(page.locator('.fw-comments')).toContainText('测试评论')
    await page.keyboard.press('Escape')
    await button('社群更多操作').click()
    await button('重置演示数据').click()
    await button('确认重置').click()
    await expect(posts).toHaveCount(5)
    await expect(page.locator('.fw-feed .fw-apply[data-applied=true]')).toHaveCount(4)
    await button('在助手中使用').click()
    await expect(page.locator('.composer-wrap textarea').first()).toHaveValue(/根据我今天的日程和待办/)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
