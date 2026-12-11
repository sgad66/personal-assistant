import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildSplashHtml, resolveSplashSkyMode, splashBackgroundColor } from '../../src/shared/ui/splash-html'

const ROOT = path.resolve(__dirname, '../..')
const splashTemplate = require(path.resolve(ROOT, 'scripts/launcher/lib/splash-template.cjs'))
const { parseArgs } = require(path.resolve(ROOT, 'scripts/launcher/launch.cjs'))

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('主题化加载进度界面与启动参数解析', () => {
  it('buildSplashHtml 与 splash-template 针对 pixel16、classic(浅/深) 与 nebula 输出不同主题结构与配色', () => {
    const pixelHtml = buildSplashHtml({ uiStyle: 'pixel16', theme: 'light', skyMode: 'day', percent: 45 })
    const classicLightHtml = buildSplashHtml({ uiStyle: 'classic', theme: 'light', percent: 45 })
    const classicDarkHtml = buildSplashHtml({ uiStyle: 'classic', theme: 'dark', percent: 45 })
    const nebulaHtml = buildSplashHtml({ uiStyle: 'nebula', theme: 'dark', percent: 68 })

    expect(pixelHtml).toContain('data-ui-theme="pixel16"')
    expect(pixelHtml).toContain('data-sky="day"')
    expect(pixelHtml).toContain('冒险者日历准备中')
    expect(pixelHtml).toContain('16-BIT')
    expect(pixelHtml).toContain('45%')
    expect(pixelHtml).toContain('class="px-fill"')
    expect(pixelHtml).toContain('class="px-calendar"')
    expect(pixelHtml).toContain('height: 10px')
    expect(pixelHtml).not.toContain('px-seg')

    expect(classicLightHtml).toContain('data-ui-theme="classic"')
    expect(classicLightHtml).toContain('data-theme="light"')
    expect(classicLightHtml).toContain('把要记住的事，交给今天')

    expect(classicDarkHtml).toContain('data-ui-theme="classic"')
    expect(classicDarkHtml).toContain('data-theme="dark"')

    expect(nebulaHtml).toContain('data-ui-theme="nebula"')
    expect(nebulaHtml).toContain('星轨正在校准')
    expect(nebulaHtml).toContain('class="nb-orbit"')
    expect(nebulaHtml).toContain('68%')

    expect(splashBackgroundColor('classic', 'light')).toBe('#f6f2e9')
    expect(splashBackgroundColor('classic', 'dark')).toBe('#1b1915')
    expect(splashBackgroundColor('pixel16', 'light', 'day')).toBe('#223354')
    expect(splashBackgroundColor('nebula', 'dark')).toBe('#060918')
    expect(resolveSplashSkyMode('dark', 12)).toBe('night')

    const cjsPixel = splashTemplate.buildSplashHtml({ uiStyle: 'pixel16', theme: 'dark', percent: 60 })
    const cjsClassic = splashTemplate.buildSplashHtml({ uiStyle: 'classic', theme: 'dark', percent: 60 })
    const cjsNebula = splashTemplate.buildSplashHtml({ uiStyle: 'nebula', theme: 'dark', percent: 72 })
    expect(cjsPixel).toContain('data-ui-theme="pixel16"')
    expect(cjsPixel).toContain('60%')
    expect(cjsClassic).toContain('data-ui-theme="classic"')
    expect(cjsClassic).toContain('data-theme="dark"')
    expect(cjsNebula).toContain('data-ui-theme="nebula"')
    expect(cjsNebula).toContain('星轨正在校准')
    expect(cjsNebula).toContain('72%')
  })

  it('readUiPrefs 按 .app-data/ui-prefs.json -> .launcher/ui-theme.json -> 默认 pixel16/light 回退并保留 nebula', () => {
    const root = makeTempDir('splash-prefs-')
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'pixel16', theme: 'light' })

    mkdirSync(path.join(root, '.launcher'), { recursive: true })
    writeFileSync(path.join(root, '.launcher', 'ui-theme.json'), JSON.stringify({ uiStyle: 'classic', theme: 'dark' }))
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'classic', theme: 'dark' })

    mkdirSync(path.join(root, '.app-data'), { recursive: true })
    writeFileSync(path.join(root, '.app-data', 'ui-prefs.json'), JSON.stringify({ uiStyle: 'pixel16', theme: 'dark' }))
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'pixel16', theme: 'dark' })

    writeFileSync(path.join(root, '.app-data', 'ui-prefs.json'), JSON.stringify({ uiStyle: 'nebula', theme: 'dark' }))
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'nebula', theme: 'dark' })

    writeFileSync(
      path.join(root, '.app-data', 'ui-prefs.json'),
      '\uFEFF' + JSON.stringify({ uiStyle: 'nebula', theme: 'dark' }),
      'utf-8'
    )
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'nebula', theme: 'dark' })
  })

  it('launch.cjs parseArgs 正确解析 --gui / --silent / --external-splash / --progress-file', () => {
    const parsed = parseArgs(['--mode', 'prod', '--gui', '--silent', '--external-splash', '--progress-file', '.launcher/tmp/p.json'])
    expect(parsed.mode).toBe('prod')
    expect(parsed.gui).toBe(true)
    expect(parsed.silent).toBe(true)
    expect(parsed.externalSplash).toBe(true)
    expect(parsed.progressFile).toBe(path.resolve('.launcher/tmp/p.json'))
  })
})
