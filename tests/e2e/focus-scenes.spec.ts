import { expect, test } from '@playwright/test'
import { _electron as electron, type Page } from 'playwright'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// This spec is compiled with the Node project. Keep its browser contract
// local rather than adding the DOM library to the whole Electron backend.
type SceneCanvas = {
  getContext(id: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } }
  toDataURL(): string
}
type SceneVideo = { currentTime: number; duration: number; readyState: number; videoWidth: number }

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
    await page.setViewportSize({ width: 941, height: 557 })
    await button('场景设置，树屋书阁').click()
    const menu = page.getByRole('region', { name: '场景设置' })
    const companion = menu.getByRole('switch', { name: '人物陪伴' })
    await expect(companion).toBeChecked()
    const bounds = await menu.boundingBox()
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(941)
    await button('霞光树荫').click()
    expect((await menu.boundingBox())!.x).toBeCloseTo(bounds!.x)
    await button('自动匹配').click()
    await menu.getByRole('slider', { name: '动态强度' }).press('Home')
    const preview = page.locator('.focus-landscape canvas')
    await expect(preview).toHaveCount(1)
    // Sample the actual painted tile, with time held still so ambient
    // effects cannot masquerade as the character appearing or disappearing.
    const tile = () => preview.evaluate(el => {
      const canvas = el as unknown as SceneCanvas
      const data = canvas.getContext('2d').getImageData(69, 190, 46, 32).data
      return data.reduce((sum, n) => sum + n, 0)
    })
    await expect.poll(tile).toBeGreaterThan(0)
    const withReader = await tile()
    await companion.click()
    // A newly created surface can dither gradient colours by a few channel
    // values. Require a substantial image change for the desk and character.
    const difference = async (baseline: number) => Math.abs(await tile() - baseline)
    await expect.poll(() => difference(withReader)).toBeGreaterThan(2000)
    const withoutReader = await tile()
    await page.keyboard.press('Escape')
    await button('返回').click()
    await button('专注').click()
    await button('场景设置，树屋书阁').click()
    await expect(companion).not.toBeChecked()
    await expect.poll(() => difference(withoutReader)).toBeLessThan(500)
    await companion.click()
    await expect.poll(() => difference(withoutReader)).toBeGreaterThan(2000)
    await menu.getByRole('slider', { name: '动态强度' }).press('End')
    await page.keyboard.press('Escape')
    await button('自定义').click()
    const minutes = page.getByLabel('时长（分钟）')
    await expect(minutes).toBeFocused()
    await minutes.fill('90')
    await expect(page.locator('.focus-timer-digits')).toHaveText('01:30:00')
    await button('25 分钟').click()
    await expect(minutes).toHaveCount(0)
    await page.getByLabel('专注事项', { exact: true }).fill('写代码')
    const scene = page.locator('.focus-backdrop[data-scene="code"][data-activity="code"]')
    await expect(scene).toBeVisible()
    await button('开始专注').click()
    await expect(button('暂停计时')).toBeVisible()
    await expect(page.locator('.focus-timer-title span')).toBeVisible()
    await expect(page.locator('.focus-timer-status')).toHaveText('专注中')
    await expect(page.locator('.focus-bitmap')).toBeVisible()
    const timer = page.getByRole('timer')
    const canvas = scene.locator('canvas.focus-effects')
    await expect(canvas).toBeVisible()

    // Compare the effects layer in the renderer so clock changes cannot affect the frame check.
    const framesDiffer = (interval: number, target = canvas) => target.evaluate(async (el, ms) => {
      const layer = el as unknown as SceneCanvas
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

    await button('场景设置，霓虹阁楼').click()
    await button('港湾咖啡馆').click()
    await page.keyboard.press('Escape')
    const cafe = page.locator('.focus-backdrop[data-scene="cafe"][data-activity="code"]')
    const selectedImage = await cafe.locator('img.focus-art').getAttribute('src')
    const nextWindow = app.waitForEvent('window')
    await button('切换到置顶浮窗').click()
    const floating = await nextWindow
    floating.on('pageerror', captureError)
    await expect(floating).toHaveURL(/#focus-timer$/)
    await button('暂停计时', floating).click()
    await expect(button('继续计时', floating)).toBeVisible()
    const resumeBox = (await button('继续计时', floating).boundingBox())!
    expect(resumeBox.width).toBeCloseTo(resumeBox.height, 0)
    await expect(floating.locator('.focus-float-art')).toHaveAttribute('src', selectedImage!)
    const remaining = await floating.getByRole('timer').textContent()
    await Promise.all([floating.waitForEvent('close'), button('恢复专注界面', floating).click()])
    await expect(button('继续计时')).toBeVisible()
    await expect.poll(() => timer.textContent()).toBe(remaining)
    await expect(cafe).toBeVisible()
    await button('结束专注').click()
    await button('结束并退出').click()
    await expect(button('专注')).toBeVisible()
    const video = page.locator('video.focus-loop')
    const position = () => video.evaluate(el => (el as unknown as SceneVideo).currentTime)
    const resizeFilm = async (width: number, height: number) => {
      await page.setViewportSize({ width, height })
      // Electron can still report the preceding portrait layout for one frame.
      await expect.poll(async () => (await video.boundingBox())?.width).toBeCloseTo(width, 0)
      return (await video.boundingBox())!
    }
    for (const [theme, library] of [['classic', '日光图书馆'], ['nebula', '轨道书舱']]) {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.evaluate(theme => {
        const store = (globalThis as unknown as { localStorage: { setItem(key: string, value: string): void } }).localStorage
        store.setItem('pa-ui-style-v1', theme)
      }, theme)
      await page.reload()
      await button('专注').click()
      await button('场景设置，' + library).click()
      // A still poster is sufficient until motion is enabled.
      await expect(video).toBeVisible()
      await expect(video).toHaveAttribute('poster', /\.webp$/)
      await expect(video).toHaveJSProperty('paused', true)
      await companion.click()
      await expect(video).toHaveCount(0)
      await expect(preview).toBeVisible()
      expect(await framesDiffer(350, preview)).toBe(false)
      await companion.click()
      await expect(video).toBeVisible()
      await expect(preview).toHaveCount(0)
      const panel = (await menu.boundingBox())!
      expect(panel.x).toBeGreaterThanOrEqual(0)
      expect(panel.x + panel.width).toBeLessThanOrEqual(390)
      expect(panel.y + panel.height).toBeLessThanOrEqual(844)
      await page.keyboard.press('Escape')
      // In portrait the window and the companion must both remain in frame.
      const tasks = theme === 'classic' ? ['画画'] : ['做题', '喝茶', '打字', '画画']
      for (const task of tasks) {
        await page.getByLabel('专注事项', { exact: true }).fill(task)
        const film = await resizeFilm(390, 844)
        expect(film.x).toBeCloseTo(0, 0)
        expect(film.height).toBeCloseTo(390 * 9 / 16, 0)
        expect(film.y + film.height).toBeLessThan((await page.locator('.focus-tools').boundingBox())!.y)
      }
      await expect(page.locator('.focus-backdrop[data-scene="studio"]')).toBeVisible()
      await button('添加步骤').click()
      await expect(page.getByLabel('估时步骤')).toBeFocused()
      for (const [width, height] of [[650, 660], [850, 710], [1140, 785], [1366, 768]]) {
        const film = await resizeFilm(width, height)
        // Account for any cover crop. Electron can briefly report the portrait
        // button position even after the video has reached the requested width.
        const frameWidth = Math.max(film.width, film.height * 16 / 9)
        for (const selector of ['.focus-task:first-child', '.focus-step', '.focus-durations', '.focus-custom .focus-primary']) {
          const control = page.locator(selector)
          await expect.poll(async () => {
            const box = (await control.boundingBox())!
            return theme === 'classic'
              ? film.x + film.width - frameWidth * .29 - (box.x + box.width)
              : box.x - (film.x + frameWidth * .31)
          }, { message: `${theme} ${width}×${height} ${selector} must clear the easel` }).toBeGreaterThan(0)
        }
      }
      await page.getByLabel('专注事项', { exact: true }).fill('写代码')
      await expect(scene).toBeVisible()
      await expect(scene).toHaveAttribute('data-side', theme === 'classic' ? 'right' : 'left')
      for (const [width, height] of [[650, 660], [941, 557], [1366, 768]]) {
        const plate = await resizeFilm(width, height)
        // The desk is on the right in the classic scene and on the left in orbit.
        const fields = page.locator('.focus-task, .focus-durations')
        await expect(fields).toHaveCount(3)
        for (const field of await fields.all()) {
          const controls = (await field.boundingBox())!
          if (theme === 'classic') {
            expect(controls.x + controls.width).toBeLessThan(plate.x + plate.width * .7)
          } else {
            expect(controls.x).toBeGreaterThan(plate.x + plate.width * .31)
          }
        }
      }
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await button('开始专注').click()
      await expect(video).toHaveJSProperty('muted', true)
      await expect(video).toHaveJSProperty('loop', true)
      await expect.poll(() => video.evaluate(el => {
        const clip = el as unknown as SceneVideo
        return clip.readyState >= 2 && clip.videoWidth > 0 && Number.isFinite(clip.duration) && clip.duration > 0
      })).toBe(true)
      // Seek near the end to exercise the native loop without waiting a full cycle.
      const duration = await video.evaluate(el => {
        const clip = el as unknown as SceneVideo
        clip.currentTime = clip.duration - .3
        return clip.duration
      })
      await expect.poll(position).toBeLessThan(duration / 2)
      await button('暂停计时').click()
      await expect(video).toHaveJSProperty('paused', true)
      await page.setViewportSize({ width: 650, height: 560 })
      const resume = await button('继续计时').boundingBox()
      expect(resume!.x + resume!.width / 2).toBeCloseTo(325, 0)
      const pausedAt = await position()
      await button('继续计时').click()
      await expect.poll(position).not.toBe(pausedAt)
      await button('结束专注').click()
      await button('结束并退出').click()
      await expect(button('专注')).toBeVisible()
    }
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
