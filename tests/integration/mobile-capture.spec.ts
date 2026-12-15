import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createAppContext } from '../../src/main/app-context'
import { parseMobileCapture } from '../../src/main/sync/mobile-capture'
import { localParse } from '@shared/parse/local-parser'
import type { ParseRequest } from '@shared/parse/types'
import { ok } from '@shared/result'

it('用当前助手解析手机通知和截图，沿用沙盒，隔离会话和附件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-phone-capture-'))
  const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
  try {
    const initial = ctx.aiAccess()
    const parse = vi.fn(async (input: ParseRequest) => ok(localParse(input.description, input.referenceTime)))
    const text = { kind: 'ready', presetId: 'custom', endpoint: 'https://test.invalid', model: 'stub', provider: { parse } } as const
    const before = ctx.store.revision
    const body = '明天上午十点到十一点开项目例会'
    ctx.aiRegistry.publish({ ...initial, text })
    const response = await parseMobileCapture(ctx, { kind: 'notification', text: body })
    expect(response.body).toMatchObject({ engine: '电脑 AI', drafts: [{ certain: true }] })
    expect(parse).toHaveBeenCalledOnce()
    expect(parse.mock.calls[0][0].conversationContext).toBeUndefined()
    await parseMobileCapture(ctx, { kind: 'ocr', text: body })
    expect(parse).toHaveBeenCalledOnce()
    const extract = vi.fn(async (file: string) => {
      expect(existsSync(file)).toBe(true)
      return ok({ text: body })
    })
    ctx.aiRegistry.publish({ ...initial, privateText: undefined, text,
      vision: { ...text, provider: { extract } } })
    const jpeg = Buffer.from([255,216,255,224,0,16,74,70,73,70,255,217]).toString('base64')
    const result = await parseMobileCapture(ctx, { kind: 'image', jpeg })
    expect(result.body).toMatchObject({ engine: '电脑 AI', drafts: [{ title: expect.stringContaining('例会') }] })
    expect(extract).toHaveBeenCalledOnce()
    expect(existsSync(extract.mock.calls[0][0])).toBe(false)
    expect(parse).toHaveBeenCalledTimes(2)
    await parseMobileCapture(ctx, { kind: 'notification', text: body + '，联系电话 13800000000' })
    expect(JSON.stringify(parse.mock.calls)).not.toContain('13800000000')
    expect(ctx.store.revision).toBe(before)
    expect(ctx.tempFiles.isEmpty()).toBe(true)
  } finally {
    ctx.scheduler.stop()
    ctx.goalScheduler.stop()
    ctx.careScheduler.stop()
    ctx.store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
