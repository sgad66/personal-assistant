import { expect, test } from '@playwright/test'
import { _electron as electron, type Page } from 'playwright'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fixtures = process.env.PA_OFFLINE_FIXTURES ?? ''
const runtime = process.env.PA_SHARED_DIR ?? ''
const executablePath = process.env.PA_TEST_EXECUTABLE
const timeout = 90_000
test.skip(!fixtures || !(runtime || executablePath), '按 docs/offline-ai.md 生成测试媒体并指定本地识别环境后运行')
test.setTimeout(240_000)

// Exercise the real recorder, WAV conversion, IPC and recognizer. The only
// replacement is the input stream. It never connects to speakers or a mic.
async function record(page: Page, name: string) {
  const audioFixture: (encoded: string) => void = require('../offline/audio-stream.cjs')
  await page.evaluate(audioFixture, readFileSync(join(fixtures, name)).toString('base64'))
  await page.getByRole('button', { name: '语音', exact: true }).click()
  await expect(page.locator('.recording-strip')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-fixture-ended', 'yes')
  await page.getByRole('button', { name: '停止并添加' }).click()
  await expect(page.locator('.attachment-chip.is-voice')).toHaveCount(1)
}

async function picture(page: Page, name: string) {
  await page.locator('.composer input[type=file]').setInputFiles(join(fixtures, name))
  await expect(page.locator('.attachment-chip:not(.is-voice)')).toHaveCount(1)
}

async function send(page: Page, text = '') {
  const replies = page.locator('.bubble.assistant[data-message-id]')
  const count = await replies.count()
  if (text) await page.getByLabel('对话输入框').fill(text)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(replies).toHaveCount(count + 1, { timeout })
  return replies.last()
}

async function withMedia(mode: 'ready' | 'no-model' | 'no-runtime', run: (page: Page) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'pa-media-ui-'))
  const data = join(dir, 'data.json')
  const models = join(dir, 'models')
  try {
    // No inherited accounts, Qwen files, calendars or microphone permissions.
    mkdirSync(models)
    if (!executablePath && mode !== 'no-runtime') symlinkSync(join(runtime, '.media-env'), join(dir, '.media-env'), 'junction')
    if (!executablePath && mode === 'ready') {
      for (const name of ['tokens.txt', 'model.int8.onnx']) copyFileSync(join(runtime, 'models', name), join(models, name))
    }
    writeFileSync(join(dir, 'monitor-state.json'), JSON.stringify({ settings: { checkinEnabled: false } }))
    writeFileSync(data, JSON.stringify({ careSettings: { enabled: false }, events: [] }))
    const app = await electron.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--use-fake-device-for-media-stream', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
        ...(executablePath ? [] : ['.', '--skip-media'])],
      env: { ...process.env, PA_USER_DATA: dir, PA_SHARED_DIR: dir, PA_SPLASH_MS: '100',
        ARK_API_KEY: '', LOCALAPPDATA: join(dir, 'local'),
        ...(executablePath ? { PATH: join(process.env.SystemRoot || 'C:\\Windows', 'System32') } : {}) }
    })
    try {
      if (executablePath) expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true)
      const page = app.windows().find(w => w.url().startsWith('file:')) ??
        await app.waitForEvent('window', { predicate: w => w.url().startsWith('file:') })
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route(/^https?:/, route => route.abort())
      await page.getByText('跳过教程', { exact: true }).click()
      await page.locator('nav [data-page="agent"]').click()
      await expect(page.locator('.chat-provider .is-local')).toBeVisible()
      await run(page)
      expect(errors).toEqual([])
    } finally {
      await app.close()
    }
    return JSON.parse(readFileSync(data, 'utf8'))
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('纯本地输入框识别截图、语音随图提问与语音提醒，只有最后一条入库', async () => {
  let before = 0
  const db = await withMedia('ready', async page => {
    await expect(await send(page, '25加上36是多少？')).toContainText('61')
    await picture(page, 'order.png')
    await expect(await send(page)).toContainText('35.80')
    await picture(page, 'table.png')
    await record(page, 'classroom.wav')
    const reply = await send(page)
    await expect(reply).toContainText(/大学英语.*主楼302/s)
    await expect(reply).not.toContainText('高等数学')
    await expect(page.locator('.msg-voice-transcript').last()).toContainText('大学英语')
    await expect(page.locator('.msg-voice-transcript').last()).not.toContainText('高等数学')
    await expect(page.locator('.decision-card')).toHaveCount(0)
    await record(page, 'water.wav')
    before = Date.now()
    await expect(await send(page)).toContainText(/喝水.*提前 10 分钟/s)
    await expect(page.locator('.msg-voice-transcript').last()).toContainText('喝水')
  })
  expect(db.events).toMatchObject([{ title: '喝水', sourceModality: 'voice' }])
  expect(Math.abs(db.events[0].startAt - (before + 30 * 60_000))).toBeLessThan(90_000)
  expect(db.reminders).toMatchObject([{ eventId: db.events[0].eventId, plannedAt: db.events[0].startAt - 10 * 60_000 }])
})

test('缺少 SenseVoice 时录音给出本地修复提示，文字问答仍可用', async () => {
  test.skip(!!executablePath, '安装包自带只读模型，缺失场景在源码环境验证')
  const db = await withMedia('no-model', async page => {
    await record(page, 'water.wav')
    await expect(await send(page)).toContainText('本地语音转写组件')
    await expect(await send(page, '90分钟等于几小时？')).toContainText('1.5小时')
  })
  expect(db.events).toHaveLength(0)
})

test('静音与空图不录入，明确要求录入的群聊截图保留时段、地点、备注和来源区域', async () => {
  const db = await withMedia('ready', async page => {
    await record(page, 'silence.wav')
    await expect(await send(page)).toContainText('没听清')
    await picture(page, 'blank.png')
    await expect(await send(page)).toContainText('未从图片中识别到可读内容')
    await picture(page, 'chat.png')
    await expect(await send(page, '把这张图的安排加入日历')).toContainText(/已安排.*开会/s)
    await expect(page.locator('.bubble.assistant').last()).toContainText('PP-OCRv4')
  })
  expect(db.events).toMatchObject([{
    title: '开会', location: '会议室', note: expect.stringContaining('电脑'),
    sourceMediaId: expect.any(String),
    evidence: { label: '截图识别', highlight: '开会', region: { left: expect.any(Number), bottom: expect.any(Number) } }
  }])
  expect(new Date(db.events[0].startAt).getHours()).toBe(15)
  expect(new Date(db.events[0].endAt).getHours()).toBe(17)
})

test('本地媒体环境缺失时只提示补齐，失败附件所带文字不触发写入', async () => {
  test.skip(!!executablePath, '安装包自带只读运行环境，缺失场景在源码环境验证')
  test.skip(existsSync(join(process.cwd(), '.media-env', 'python.exe')), '项目根目录有备用媒体环境，无法模拟全部缺失')
  const db = await withMedia('no-runtime', async page => {
    await picture(page, 'chat.png')
    await expect(await send(page, '明天下午三点开会')).toContainText('本地图片识别组件')
    await record(page, 'water.wav')
    await expect(await send(page)).toContainText('本地语音转写组件')
    await expect(await send(page, '一斤等于多少克')).toContainText('500克')
    await expect(await send(page, '半小时后提醒我出门')).toContainText(/已安排.*出门/s)
  })
  expect(db.events).toMatchObject([{ title: '出门', sourceModality: 'text' }])
})
