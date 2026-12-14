import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import { MemoryVault } from '@main/ai/credential-vault'
import { resolveAccess } from '@main/ai/provider-resolver'
import { silentLogger } from '@main/observability/logger'
import { localMedia } from '@main/providers/local-media'
import { fail, ok } from '@shared/result'
import { at, createHarness } from '../helpers/harness'

const now = at(2026, 12, 14, 10)
function offline() {
  const unexpected = vi.fn((): never => { throw new Error('unexpected external request') })
  vi.stubGlobal('fetch', unexpected)
  const config = emptyShellConfig(now)
  expect(config.keys).toEqual([])
  const access = resolveAccess(config, 1, {
    catalog: getPresetCatalog(), vault: new MemoryVault(), logger: silentLogger, providerFactory: unexpected
  })
  for (const channel of [access.text, access.vision, access.asr]) {
    expect(channel).toMatchObject({ kind: 'ready', endpoint: 'local', actualPresetId: 'local' })
  }
  expect(unexpected).not.toHaveBeenCalled()
  return createHarness(now, { access })
}
afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('默认空配置，只有内置解析', () => {
  it.each(['第二张图的答辩在哪里？', '不要添加，帮我总结第二张图'])('语音提问与截图分开处理 %s', async text => {
    const h = offline()
    vi.spyOn(localMedia, 'transcribe').mockResolvedValue(ok({ text }))
    vi.spyOn(localMedia, 'extract')
      .mockResolvedValueOnce(ok({ text: '主题：小组会\n时间：明天10:00\n地点：主楼101' }))
      .mockResolvedValueOnce(ok({ text: '主题：答辩\n时间：后天15:00\n地点：教三302' }))
    const image = () => ({
      kind: 'image' as const, mimeType: 'image/png' as const, byteSize: 1,
      tempFilePath: h.tempFiles.stageBytes('notice.png', Buffer.from('x'), 'image')
    })
    const result = await h.submitParts([image(), {
      kind: 'voice', tempFilePath: h.tempFiles.stageBytes('q.wav', Buffer.from('y'), 'voice'), durationMs: 2000
    }, image()], 'composite')
    if (!result.ok) throw new Error(result.error.code)
    expect(result.data.state).toBe('idle')
    expect(result.data.userMessage.content).toBe(text)
    expect(h.store.snapshot().messages.find(m => m.messageId === result.data.userMessage.messageId)?.content).toBe(text)
    expect(result.data.assistantMessage.content).toContain('教三302')
    expect(result.data.assistantMessage.content).not.toContain('主楼101')
    expect(h.store.snapshot().events).toHaveLength(0)
  })

  it('录音完成后立即返回转写原话，不留秒数占位文本', async () => {
    const h = offline()
    const text = '半个小时以后提醒我喝水。'
    vi.spyOn(localMedia, 'transcribe').mockResolvedValue(ok({ text }))
    const result = await h.submitParts([{
      kind: 'voice', tempFilePath: h.tempFiles.stageBytes('water.wav', Buffer.from('a'), 'voice'), durationMs: 3200
    }], 'voice')
    expect(result).toMatchObject({ ok: true, data: { userMessage: { content: text, status: 'parsed' } } })
    expect(h.store.snapshot().events).toMatchObject([{ title: '喝水', startAt: now + 30 * 60_000 }])
    expect(h.store.snapshot().reminders).toMatchObject([{ plannedAt: now + 20 * 60_000 }])
    expect(result).toMatchObject({ data: { assistantMessage: { content: expect.stringMatching(/10:30.*提前 10 分钟.*10:20/s) } } })
  })

  it('短时提醒说明已进入提醒时段，跨午夜展示实际提醒日期', async () => {
    const h = offline()
    const short = await h.submit('五分钟后提醒我关火')
    expect(short).toMatchObject({ data: { assistantMessage: { content: expect.stringContaining('已进入提醒时段') } } })
    const midnight = await h.submit('明天凌晨零点零五分提醒我接人')
    expect(midnight).toMatchObject({ data: { assistantMessage: { content: expect.stringMatching(/12月15日.*00:05.*12月14日.*23:55/s) } } })
    expect(h.store.snapshot().reminders).toMatchObject([{ plannedAt: now - 5 * 60_000 }, { plannedAt: at(2026, 12, 14, 23, 55) }])
  })

  it('只把受支持的星期范围存成待确认的工作日草稿', async () => {
    const h = offline()
    await h.submit('每周六到周日早上9点跑步')
    await h.submit('每隔两天提醒我浇花')
    expect(h.store.snapshot().goals).toHaveLength(0)
    const workdays = await h.submit('每周一到周五早上八点提醒我打卡')
    expect(workdays).toMatchObject({ data: { assistantMessage: { content: expect.stringMatching(/待确认.*工作日 08:00/s) } } })
    expect(h.store.snapshot().goals).toMatchObject([{ title: '打卡', status: 'draft', cadence: 'weekdays', hour: 8 }])
    expect(h.store.snapshot().events).toHaveLength(0)
  })

  it('缺少本机语音组件时明确说明原因，不推荐更换云端模型或按附带文字写入', async () => {
    const h = offline()
    vi.spyOn(localMedia, 'transcribe').mockResolvedValue(fail('E_ASR_FAIL', 'error.asrFail', false, {
      failureCategory: 'modelUnavailable', failureMeta: { stage: 'local_check', receivedFirstByte: false, elapsedMs: 5 }
    }))
    const result = await h.submitParts([{ kind: 'text', text: '明天10点开会' }, {
      kind: 'voice', tempFilePath: h.tempFiles.stageBytes('q.wav', Buffer.from('y'), 'voice'), durationMs: 2000
    }], 'composite')
    expect(result).toMatchObject({ ok: true, data: { state: 'failed', failure: {
      sourceLabel: expect.stringContaining('SenseVoiceSmall'), text: expect.stringContaining('本地语音转写组件'),
      actions: ['use_text']
    } } })
    expect(h.store.snapshot().events).toHaveLength(0)
    h.tempFiles.clearAll()
  })

  it('口语输入保留原文，日程和提醒用同一时刻', async () => {
    const h = offline()
    const input = '十二月二十号早上7点1刻提醒我出门'
    const turn = await h.submit(input)
    expect(turn).toMatchObject({ ok: true, data: { state: 'idle', userMessage: { content: input } } })
    expect(h.store.snapshot().events).toMatchObject([{
      title: '出门', startAt: at(2026, 12, 20, 7, 15), endAt: at(2026, 12, 20, 8, 15)
    }])
    expect(h.store.snapshot().reminders).toMatchObject([{ plannedAt: at(2026, 12, 20, 7, 5) }])
  })

  it('相对时间和持续时长互不覆盖，补充信息复用原日期', async () => {
    const h = offline()
    await h.submit('再过一个半小时提醒我运动，持续三刻钟')
    expect(await h.submit('明天去游泳')).toMatchObject({ data: { state: 'clarifying' } })
    await h.conversation.resolve({ kind: 'supplement', text: '下午三点半，一个小时' })
    expect(h.store.snapshot().events).toMatchObject([
      { title: '运动', startAt: at(2026, 12, 14, 11, 30), endAt: at(2026, 12, 14, 12, 15) },
      { title: '去游泳', startAt: at(2026, 12, 15, 15, 30), endAt: at(2026, 12, 15, 16, 30) }
    ])
  })

  it('询问空闲、下一项或指定事项不会创建、改动或删除日程', async () => {
    const h = offline()
    const add = (title: string, startAt: number, endAt: number, deadlineAt?: number) => {
      const res = h.schedule.createEvent({ title, startAt, endAt, sourceModality: 'text',
        ...(deadlineAt ? { isDeadlineOnly: true, deadlineAt } : {}) }, { allowConflict: true })
      expect(res.ok, title).toBe(true)
    }
    h.setNow(at(2026, 12, 14, 6))
    add('早餐', at(2026, 12, 14, 7), at(2026, 12, 14, 8))
    add('午饭', at(2026, 12, 14, 12), at(2026, 12, 14, 13))
    add('午休', at(2026, 12, 14, 12, 30), at(2026, 12, 14, 14))
    add('提交申请', at(2026, 12, 14, 14), at(2026, 12, 14, 15), at(2026, 12, 14, 17))
    add('晚餐', at(2026, 12, 14, 18), at(2026, 12, 14, 19))
    add('夜间值班', at(2026, 12, 14, 23), at(2026, 12, 15, 2))
    add('答辩', at(2026, 12, 25, 10), at(2026, 12, 25, 11))
    h.setNow(now)
    const db = h.store.snapshot()
    async function ask(text: string) {
      const turn = await h.submit(text)
      if (!turn.ok) throw new Error(turn.error.code)
      expect(turn.data.state, text).toBe('idle')
      return turn.data.assistantMessage.content
    }
    expect(await ask('下一件事还有多久')).toMatch(/午饭.*2小时/)
    expect(await ask('今天还有什么日程')).not.toContain('早餐')
    expect(await ask('现在有空吗')).toMatch(/没有找到冲突/)
    expect(await ask('今天下午有空吗')).toMatch(/午休.*14:00–18:00/s)
    expect(await ask('十二月二十五日有答辩吗')).toContain('答辩（12月25日')
    const slots = await ask('今天几点有空？')
    expect(slots).toMatch(/10:00.*12:00.*14:00.*18:00.*19:00.*23:00/)
    expect(slots).not.toMatch(/07:00|13:00|15:00|17:00/)
    expect(await ask('明天几点有空')).toMatch(/02:00.*24:00/)
    expect(await ask('下周五答辩几点开始')).toMatch(/答辩.*10:00/)
    expect(await ask('今天有没有要交的？')).toMatch(/提交申请.*17:00/)
    expect(await ask('明天上午九点的组会取消了。')).not.toContain('已安排')
    h.setNow(at(2026, 12, 14, 12, 40))
    expect(await ask('我现在有空吗')).toMatch(/午饭.*午休/s)
    expect(h.store.snapshot().events).toEqual(db.events)
    expect(h.store.snapshot().reminders).toEqual(db.reminders)
  })

  it('只有时间时先问事项，补充后保留原时段', async () => {
    const h = offline()
    expect(await h.submit('明天15:30到16:00')).toMatchObject({
      ok: true, data: { state: 'clarifying', parsePreview: { missingFields: ['title'] } }
    })
    expect(h.store.snapshot().events).toHaveLength(0)
    await h.conversation.resolve({ kind: 'supplement', text: '去买菜' })
    expect(h.store.snapshot().events).toMatchObject([{
      title: '去买菜', startAt: at(2026, 12, 15, 15, 30), endAt: at(2026, 12, 15, 16)
    }])
  })

  it.each([
    '明天上午九点', '后天晚上8点提醒我', '明天15:30到16:00', '下个月32号上午九点开会',
    '三月三十二日上午十点开会', '上午9点75分出发', '今天晚上十点不用提醒我吃饭',
    '如果明天下午开会怎么办', '明天下午会下雨吗', '我想知道明天三点会不会下雨',
    '明天晚上七点有什么电影', '明天上午十点的组会取消了', '今天没有安排',
    '明天不用去学校了', '今天下午几点有空', '明天是哪一天', '周末晚上八点吃饭',
    '明天的安排改到几点比较好？', '明天早上七点可以做什么早餐？',
    '明天的早会已经结束', '下周三有几节课', '我后天下午有事没',
    '明天八点的火车还没订', '我不打算明天早上八点去上课了', '明早9点的预约尚未确认'
  ])('未明确要求、缺事项或时间无效时不写入 %s', async text => {
    const h = offline()
    await h.submit(text)
    const db = h.store.snapshot()
    expect(db.events).toHaveLength(0)
    expect(db.reminders).toHaveLength(0)
    expect(db.goals).toHaveLength(0)
  })
})
