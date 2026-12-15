import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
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
  it('星云两入口使用同一动画，阶段和说明只作文本，步骤可隐藏', () => {
    const options = {
      uiStyle: 'nebula', theme: 'dark', percent: 38, stepIndex: 1,
      stage: '<检查> & {{steps}}', detail: '</script> "$&"', showSteps: false
    } as const
    const app = buildSplashHtml(options)
    const launcher = splashTemplate.buildSplashHtml(options)
    for (const html of [app, launcher]) {
      expect(html).toContain('&lt;检查&gt; &amp; {{steps}}')
      expect(html).toContain('&lt;/script&gt; &quot;$&amp;&quot;')
      expect(html).toContain('id="stepsBar"></div>')
      expect(html).toContain('prefers-reduced-motion: reduce')
    }
    expect(launcher).toContain('data:image/jpeg;base64,')
    const withoutSource = (html: string) => html.replace(/url\("[^"]+"\)/, '').replace(/\r\n/g, '\n')
    expect(withoutSource(app)).toBe(withoutSource(launcher))
  })

  it.each(['classic', 'pixel16', 'nebula'] as const)('%s 在首次收到 96% 时从零递增，并在关闭前完成', (uiStyle) => {
    for (const build of [buildSplashHtml, splashTemplate.buildSplashHtml]) {
      const html: string = build({ uiStyle, percent: 0 })
      expect(html).toContain('>时屿</div>')
      const counter = { textContent: '' }
      const window = {} as { __setSplashProgress: (data: object) => void }
      let frame: (now: number) => void = () => { throw new Error('没有动画帧') }
      runInNewContext(html.split('<script>')[1]!.split('</script>')[0]!, {
        window,
        document: {
          getElementById: (id: string) => id === 'pctText' ? counter : null,
          querySelectorAll: () => [],
          body: { classList: { remove: () => undefined } }
        },
        requestAnimationFrame: (callback: typeof frame) => { frame = callback; return 1 }
      })
      window.__setSplashProgress({ percent: 96 })
      frame(0)
      expect(counter.textContent).toBe('0%')
      frame(160)
      const midway = parseInt(counter.textContent)
      expect(midway).toBeGreaterThan(0)
      expect(midway).toBeLessThan(96)
      window.__setSplashProgress({ percent: 10 })
      frame(180)
      expect(parseInt(counter.textContent)).toBeGreaterThan(midway)
      window.__setSplashProgress({ status: 'done' })
      frame(200)
      frame(600)
      expect(counter.textContent).toBe('100%')
    }
  })

  it('buildSplashHtml 与 splash-template 针对 pixel16 与 classic(浅/深) 输出不同主题结构与配色', () => {
    const pixelHtml = buildSplashHtml({ uiStyle: 'pixel16', theme: 'light', skyMode: 'day', percent: 45 })
    const classicLightHtml = buildSplashHtml({ uiStyle: 'classic', theme: 'light', percent: 45 })
    const classicDarkHtml = buildSplashHtml({ uiStyle: 'classic', theme: 'dark', percent: 45 })
    const nebulaHtml = buildSplashHtml({ uiStyle: 'nebula', theme: 'dark', percent: 66 })

    expect(pixelHtml).toContain('data-ui-theme="pixel16"')
    expect(pixelHtml).toContain('data-sky="day"')
    expect(pixelHtml).toContain('冒险者日历准备中')
    expect(pixelHtml).toContain('16-BIT')
    expect(pixelHtml).toContain('id="pctText">0%')
    expect(pixelHtml).toContain('setTargetPct(45)')
    expect(pixelHtml).toContain('class="px-fill"')
    expect(pixelHtml).toContain('class="px-calendar"')
    expect(pixelHtml).toContain('height: 10px')
    expect(pixelHtml).not.toContain('px-seg')

    expect(classicLightHtml).toContain('data-ui-theme="classic"')
    expect(classicLightHtml).toContain('data-theme="light"')
    expect(classicLightHtml).toContain('把要记住的事，交给今天')

    expect(classicDarkHtml).toContain('data-ui-theme="classic"')
    expect(classicDarkHtml).toContain('data-theme="dark"')

    expect(splashBackgroundColor('classic', 'light')).toBe('#f6f2e9')
    expect(splashBackgroundColor('classic', 'dark')).toBe('#1b1915')
    expect(splashBackgroundColor('pixel16', 'light', 'day')).toBe('#223354')
    expect(splashBackgroundColor('nebula', 'dark')).toBe('#070d18')
    expect(resolveSplashSkyMode('dark', 12)).toBe('night')

    expect(nebulaHtml).toContain('data-ui-theme="nebula"')
    expect(nebulaHtml).toContain('nb-planet')
    expect(nebulaHtml).toContain('id="nebulaFill"')
    expect(nebulaHtml).toContain('id="pctText">0%')
    expect(nebulaHtml).toContain('setTargetPct(66)')
    expect(nebulaHtml).toContain('把要记住的事，交给今天')

    const cjsPixel = splashTemplate.buildSplashHtml({ uiStyle: 'pixel16', theme: 'dark', percent: 60 })
    const cjsClassic = splashTemplate.buildSplashHtml({ uiStyle: 'classic', theme: 'dark', percent: 60 })
    const cjsNebula = splashTemplate.buildSplashHtml({ uiStyle: 'nebula', theme: 'dark', percent: 60 })
    expect(cjsPixel).toContain('data-ui-theme="pixel16"')
    expect(cjsPixel).toContain('setTargetPct(60)')
    expect(cjsClassic).toContain('data-ui-theme="classic"')
    expect(cjsClassic).toContain('data-theme="dark"')
    expect(cjsNebula).toContain('data-ui-theme="nebula"')
    expect(cjsNebula).toContain('nb-planet')
    expect(cjsNebula).toContain('setTargetPct(60)')
  })

  it('readUiPrefs 按 .app-data/ui-prefs.json -> .launcher/ui-theme.json -> 默认 pixel16/light 回退', () => {
    const root = makeTempDir('splash-prefs-')
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'pixel16', theme: 'light' })

    mkdirSync(path.join(root, '.launcher'), { recursive: true })
    writeFileSync(path.join(root, '.launcher', 'ui-theme.json'), JSON.stringify({ uiStyle: 'nebula', theme: 'dark' }))
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'nebula', theme: 'dark' })

    mkdirSync(path.join(root, '.app-data'), { recursive: true })
    writeFileSync(path.join(root, '.app-data', 'ui-prefs.json'), JSON.stringify({ uiStyle: 'pixel16', theme: 'dark' }))
    expect(splashTemplate.readUiPrefs(root)).toEqual({ uiStyle: 'pixel16', theme: 'dark' })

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
