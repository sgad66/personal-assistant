import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '@main/app-context'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import { ok } from '@shared/result'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('桌面扫描自动排程', () => {
  it('群消息带截止时间时，即使先经过管家也不能吞掉日程', async () => {
    const now = new Date(2026, 11, 11, 10).getTime()
    const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-auto-'))
    dirs.push(dir)
    const ctx = createAppContext({ userDataDir: dir, clock: () => now })

    const monitor = new DesktopMonitorService({
      ctx: {
        ...ctx,
        aiAccess: () => ({
          ...ctx.aiAccess(),
          vision: {
            kind: 'ready',
            presetId: 'custom',
            endpoint: 'x',
            model: 'mock',
            provider: {
              extract: async () => ok({ text: '' }),
              understandImage: async () =>
                ok({
                  intentKind: 'schedule',
                  candidates: [{ title: '提交劳动教育材料', startExpression: '12月12日24:00' }],
                  replyText: '',
                  confidence: 0.9,
                  extractedText:
                    '群聊：\n北邮朱老师：#4 🔴 参与立项的同学无需再次提交\n材料截止时间为【12月12日24：#5 00】，请按时提交材料'
                })
            }
          }
        })
      },
      userDataDir: dir,
      captureScreen: async () => ({
        bytes: Buffer.from('fixture'),
        mimeType: 'image/jpeg',
        hash: 'mock-image-auto'
      })
    })

    const result = await monitor.scanNow()
    expect(result?.createdCount).toBe(1)

    const events = ctx.store.snapshot().events
    const created = events.find((e) => e.title.includes('劳动教育'))
    expect(created).toBeTruthy()
    expect(new Date(created!.deadlineAt ?? created!.startAt).getDate()).toBe(12)
  })
})
