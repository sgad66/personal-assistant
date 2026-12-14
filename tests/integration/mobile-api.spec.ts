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

      // 失联重试不重复创建，修改和删除前核对原内容，窗口外日程仍能找回。
      const eventId = 'evt_m_' + 'a'.repeat(32)
      const postChange = (change: object) => fetch(`${baseUrl}/api/v1/events/sync`, {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ eventId, ...change })
      })
      const far = startAt + 120 * 86400000
      const before = { title: '安卓离线新建', startAt: far, endAt: far + 3600000, location: 'A' }
      const after = { ...before, title: '安卓离线编辑', location: '' }
      expect((await postChange({ eventId: 'invalid', after: before })).status).toBe(400)
      expect((await postChange({})).status).toBe(400)
      for (let retry = 0; retry < 2; retry++) {
        expect(await (await postChange({ after: before })).json()).toMatchObject({ eventId })
      }
      const all = await fetch(`${baseUrl}/api/v1/snapshot/all-events`, { headers: authHeaders })
      const allData = await all.json() as { events: { eventId: string }[] }
      expect(allData.events.filter(event => event.eventId === eventId)).toHaveLength(1)
      expect(await (await postChange({ before, after })).json()).toMatchObject({ eventId })
      expect(await (await postChange({ before, after })).json()).toEqual({ eventId })
      for (const stale of [{ before }, { before, after: { ...after, title: '过期修改' } }]) {
        expect(await (await postChange(stale)).json()).toMatchObject({
          conflict: true, current: { title: after.title, location: '' }
        })
      }
      for (let retry = 0; retry < 2; retry++) {
        expect(await (await postChange({ before: after })).json()).toEqual({ eventId })
      }
      expect(await (await postChange({ after: before })).json()).toMatchObject({ conflict: true })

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

      const sync = async (body: unknown) => {
        const response = await fetch(baseUrl + '/api/v1/library/sync', {
          method: 'POST', headers: authHeaders, body: JSON.stringify(body)
        })
        expect(response.status).toBe(200)
        return await response.json() as { received: boolean; issue?: string }
      }
      const tool = async (data: unknown) => fetch(baseUrl + '/api/v1/tools', {
        method: 'POST', headers: authHeaders, body: JSON.stringify(data)
      })
      expect((await tool({ op: 'manage', option: 'remove', id: 'x' })).status).toBe(400)
      const view = await (await tool({ op: 'station' })).json() as Record<string, unknown>
      expect(view.accounts).toBeInstanceOf(Array)
      expect(view.emailUpdates).toBeUndefined()
      const file = '/* @monitor\n{"apiVersion":1,"id":"test.mobile","version":"1.0.0","name":"测试","url":"https://example.com/"}\n*/\nfunction parse(input){ return [] }'
      expect(await (await tool({ op: 'preview', text: file })).json()).toMatchObject({ manifest: { id: 'test.mobile', installed: false } })
      const memory = { id: 'mem_mobile', type: 'memory', text: '离线偏好' }
      const message = { id: 'mobile123', type: 'message', role: 'user', text: '明天上午开会', created: Date.now() }
      const goal = { id: 'goal_mobile', type: 'goal', text: '背单词', details: '每天检查', status: 'paused' }
      const count = ctx.store.snapshot().events.length
      for (const after of [memory, message, goal]) {
        expect(await sync({ after })).toEqual({ received: true })
        expect(await sync({ after })).toEqual({ received: true })
      }
      expect(ctx.store.snapshot().events).toHaveLength(count)
      expect(ctx.goals.list().filter(g => g.goalId === goal.id)).toHaveLength(1)
      expect(ctx.conversation.history().filter(m => m.messageId === message.id)).toHaveLength(1)
      expect((await sync({ before: memory })).issue).toBeTruthy()
      const updated = ctx.memories.list().find(m => m.memoryId === memory.id)!.updatedAt
      expect((await sync({ before: { ...memory, updated } })).issue).toBeUndefined()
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
