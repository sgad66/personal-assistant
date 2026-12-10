import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

mkdirSync('.tmp-shots', { recursive: true })

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.PA_USER_DATA = 'C:\\Users\\shfgh\\Desktop\\personal assistant main\\.tmp-userdata'

const app = await electron.launch({ args: ['out/main/index.js'], env })
const isMain = (w) => !w.url().startsWith('data:')
let win = null
for (let i = 0; i < 40; i++) {
  const found = app.windows().find(isMain)
  if (found) {
    win = found
    break
  }
  await new Promise((r) => setTimeout(r, 250))
}
if (!win) win = await app.firstWindow()

await app.evaluate(async ({ BrowserWindow }) => {
  const wins = BrowserWindow.getAllWindows()
  wins[wins.length - 1].setSize(1280, 860)
})
await win.waitForTimeout(1500)

const next = () => win.getByRole('button', { name: /开始上手|下一步/ }).first().click()

const runVariant = async (label, prefs) => {
  await win.evaluate((p) => {
    localStorage.setItem('pa-theme-v2', p.theme)
    localStorage.setItem('pa-ui-style-v1', p.ui)
    localStorage.removeItem('pa-onboarding-seen-v1')
  }, prefs)
  await win.reload()
  await win.waitForTimeout(2500)
  await win.screenshot({ path: `.tmp-shots/${label}-a-welcome.png` })
  for (let i = 1; i <= 3; i++) {
    await next()
    await win.waitForTimeout(800)
    await win.screenshot({ path: `.tmp-shots/${label}-b-step${i}.png` })
  }
  console.log(label, 'ok')
}

await runVariant('light', { theme: 'light', ui: 'pixel16' })
await runVariant('classic', { theme: 'light', ui: 'classic' })

await app.close()
