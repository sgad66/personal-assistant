import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createAppContext } from '@main/app-context'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import { MemoryVault } from '@main/ai/credential-vault'
import { resolveAccess } from '@main/ai/provider-resolver'
import { protectedCloudText } from '@main/ai/privacy-sandbox'
import { silentLogger } from '@main/observability/logger'
import { localMedia } from '@main/providers/local-media'
import { localParse } from '@main/providers/local-parser'
import type { ParseRequest } from '@main/providers/types'
import { sourceEvidence } from '@main/services/source-evidence'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import { redactSensitiveText, modelExcerpt } from '@shared/privacy'
import { fail, ok } from '@shared/result'
import { at, createHarness } from '../helpers/harness'

const now = at(2026, 11, 10, 10)
const region = { top: 0.2, left: 0.1, bottom: 0.3, right: 0.8 }

function cloudHarness() {
  const cloud = vi.fn(async (input: ParseRequest) => ok(localParse(input.description, input.referenceTime)))
  const vault = new MemoryVault()
  const sealed = vault.seal('custom', 'fixture')
  const config = emptyShellConfig(now)
  const binding = { ...config.channels.text, mode: 'ai' as const }
  const factory = vi.fn(() => ({ parse: cloud }))
  const access = resolveAccess({
    ...config,
    channels: { text: binding, vision: { ...binding, channel: 'vision' }, asr: { ...binding, channel: 'asr' } },
    keys: [{ ...sealed, keyMask: sealed.masked }]
  }, 1, { vault, catalog: getPresetCatalog(), logger: silentLogger, providerFactory: factory })
  const harness = createHarness(now, { access })
  const image = () => harness.submitParts([{
    kind: 'image', tempFilePath: harness.tempFiles.stageBytes('shot.png', Buffer.from('fixture'), 'image'),
    byteSize: 7, mimeType: 'image/png'
  }], 'image')
  return { harness, cloud, factory, image }
}

const dirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('隐私沙盒和来源凭证', () => {
  it('同名日程按来源截图和行次高亮，日期表头不会串到其他图片', async () => {
    const { harness, cloud } = cloudHarness()
    const first = { ...region, top: 0.15, bottom: 0.2 }
    const second = { ...region, top: 0.5, bottom: 0.55 }
    vi.spyOn(localMedia, 'extract')
      .mockResolvedValueOnce(ok({
        text: '11月16日 星期一\n时间 课程 地点\n08:30-09:30 高等数学 教三201\n10:00-11:30 高等数学 主楼302',
        regions: [{ text: '高等数学', ...second }, { text: '高等数学', ...first }]
      }))
      .mockResolvedValueOnce(ok({
        text: '11月17日\n14:00-15:30 高等数学 A501', regions: [{ text: '高等数学', ...region }]
      }))
    const images = ['first.png', 'second.png'].map(name => ({
      kind: 'image' as const, tempFilePath: harness.tempFiles.stageBytes(name, Buffer.from(name), 'image'),
      mimeType: 'image/png' as const, byteSize: name.length
    }))
    const result = await harness.submitParts(images, 'image')
    expect(result).toMatchObject({ ok: true, data: { state: 'candidate_select' } })
    const saved = await harness.conversation.resolve({ kind: 'confirm_candidates', selectedIndexes: [0, 1, 2] })
    expect(saved.ok).toBe(true)
    expect(harness.store.snapshot().events).toMatchObject([
      { title: '高等数学', location: '教三201', startAt: at(2026, 11, 16, 8, 30), evidence: { region: first } },
      { title: '高等数学', location: '主楼302', startAt: at(2026, 11, 16, 10), evidence: { region: second } },
      { title: '高等数学', location: 'A501', startAt: at(2026, 11, 17, 14), evidence: { region } }
    ])
    expect(cloud).not.toHaveBeenCalled()
  })

  it.each(['什么时候，地点在哪儿？', '不要把图片里的会议添加到日程，告诉我地点'])('图片提问不提交安排 · %s', async question => {
    const { harness, cloud } = cloudHarness()
    vi.spyOn(localMedia, 'extract').mockResolvedValue(ok({
      text: '主题：小组讨论\n时间：明天10:00-11:00\n地点：主楼301'
    }))
    const result = await harness.submitParts([
      { kind: 'text', text: question },
      { kind: 'image', tempFilePath: harness.tempFiles.stageBytes('notice.png', Buffer.from('fixture'), 'image'),
        byteSize: 7, mimeType: 'image/png' }
    ], 'composite')
    expect(result).toMatchObject({ ok: true, data: { state: 'idle' } })
    expect(result.ok && result.data.assistantMessage.content).toContain('主楼301')
    expect(harness.store.snapshot().events).toHaveLength(0)
    expect(cloud).not.toHaveBeenCalled()
  })

  it('原始截图只经本机 OCR 和本机解析，区域随日程保留，后续云请求不含原始媒体文本', async () => {
    const { harness, cloud, factory, image } = cloudHarness()
    const ocr = vi.spyOn(localMedia, 'extract').mockResolvedValue(ok({
      text: '明天下午三点开会',
      regions: [{ text: '明天下午三点开会', ...region }]
    }))
    expect(await image()).toMatchObject({ ok: true, data: { state: 'idle' } })
    expect(ocr).toHaveBeenCalledOnce()
    expect(factory).toHaveBeenCalledOnce()
    expect(cloud).not.toHaveBeenCalled()
    const event = harness.store.snapshot().events[0]!
    expect(harness.schedule.getDetail(event.eventId)).toMatchObject({
      ok: true, data: { evidence: { label: '截图识别', highlight: '开会', region } }
    })
    await harness.submit('你好')
    expect(cloud).toHaveBeenCalledOnce()
    expect(JSON.stringify(cloud.mock.calls)).not.toContain('明天下午三点开会')
  })

  it('OCR 失败时禁止自动切换为云识图', async () => {
    const { image, cloud, factory } = cloudHarness()
    vi.spyOn(localMedia, 'extract').mockResolvedValue(fail('E_OCR_NO_TEXT', 'error.ocrNoText'))
    expect(await image()).toMatchObject({ ok: true, data: { state: 'failed' } })
    expect(factory).toHaveBeenCalledOnce()
    expect(cloud).not.toHaveBeenCalled()
  })

  it('桌面监听不把屏幕文本发送给云模型，灵感碎片和旧记录不透传原始截图文本', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pa-private-'))
    dirs.push(dir)
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })
    const parse = vi.fn(async (input: ParseRequest) => ok(localParse(input.description, now)))
    const pack = vi.fn(async () => ok({ solved: ['完成'], stuckAt: [], firstStep: '继续' }))
    const current = ctx.aiAccess()
    ctx.aiRegistry.publish({
      ...current,
      text: { kind: 'ready', presetId: 'custom', endpoint: 'https://test.invalid', model: 'stub',
        provider: protectedCloudText({ parse, buildKickoffPack: pack }) }
    })
    vi.spyOn(localMedia, 'extract').mockResolvedValueOnce(ok({
      text: '明天下午三点开会', regions: [{ text: '明天下午三点开会', ...region }]
    })).mockResolvedValue(ok({ text: '屏幕上的隐藏片段' }))
    const monitor = new DesktopMonitorService({
      ctx, userDataDir: dir, captureScreen: async () => ({
        bytes: Buffer.from('fixture'), mimeType: 'image/jpeg', hash: 'fixture'
      })
    })
    expect(await monitor.scanNow()).toMatchObject({ status: 'scheduled' })
    expect(ctx.store.snapshot().events[0]?.evidence).toMatchObject({ label: '桌面截图', region })
    expect(parse).not.toHaveBeenCalled()
    await ctx.mind.dropFragment({
      tempFilePath: ctx.tempFiles.stageBytes('test.png', Buffer.from('file'), 'image'), mimeType: 'image/png'
    })
    expect(ctx.mind.view().fragments[0]?.content).toContain('屏幕上的隐藏片段')
    ctx.store.write(draft => {
      draft.messages.push({
        messageId: 'old', role: 'assistant', content: '旧识别原文', modality: 'text',
        sourceLabel: '图片识别：本机', createdAt: now, status: 'parsed'
      })
    })
    await ctx.mind.generateKickoffNow()
    expect(pack).toHaveBeenCalledOnce()
    expect(JSON.stringify(pack.mock.calls)).not.toMatch(/屏幕上的隐藏片段|旧识别原文|明天下午三点开会/)
    const reopened = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models'), clock: () => now })
    expect(reopened.store.loadFailed).toBe(false)
    expect(reopened.store.snapshot().events[0]?.evidence).toMatchObject({ region })
    expect(reopened.aiAccess().privateText?.kind).toBe('ready')
  })

  it('引用截图时不把原文转交云端，补充时间后仍能回看凭证', async () => {
    const { harness, cloud, image } = cloudHarness()
    vi.spyOn(localMedia, 'extract').mockResolvedValue(ok({ text: '下周一有个会' }))
    const first = await image()
    if (!first.ok) throw new Error('未返回识别结果')
    expect(first.data.state).toBe('clarifying')
    const next = await harness.conversation.resolve({ kind: 'supplement', text: '下午三点，大概一小时' })
    expect(next).toMatchObject({ data: { state: 'idle' } })
    expect(harness.store.snapshot().events[0]?.evidence).toMatchObject({
      excerpt: '下周一有个会', messageId: first.data.userMessage.messageId
    })
    await harness.conversation.submit({
      ...harness.envelope('再复述一遍'),
      quotes: [{ messageId: first.data.userMessage.messageId, role: 'user', excerpt: '下周一有个会' }]
    })
    expect(cloud).not.toHaveBeenCalled()
  })

  it('敏感文字本机解析，历史、引用和后台摘要在云端前遮盖，保留本机原件及时间', async () => {
    const { harness, cloud } = cloudHarness()
    const original = '取件码 7-08-9812，订单号 AB-23456，138 1234 5678，sample@demo.test'
    await harness.submit(original)
    expect(cloud).not.toHaveBeenCalled()
    expect(harness.conversation.history()[0]?.content).toBe(original)
    await harness.conversation.submit({
      ...harness.envelope('请帮我归纳'), quotes: [{ messageId: 'quote', role: 'user', excerpt: original }]
    })
    expect(cloud).toHaveBeenCalledOnce()
    const payload = JSON.stringify(cloud.mock.calls)
    expect(payload).not.toMatch(/9812|23456|5678|sample/)
    expect(cloud.mock.calls[0]?.[0].referenceTime).toBe(now)
    const summary = vi.fn(async () => ok('已摘要'))
    const protectedProvider = protectedCloudText({ parse: cloud, summarizeConversation: summary })
    await protectedProvider.summarizeConversation!({ messages: [{ role: 'user', content: original }] })
    expect(JSON.stringify(summary.mock.calls)).not.toMatch(/9812|23456|5678|sample/)
    expect(modelExcerpt({ modality: 'text', content: '13812345678' }, 8)).not.toContain('138123')
    expect(redactSensitiveText('明天 15:40 开会，验证码是5021')).toBe('明天 15:40 开会，验证码〔已隐藏〕')
  })

  it('只高亮原文中存在的片段，删除消息时一并移除留存凭证', async () => {
    expect(sourceEvidence('今天上课', '消息', { title: '模型猜测的地点' }).highlight).toBeUndefined()
    const h = createHarness(now)
    const turn = await h.submit('明天下午三点开会')
    if (!turn.ok) throw new Error('缺少日程')
    expect(turn.data.parsePreview?.evidence).toMatchObject({ highlight: '开会', excerpt: '明天下午三点开会' })
    h.conversation.removeMessage(turn.data.userMessage.messageId)
    expect(h.store.snapshot().events[0]?.evidence).toBeUndefined()
  })
})

describe('对话变更确认', () => {
  it('允许保留安排、确认取消和拒绝重复确认，未批准前保留提醒', async () => {
    const h = createHarness(now)
    await h.submit('明天下午三点开会')
    for (const choice of ['discard', 'apply'] as const) {
      const card = await h.submit('取消明天的会议')
      const change = card.ok && card.data.parsePreview?.change
      if (!change) throw new Error('无变更卡')
      expect(change.action).toBe('cancel')
      expect(h.store.snapshot().events[0]?.status).toBe('active')
      expect(h.store.snapshot().reminders[0]?.handled).toBe(false)
      const command = { kind: 'review_change' as const, choice, token: change.token }
      expect(await h.conversation.resolve(command)).toMatchObject({ ok: true, data: { state: 'idle' } })
      if (choice === 'apply') {
        expect(h.store.snapshot().events[0]?.status).toBe('cancelled')
        expect(h.store.snapshot().reminders.filter(r => !r.handled)).toHaveLength(0)
        expect(await h.conversation.resolve(command)).toMatchObject({ ok: true, data: { state: 'failed' } })
      }
    }
  })

  it('换时间后需要重审，其他入口已修改的日程不能被旧卡覆盖', async () => {
    const h = createHarness(now)
    await h.submit('明天下午三点开会')
    const first = await h.submit('改到明天下午四点')
    const token = first.ok && first.data.parsePreview?.change?.token
    if (!token) throw new Error('无变更卡')
    await h.conversation.resolve({ kind: 'review_change', token, choice: 'reschedule' })
    const second = await h.submit('明天下午五点')
    const renewed = second.ok && second.data.parsePreview?.change?.token
    if (!renewed) throw new Error('调整后无变更卡')
    expect(renewed).not.toBe(token)
    const event = h.store.snapshot().events[0]!
    expect(event.startAt).toBe(at(2026, 11, 11, 15))
    h.schedule.updateEvent(event.eventId, { title: '已另行改动' })
    const result = await h.conversation.resolve({ kind: 'review_change', token: renewed, choice: 'apply' })
    expect(result.ok && result.data.assistantMessage.content).toContain('失效')
    expect(h.store.snapshot().events[0]).toMatchObject({ title: '已另行改动', startAt: event.startAt })
  })

  it('普通确认指令不能越过改期审核，付款类意图只提议创建提醒', async () => {
    const h = createHarness(now)
    await h.submit('明天下午三点开会')
    await h.submit('改到明天下午四点')
    expect(await h.conversation.resolve({ kind: 'confirm_understanding' })).toMatchObject({ data: { state: 'failed' } })
    expect(h.store.snapshot().events[0]?.startAt).toBe(at(2026, 11, 11, 15))
    const reminder = await h.submit('明天下午六点付款')
    expect(reminder).toMatchObject({ data: { state: 'confirming', parsePreview: { reminderOnly: true } } })
    await h.conversation.resolve({ kind: 'discard_understanding' })
    expect(h.store.snapshot().events).toHaveLength(1)
  })
})
