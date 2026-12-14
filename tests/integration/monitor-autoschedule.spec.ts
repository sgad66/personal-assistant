import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppContext } from '@main/app-context'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import type { IImageToTextProvider } from '@main/providers/types'
import { ok } from '@shared/result'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function desktop(provider: IImageToTextProvider) {
  const now = new Date(2026, 11, 11, 10).getTime()
  const dir = mkdtempSync(join(tmpdir(), 'pa-monitor-auto-'))
  dirs.push(dir)
  const ctx = createAppContext({ userDataDir: dir, clock: () => now })
  ctx.aiRegistry.publish({
    ...ctx.aiRegistry.current(),
    vision: { kind: 'ready', presetId: 'custom', endpoint: 'x', model: 'mock', provider }
  })
  const onNotice = vi.fn()
  const monitor = new DesktopMonitorService({
    ctx, userDataDir: dir, onNotice,
    captureScreen: async () => ({ bytes: Buffer.from('fixture'), mimeType: 'image/jpeg', hash: 'mock-image-auto' })
  })
  return { monitor, ctx, onNotice }
}

const downloads = [
  '此电脑 > 下载',
  '名称 修改日期 类型 大小',
  '今天',
  'MailSetup_7.2.25.600.exe 2026/12/11 14:54 应用程序 142 MB',
  '0a978ba1-1234-4504-859d-123456789abc.tmp 2026/12/11 15:45 TMP 文件 129 KB',
  '附件4：大赛团队参赛证明表 (1).docx 2026/12/11 15:33 Microsoft Word 文档 21.0 KB'
].join('\n')

describe('桌面扫描自动排程', () => {
  it('资源管理器的修改时间既不进收集箱也不排日程', async () => {
    const { monitor, ctx, onNotice } = desktop({ extract: async () => ok({ text: downloads }) })
    monitor.setBackground(true)
    expect(await monitor.scanIfDue()).toMatchObject({
      status: 'no_schedule', createdCount: 0, summary: expect.stringContaining('已忽略文件列表')
    })
    expect(ctx.store.snapshot().events).toHaveLength(0)
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(ctx.store.snapshot().messages).toHaveLength(0)
    expect(onNotice).not.toHaveBeenCalled()
    expect(monitor.view().state.scheduledFingerprints).toEqual([])
  })

  it('视觉模型把文件名改写为事项也不能使用文件列表的时间', async () => {
    const { monitor, ctx, onNotice } = desktop({
      extract: async () => ok({ text: downloads }),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.99, replyText: '', extractedText: downloads,
        candidates: [{ title: '提交参赛证明表', startExpression: '今天15:33' }]
      })
    })
    expect(await monitor.scanNow({ force: true })).toMatchObject({ status: 'no_schedule', createdCount: 0 })
    expect(ctx.store.snapshot().events).toEqual([])
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('没有原文时，模型返回的文件标题也不产生发现提示', async () => {
    const { monitor, ctx, onNotice } = desktop({
      extract: async () => ok({ text: '' }),
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 1, replyText: '',
        candidates: [
          { title: '附件4：大赛参赛证明表.docx 15:33 Microsoft', startExpression: '今天15:33' },
          { title: '缓存.tmp 15:45 TMP', startExpression: '今天15:45' }
        ]
      })
    })
    monitor.updateSettings({ autoSchedule: false })
    expect(await monitor.scanNow()).toMatchObject({ status: 'no_schedule', createdCount: 0 })
    expect(ctx.store.snapshot().concierge?.items ?? []).toEqual([])
    expect(onNotice).not.toHaveBeenCalled()
    expect(monitor.view().state.recentLogs).toEqual([])
  })

  it.each(['OCR', '视觉模型'])('%s 同屏出现通知时只安排正文要求，保留要提交的文件名', async mode => {
    const text = downloads + '\n群聊：\n老师：明天15:00前提交实验报告.docx'
    const extract = vi.fn<IImageToTextProvider['extract']>(async () => ok({ text }))
    const { monitor, ctx } = desktop(mode === 'OCR' ? { extract } : {
      extract,
      understandImage: async () => ok({
        intentKind: 'schedule', confidence: 0.99, replyText: '', extractedText: text,
        candidates: [{ title: '提交参赛证明表', startExpression: '今天15:33' }]
      })
    })
    expect(await monitor.scanNow()).toMatchObject({ status: 'scheduled', createdCount: 1 })
    expect(extract).toHaveBeenCalledTimes(mode === 'OCR' ? 1 : 0)
    const { events, concierge } = ctx.store.snapshot()
    expect(events[0]?.title).toContain('实验报告.docx')
    expect(events[0]?.deadlineAt).toBe(new Date(2026, 11, 12, 15).getTime())
    expect(JSON.stringify([events, concierge?.items])).not.toMatch(/MailSetup|TMP 文件|参赛证明表/)
  })

  it('群消息带截止时间时，即使先经过管家也不能吞掉日程', async () => {
    const { monitor, ctx } = desktop({
      extract: async () => ok({ text: '' }),
      understandImage: async () => ok({
        intentKind: 'schedule',
        candidates: [{ title: '提交劳动教育材料', startExpression: '12月12日24:00' }],
        replyText: '',
        confidence: 0.9,
        extractedText:
          '群聊：\n北邮朱老师：#4 🔴 参与立项的同学无需再次提交\n材料截止时间为【12月12日24：#5 00】，请按时提交材料'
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
