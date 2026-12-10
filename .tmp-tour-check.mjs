import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

mkdirSync('.tmp-shots', { recursive: true })

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.PA_USER_DATA = 'C:\\Users\\shfgh\\Desktop\\personal assistant main\\.tmp-userdata'

const app = await electron.launch({
  args: ['out/main/index.js'],
  env
})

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
if (!win) {
  win = await app.firstWindow()
  await new Promise((r) => setTimeout(r, 2000))
}

await app.evaluate(async ({ BrowserWindow }) => {
  const wins = BrowserWindow.getAllWindows()
  const target = wins[wins.length - 1]
  target.setSize(1280, 860)
  target.show()
})
await win.waitForTimeout(2000)

const shots = []
const snap = async (name) => {
  await win.waitForTimeout(700)
  await win.screenshot({ path: `.tmp-shots/${name}.png` })
  shots.push(name)
}

await snap('01-welcome')

const clickNext = async () => {
  await win.getByRole('button', { name: /开始上手|下一步/ }).first().click()
}

for (let i = 0; i < 12; i++) {
  const hasNext = await win.getByRole('button', { name: /开始上手|下一步/ }).count()
  if (!hasNext) break
  await clickNext()
  await win.waitForTimeout(900)
  const title = await win.locator('#ob-title').textContent().catch(() => null)
  console.log(`step ${i + 1}:`, title)
  await win.screenshot({ path: `.tmp-shots/step-${String(i + 1).padStart(2, '0')}.png` })
}

console.log('shots:', shots.length)
await app.close()
