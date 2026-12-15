import { mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SYNC_PATHS } from '@shared/sync/protocol'
import { LIMITS } from '@shared/schemas'
import { createAppContext } from '../../src/main/app-context'
import { FileDeviceSecretVault } from '../../src/main/sync/device-registry'
import { MobileApi } from '../../src/main/sync/mobile-api'
import { PairingService } from '../../src/main/sync/pairing-service'
import { SyncRouter } from '../../src/main/sync/router'
import { SyncServer } from '../../src/main/sync/server'
import { SyncRepository } from '../../src/main/sync/sync-repository'

describe('MobileApi 与局域网鉴权集成测试', () => {
  it('完成配对、Bearer 鉴权拦截、创建日程、文本对话并提升 revision', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-mobile-api-'))
    let clockOffset = 0
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => Date.now() + clockOffset })
    const repo = new SyncRepository(ctx.store, ctx.clock)
    const vault = new FileDeviceSecretVault(join(dir, 'sync-secrets.json'), ctx.clock)
    const pairing = new PairingService({
      repo,
      vault,
      clock: ctx.clock,
      addresses: () => ['127.0.0.1']
    })
    const mobileApi = new MobileApi(ctx)
    const router = new SyncRouter({
      enabled: () => true,
      pairing,
      repo,
      vault,
      clock: ctx.clock,
      mobileApi
    })
    const server = new SyncServer({
      dispatcher: (req) => router.dispatch(req),
      clock: ctx.clock,
      ratePerMinute: 300,
      requestBytes: 16 * 1024 * 1024
    })

    const { port } = await server.start({ port: 0, host: '127.0.0.1' })
    const baseUrl = `http://127.0.0.1:${port}`

    try {
      // 1. 生成配对码
      const challenge = pairing.beginPairing()
      expect(challenge.ok).toBe(true)
      if (!challenge.ok) throw new Error(challenge.error.code)

      // 2. 手机调用 pair/complete
      const pairResp = await fetch(`${baseUrl}${SYNC_PATHS.pairComplete}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pairingCode: challenge.data.code,
          deviceId: 'android-dev-1',
          deviceName: 'Pixel 9',
          fingerprintConfirm: ''
        })
      })
      expect(pairResp.status).toBe(200)
      const pairData = (await pairResp.json()) as { deviceSecret: string; deviceId: string }
      expect(pairData.deviceId).toBe('android-dev-1')
      expect(typeof pairData.deviceSecret).toBe('string')

      const authHeaders = {
        'x-pa-device': 'android-dev-1',
        authorization: `Bearer ${pairData.deviceSecret}`,
        'content-type': 'application/json'
      }

      const dataPath = join(dir, 'data.json')
      const oldTime = new Date(2025, 0, 1)
      utimesSync(dataPath, oldTime, oldTime)
      const beforePoll = ctx.store.revision
      const presence = []
      for (const elapsed of [0, 6_000, 60_000]) {
        clockOffset = elapsed
        const response = await fetch(`${baseUrl}/api/v1/revision`, { headers: authHeaders })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ revision: beforePoll })
        expect(statSync(dataPath).mtimeMs).toBe(oldTime.getTime())
        presence.push(repo.devicesOf()[0]?.lastSeenAt)
      }
      expect(presence[1]).toBe(presence[0])
      expect(presence[2]).toBeGreaterThan(presence[0]!)
      clockOffset = 0

      const captureUrl = baseUrl + '/api/v1/agent/capture'
      const capture = (body: unknown, headers = authHeaders) => fetch(captureUrl, {
        method: 'POST', headers, body: JSON.stringify(body)
      })
      expect((await fetch(captureUrl, { method: 'POST', body: '{}' })).status).toBe(401)
      expect((await capture({ kind: 'image', jpeg: 'AQIDBAUGBwgJ' })).status).toBe(400)
      expect((await capture({ kind: 'notification', text: '明天下午三点开会', sender: 'A' })).status).toBe(400)
      const beforeCapture = ctx.store.revision
      const proposal = await capture({ kind: 'notification', text: '明天上午十点到十一点开项目周会' })
      expect(proposal.status).toBe(200)
      expect(await proposal.json()).toMatchObject({ drafts: [{ title: expect.stringContaining('周会'), certain: true }] })
      expect(await (await capture({ kind: 'ocr', text: '取消明天的会议' })).json()).toMatchObject({ drafts: [] })
      expect(ctx.store.revision).toBe(beforeCapture)
      expect(ctx.tempFiles.isEmpty()).toBe(true)

      const submitUrl = `${baseUrl}/api/v1/agent/submit`
      const image = { kind: 'image', fileName: 'valid.png', mimeType: 'image/png', base64: 'AQID' }
      const voice = { kind: 'voice', fileName: 'recording.webm', mimeType: 'audio/webm', base64: 'AQID', durationMs: 40_000 }
      const submitInvalid = async (body: object, status: number): Promise<void> => {
        const response = await fetch(submitUrl, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ clientMessageId: 'invalid-message', ...body })
        })
        expect(response.status).toBe(status)
        await response.json()
        expect(ctx.tempFiles.isEmpty()).toBe(true)
      }
      await submitInvalid({ attachments: [image, { ...image, mimeType: 'image/gif' }] }, 400)
      await submitInvalid({ attachments: [image, { ...voice, base64: 'A!QID' }] }, 400)
      await submitInvalid({ attachments: [voice, voice] }, 400)
      await submitInvalid({ text: '字'.repeat(LIMITS.textChars + 1), attachments: [image] }, 400)
      await submitInvalid({ attachments: [image, { ...voice, base64: Buffer.alloc(LIMITS.voiceBytes + 1).toString('base64') }] }, 413)

      const inboxUrl = baseUrl + '/api/v1/inbox/receive'
      const inboxBody = JSON.stringify({ source: '飞书', sender: '导师', body: '请确认开题报告', messageId: 'msg-1' })
      expect((await fetch(inboxUrl, { method: 'POST', body: inboxBody })).status).toBe(401)
      for (let retry = 0; retry < 2; retry++) {
        expect((await fetch(inboxUrl, { method: 'POST', headers: authHeaders, body: inboxBody })).status).toBe(200)
      }
      expect(ctx.store.snapshot().messages.filter(m => m.content.includes('[P0 紧急穿透]'))).toHaveLength(1)

      // 3. 不带 Bearer 访问 snapshot 返回 401
      const unauthResp = await fetch(`${baseUrl}/api/v1/snapshot`, {
        headers: { 'x-pa-device': 'android-dev-1' }
      })
      expect(unauthResp.status).toBe(401)

      // 4. 带错 Bearer 访问 snapshot 返回 401
      const wrongTokenResp = await fetch(`${baseUrl}/api/v1/snapshot`, {
        headers: { 'x-pa-device': 'android-dev-1', authorization: 'Bearer wrong-token' }
      })
      expect(wrongTokenResp.status).toBe(401)

      // 5. 带正确 Bearer 返回 200
      const snap1Resp = await fetch(`${baseUrl}/api/v1/snapshot`, { headers: authHeaders })
      expect(snap1Resp.status).toBe(200)
      const snap1 = (await snap1Resp.json()) as {
        revision: number
        events: unknown[]
        messages: unknown[]
        proactiveSettings?: { deadlineReminderIntervalHours: number; deadlineReminderTime: string }
      }
      expect(snap1.proactiveSettings?.deadlineReminderIntervalHours).toBe(24)
      expect(snap1.proactiveSettings?.deadlineReminderTime).toBe('09:30')
      const initialRev = snap1.revision

      // 6. 创建日程（含仅截止时间 DDL 字段）
      const startAt = Date.now() + 2 * 3600 * 1000
      const endAt = startAt + 3600 * 1000
      const createResp = await fetch(`${baseUrl}/api/v1/events/create`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: '手机端测试日程',
          startAt,
          endAt,
          location: '会议室 A',
          isDeadlineOnly: true,
          deadlineAt: endAt,
          deadlineReminderIntervalHours: 48
        })
      })
      expect(createResp.status).toBe(200)

      // 7. 更新全局截止提醒默认值并检查 snapshot 透传
      const proactiveResp = await fetch(`${baseUrl}/api/v1/proactive/update`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          deadlineReminderIntervalHours: 12,
          deadlineReminderTime: '10:15'
        })
      })
      expect(proactiveResp.status).toBe(200)

      // 8. snapshot 中能看到新日程及其截止提醒字段和更新后的全局设置
      const snap2Resp = await fetch(`${baseUrl}/api/v1/snapshot`, { headers: authHeaders })
      expect(snap2Resp.status).toBe(200)
      const snap2 = (await snap2Resp.json()) as {
        revision: number
        events: Array<{ title: string; isDeadlineOnly?: boolean; deadlineReminderIntervalHours?: number }>
        proactiveSettings?: { deadlineReminderIntervalHours: number; deadlineReminderTime: string }
      }
      const createdEvt = snap2.events.find((event) => event.title === '手机端测试日程')
      expect(createdEvt?.isDeadlineOnly).toBe(true)
      expect(createdEvt?.deadlineReminderIntervalHours).toBe(48)
      expect(snap2.proactiveSettings?.deadlineReminderIntervalHours).toBe(12)
      expect(snap2.proactiveSettings?.deadlineReminderTime).toBe('10:15')
      expect(snap2.revision).toBeGreaterThan(initialRev)

      // 8. 提交对话文本并检查 revision 继续增加
      const submitResp = await fetch(`${baseUrl}/api/v1/agent/submit`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          clientMessageId: 'mob-msg-12345678',
          text: '明天下午三点开项目周会'
        })
      })
      expect(submitResp.status).toBe(200)
      const turn = (await submitResp.json()) as {
        userMessage: { content: string }
        assistantMessage: { content: string }
        state: string
      }
      expect(turn.userMessage.content).toBe('明天下午三点开项目周会')
      expect(turn.assistantMessage.content.length).toBeGreaterThan(0)

      const revResp = await fetch(`${baseUrl}/api/v1/revision`, { headers: authHeaders })
      expect(revResp.status).toBe(200)
      const revData = (await revResp.json()) as { revision: number }
      expect(revData.revision).toBeGreaterThan(snap2.revision)
    } finally {
      await server.stop()
      ctx.scheduler.stop()
      ctx.goalScheduler.stop()
      ctx.careScheduler.stop()
      ctx.store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('支持监控站视图读取、添加与移除 GitHub 监控源及鉴权拦截', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-mobile-monitor-'))
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
    const repo = new SyncRepository(ctx.store, ctx.clock)
    const vault = new FileDeviceSecretVault(join(dir, 'sync-secrets.json'), ctx.clock)
    const pairing = new PairingService({
      repo,
      vault,
      clock: ctx.clock,
      addresses: () => ['127.0.0.1']
    })
    const mobileApi = new MobileApi(ctx)
    const router = new SyncRouter({
      enabled: () => true,
      pairing,
      repo,
      vault,
      clock: ctx.clock,
      mobileApi
    })
    const server = new SyncServer({
      dispatcher: (req) => router.dispatch(req),
      clock: ctx.clock,
      ratePerMinute: 300,
      requestBytes: 4 * 1024 * 1024
    })

    const { port } = await server.start({ port: 0, host: '127.0.0.1' })
    const baseUrl = `http://127.0.0.1:${port}`

    try {
      const challenge = pairing.beginPairing()
      if (!challenge.ok) throw new Error(challenge.error.code)
      const pairResp = await fetch(`${baseUrl}${SYNC_PATHS.pairComplete}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pairingCode: challenge.data.code,
          deviceId: 'android-mon-1',
          deviceName: 'Pixel Monitor',
          fingerprintConfirm: ''
        })
      })
      expect(pairResp.status).toBe(200)
      const pairData = (await pairResp.json()) as { deviceSecret: string }
      const authHeaders = {
        'x-pa-device': 'android-mon-1',
        authorization: `Bearer ${pairData.deviceSecret}`,
        'content-type': 'application/json'
      }

      // 未鉴权访问返回 401
      const unauth = await fetch(`${baseUrl}/api/v1/monitor/view`, {
        headers: { 'x-pa-device': 'android-mon-1' }
      })
      expect(unauth.status).toBe(401)

      // 获取初始监控站视图（含内置公众号）
      const viewResp1 = await fetch(`${baseUrl}/api/v1/monitor/view`, { headers: authHeaders })
      expect(viewResp1.status).toBe(200)
      const view1 = (await viewResp1.json()) as {
        wechatAccounts: Array<{ id: string; name: string }>
        feeds: unknown[]
      }
      expect(view1.wechatAccounts.some((acc) => acc.name === '北京邮电大学')).toBe(true)

      // 无效仓库全称返回 400
      const invalidAdd = await fetch(`${baseUrl}/api/v1/monitor/feed/add`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ kind: 'github', address: 'invalid_repo_name', event: 'commits' })
      })
      expect(invalidAdd.status).toBe(400)

      // 添加有效 GitHub 仓库监控
      const addResp = await fetch(`${baseUrl}/api/v1/monitor/feed/add`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ kind: 'github', address: 'microsoft/vscode', event: 'releases' })
      })
      expect(addResp.status).toBe(200)
      const addData = (await addResp.json()) as {
        ok: boolean
        view: { feeds: Array<{ id: string; name: string; repoEvent?: string }> }
      }
      expect(addData.ok).toBe(true)
      const addedFeed = addData.view.feeds.find((f) => f.name.includes('microsoft/vscode'))
      expect(addedFeed).toBeDefined()
      expect(addedFeed?.repoEvent).toBe('releases')

      // 移除刚添加的监控源
      const removeResp = await fetch(`${baseUrl}/api/v1/monitor/feed/remove`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ id: addedFeed!.id })
      })
      expect(removeResp.status).toBe(200)
      const removeData = (await removeResp.json()) as {
        ok: boolean
        view: { feeds: Array<{ id: string }> }
      }
      expect(removeData.ok).toBe(true)
      expect(removeData.view.feeds.some((f) => f.id === addedFeed!.id)).toBe(false)
    } finally {
      await server.stop()
      ctx.scheduler.stop()
      ctx.goalScheduler.stop()
      ctx.careScheduler.stop()
      ctx.store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
