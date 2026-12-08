import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SYNC_PATHS } from '@shared/sync/protocol'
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
    const ctx = createAppContext({ userDataDir: dir })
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
      const snap1 = (await snap1Resp.json()) as { revision: number; events: unknown[]; messages: unknown[] }
      const initialRev = snap1.revision

      // 6. 创建日程
      const startAt = Date.now() + 2 * 3600 * 1000
      const endAt = startAt + 3600 * 1000
      const createResp = await fetch(`${baseUrl}/api/v1/events/create`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: '手机端测试日程',
          startAt,
          endAt,
          location: '会议室 A'
        })
      })
      expect(createResp.status).toBe(200)

      // 7. snapshot 中能看到新日程
      const snap2Resp = await fetch(`${baseUrl}/api/v1/snapshot`, { headers: authHeaders })
      expect(snap2Resp.status).toBe(200)
      const snap2 = (await snap2Resp.json()) as {
        revision: number
        events: Array<{ title: string }>
      }
      expect(snap2.events.some((event) => event.title === '手机端测试日程')).toBe(true)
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
})
