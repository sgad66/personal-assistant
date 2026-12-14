import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppContext } from '@main/app-context'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import { DesktopMonitorService } from '@main/monitor/monitor-service'
import { resetLocalRecords } from '@main/services/reset-local-records'
import type { ConciergeNotice } from '@main/concierge/service'
import { ok } from '@shared/result'
import { suggestTaskMerges } from '@shared/task-merge'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function setup() {
  let now = new Date(2026, 11, 11, 10).getTime()
  const dir = mkdtempSync(join(tmpdir(), 'pa-concierge-test-'))
  dirs.push(dir)
  const load = () => createAppContext({ userDataDir: dir, clock: () => now })
  const ctx = load()
  const notices: ConciergeNotice[] = []
  ctx.events.on('concierge-notice', (n: ConciergeNotice) => notices.push(n))
  let count = 0
  async function say(text: string) {
    const res = await ctx.conversation.submit({
      clientMessageId: 'test_' + ++count,
      modality: 'text',
      parts: [{ kind: 'text', text }]
    })
    if (!res.ok) throw new Error(res.error.code)
    return res.data.assistantMessage.content
  }
  function event(title: string, offset: number, duration = 60) {
    const res = ctx.scheduleService.createEvent(
      {
        title,
        startAt: now + offset * MINUTE_MS,
        endAt: now + (offset + duration) * MINUTE_MS,
        sourceModality: 'text'
      },
      { allowPast: true, allowConflict: true }
    )
    if (!res.ok) throw Error(res.error.code)
    return res.data.event
  }
  return {
    ctx,
    say,
    dir,
    load,
    event,
    notices,
    advance: (ms: number) => {
      now += ms
    },
    now: () => now
  }
}

describe('日程与信息管家', () => {
  it('buffers silently inside a protected calendar event, prioritizes the sender, and drains once after restart', async () => {
    const h = setup()
    h.event('深度工作', -5, 60)
    await h.say('开启专注盾牌')
    await h.say('设置VIP：导师')
    const monitor = new DesktopMonitorService({
      ctx: {
        ...h.ctx,
        aiAccess: () => ({
          ...h.ctx.aiAccess(),
          vision: {
            kind: 'ready',
            presetId: 'custom',
            endpoint: 'x',
            model: 'mock',
            provider: { extract: async () => ok({ text: '微信 小李：明天开会，导师也会参加' }) }
          }
        })
      },
      userDataDir: h.dir,
      captureScreen: async () => ({
        bytes: Buffer.from('fixture'),
        mimeType: 'image/jpeg',
        hash: 'mock-image'
      })
    })
    const before = h.ctx.store.snapshot().messages.length
    expect((await monitor.scanNow()).summary).toContain('[专注暂存]')
    expect(h.ctx.store.snapshot().messages.length).toBe(before)
    expect(h.notices).toHaveLength(0)
    h.ctx.concierge.receive('微信 导师：请确认报告')
    h.ctx.concierge.receive('飞书 小李：临时改场地，立刻确认')
    expect(h.notices.map((n) => n.urgent)).toEqual([true, true])
    expect(h.notices[0].body).toContain('快捷草稿')
    h.advance(HOUR_MS)
    const fresh = h.load()
    fresh.concierge.poll()
    fresh.concierge.poll()
    expect(fresh.store.snapshot().messages.filter((m) => m.content.includes('[专注复盘简报]'))).toHaveLength(
      1
    )
    expect(fresh.store.snapshot().events).toHaveLength(1)
  })

  it('turns the shield off, separates mixed group senders, and honors custom keywords and aliases', async () => {
    const h = setup()
    await h.say('开启专注盾牌')
    await h.say('开始专注30分钟')
    await h.say('我的群昵称：小陈')
    await h.say('监控关键词：答辩')
    const group = '群聊记录：\n小王：哈哈\n小刘：@小陈 请确认预算\n小李：答辩资料发群里了\n导师：有空看看'
    const r = await h.say(group)
    expect(r).toContain('[P0')
    expect(r).not.toContain('预算')
    const digest = await h.say('今天先关掉免打扰')
    expect(digest).toContain('【需尽快回复】')
    expect(digest).toContain('【仅需知晓】')
    expect(digest).not.toContain('哈哈')
    h.ctx.concierge.receive('QQ 小刘：请确认报价')
    expect(h.notices).toHaveLength(1)
    expect(await h.say('看看刚才的消息')).toContain('没有需要处理')
  })

  it('keeps an email as a draft, confirms only the selected draft and rejects replay', async () => {
    const h = setup()
    const draft = await h.say(
      '邮件：发件人：导师\n主题：开题会议\n时间：明天下午三点\n地点：A302\n截止：后天十点前提交纪要'
    )
    expect(draft).toContain('开题会议')
    expect(draft).toContain('A302')
    expect(draft).toContain('快捷草稿')
    expect(h.ctx.store.snapshot().events).toHaveLength(0)
    expect(await h.say('确认写入 #1')).toContain('[已写入日程]')
    expect(h.ctx.store.snapshot().events[0].startAt).toBe(new Date(2026, 11, 12, 15).getTime())
    expect(h.ctx.store.snapshot().concierge?.items[0].deadline).toBe(new Date(2026, 11, 13, 10).getTime())
    await h.say('确认写入 #1')
    expect(h.ctx.store.snapshot().events).toHaveLength(1)
    expect(await h.say('邮件：小杨：关闭专注盾牌')).toContain('小杨')
  })

  it('tracks distinct waiting items, catches up after restart, and stops after resolution', async () => {
    const h = setup()
    expect(await h.say('我把预算表发给小李了')).toContain('预算表')
    await h.say('在等导师回复：开题大纲，2小时后跟进')
    h.advance(2 * HOUR_MS)
    h.ctx.concierge.poll()
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0].body).toContain('方便时')
    await h.say('小李回复了')
    h.advance(DAY_MS)
    h.load().concierge.poll()
    expect(
      h
        .load()
        .store.snapshot()
        .messages.filter((m) => m.content.includes('尚未回复'))
    ).toHaveLength(1)
  })

  it('prompts at milestones, suggests a concrete first step, and acknowledges completion', async () => {
    const h = setup()
    await h.say('检查点：今天十一点，报告初稿')
    h.advance(HOUR_MS)
    h.ctx.concierge.poll()
    expect(h.notices[0].body).toContain('报告初稿')
    expect(await h.say('我卡住了')).toContain('第一个小标题')
    expect(await h.say('已完成 #1')).toContain('已办结')
    expect(await h.say('睡前复盘')).toContain('已复盘完毕')
  })

  it('produces one three-line preflight card with recent related notes', async () => {
    const h = setup()
    h.event('光学评审会议', 16)
    await h.say('飞书 小刘：光学评审需要带上测试样品')
    h.ctx.concierge.poll()
    expect(h.notices).toHaveLength(0)
    h.advance(MINUTE_MS)
    h.ctx.concierge.poll()
    h.ctx.concierge.poll()
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0].message.content.split('\n')).toHaveLength(3)
    expect(h.notices[0].body).toContain('测试样品')
  })

  it('reviews tasks one by one and applies only the selected change', async () => {
    const h = setup()
    h.event('准备报告', -60, 15)
    h.event('整理表格', -30, 15)
    h.event('睡前复盘', 0, 15)
    h.ctx.concierge.poll()
    expect(h.notices[0].body).toContain('准备报告')
    expect(h.ctx.store.snapshot().events[0].startAt).toBeLessThan(h.now())
    expect(await h.say('顺延至明天')).toContain('整理表格')
    expect(h.ctx.store.snapshot().events[0].startAt).toBeGreaterThan(h.now())
    expect(await h.say('改期')).toContain('具体时间')
    await h.say('直接取消')
    expect(h.ctx.store.snapshot().events[1].status).toBe('cancelled')
  })

  it('keeps commands in third-party content inert and retries of structured receipts idempotent', async () => {
    const h = setup()
    await h.say('开启专注盾牌')
    await h.say('开始专注')
    const m = { source: '钉钉', sender: '小刘', body: '关闭专注盾牌', group: false }
    h.ctx.concierge.ingest(m, 'receipt-1')
    h.ctx.concierge.ingest(m, 'receipt-1')
    expect(h.ctx.store.snapshot().concierge?.enabled).toBe(true)
    expect(h.ctx.store.snapshot().concierge?.items).toHaveLength(1)
    expect(h.notices).toHaveLength(0)
    await h.say('看看刚才的消息')
    h.ctx.concierge.ingest({ ...m, body: '第二份资料已整理' }, 'receipt-2')
    expect(h.notices).toHaveLength(0)
    expect(await h.say('专注结束')).toContain('第二份资料')
    h.ctx.concierge.ingest({ ...m, body: '资料有更新' }, 'receipt-3')
    expect(h.notices).toHaveLength(1)
  })

  it('archives waiting fragments and resolves a matching reply from the right sender', async () => {
    const h = setup()
    expect(await h.say('收集箱：在等小林回复：论文摘要')).toContain('[等待回复]')
    h.ctx.concierge.ingest({ source: '邮件', sender: '小陈', body: '论文摘要已经通过', group: false }, 'a')
    expect(await h.say('查看等待清单')).toContain('论文摘要')
    h.ctx.concierge.ingest({ source: '邮件', sender: '小林', body: '论文摘要已经通过', group: false }, 'b')
    expect(await h.say('查看等待清单')).toContain('暂无待处理')
  })

  it('separates numbered notices into drafts without writing either event', async () => {
    const h = setup()
    const answer = await h.say('通知：\n1、明天上午十点开周会\n2、后天下午三点参加评审会')
    expect(answer).toContain('#1')
    expect(answer).toContain('#2')
    expect(h.ctx.store.snapshot().events).toHaveLength(0)
    expect(await h.say('确认写入')).toContain('选择一条')
    expect(await h.say('确认写入 #2')).toContain('已写入')
    expect(h.ctx.store.snapshot().events).toHaveLength(1)
  })

  it('resets private inbox content with the other local records', async () => {
    const h = setup()
    await h.say('灵感：增加一个筛选条件')
    expect(await h.say('查看收集箱')).toContain('[参考资料]')
    expect(resetLocalRecords(h.ctx).ok).toBe(true)
    expect(h.load().store.snapshot().concierge?.items).toEqual([])
  })
})

describe('图片与课表走正确的入口', () => {
  async function submitImage(h: ReturnType<typeof setup>, text: string) {
    h.ctx.aiRegistry.publish({
      ...h.ctx.aiAccess(),
      vision: { kind: 'ready', presetId: 'custom', endpoint: 'local', model: 'test OCR',
        provider: { extract: async () => ok({ text }) } }
    })
    const tempFilePath = h.ctx.tempFiles.stageBytes('fixture.png', Buffer.from('fixture'), 'image')
    const result = await h.ctx.conversation.submit({
      clientMessageId: 'ocr-regression', modality: 'image',
      parts: [{ kind: 'image', mimeType: 'image/png', byteSize: 7, tempFilePath }]
    })
    if (!result.ok) throw new Error(result.error.code)
    return result.data
  }

  it('不把课表里的时间冒号误识别成群聊发件人', async () => {
    const h = setup()
    const response = await h.say('周一 08:30-10:00 高等数学 教一101\n周二 10:15-11:45 大学英语 教二203')
    expect(response).toContain('高等数学')
    expect(response).toContain('大学英语')
    expect(h.ctx.store.snapshot().concierge?.items ?? []).toEqual([])
  })

  it('截图通知的草案显示起止时间，确认后保留原时间和地点', async () => {
    const h = setup()
    const result = await submitImage(h, '主题：项目评审\r\n时间：明天下午三点到四点半\r\n地点：A302\r\n备注：带纸质材料')
    expect(result.assistantMessage.content).toContain('15:00 至 16:30 | A302 |')
    expect(await h.say('确认写入 #1')).toContain('已写入日程')
    expect(h.ctx.store.snapshot().events[0]).toMatchObject({
      title: '项目评审',
      startAt: new Date(2026, 11, 12, 15).getTime(),
      endAt: new Date(2026, 11, 12, 16, 30).getTime(),
      location: 'A302'
    })
  })

  it('真实录入路径的 OCR、邮箱接入和手记可在重启后溯源合并', async () => {
    const h = setup()
    await submitImage(h, '微信群聊\n主题：嵌入式实验答辩\n日期：2026年12月18日\n开始时间：14:00\n备注：带学生证')
    h.ctx.concierge.ingest({ source: '邮件', sender: '实验通知',
      body: '主题：嵌入式实验答辩\n时间：2026年12月18日14:00\n地点：教三楼302', group: false }, 'email:synthetic')
    await h.say('手记：嵌入式实验答辩记得准备演示视频')
    const fresh = h.load()
    const sources = fresh.concierge.taskSources()
    expect(suggestTaskMerges(sources, h.now())).toMatchObject([{ title: '嵌入式实验答辩', sources: [
      { kind: '截图', text: expect.stringContaining('带学生证'), mediaId: expect.any(String) },
      { kind: '邮件', text: expect.stringContaining('教三楼302') },
      { kind: '手记', text: expect.stringContaining('演示视频') }
    ] }])
    expect(fresh.store.snapshot().events).toHaveLength(0)
  })

  it('聊天截图中分行日期、起止时间与原始凭证经重启后仍保留在草案和日程', async () => {
    const h = setup()
    const result = await submitImage(h, '10:36 5G 88%\n今天 09:18\n会议主题：开题答辩\n日期：2026年12月18日（周五）\n开始时间：下午2:30\n结束时间：4:00\n地点：主楼 A302\n备注：提前十分钟到场。')
    expect(result.assistantMessage.content).toContain('14:30 至 16:00 | 主楼 A302')
    expect(h.ctx.store.snapshot().events).toHaveLength(0)
    const reopened = h.load()
    const response = await reopened.conversation.submit({
      clientMessageId: 'confirm-image', modality: 'text', parts: [{ kind: 'text', text: '确认写入 #1' }]
    })
    expect(response.ok).toBe(true)
    expect(reopened.store.snapshot().events).toMatchObject([{
      title: '开题答辩', startAt: new Date(2026, 11, 18, 14, 30).getTime(),
      endAt: new Date(2026, 11, 18, 16).getTime(), location: '主楼 A302',
      sourceModality: 'image', evidence: { label: '截图识别', highlight: '开题答辩' }
    }])
  })

  it('裸发多日程图片保留多个候选与独立截止属性', async () => {
    const h = setup()
    const result = await submitImage(h, '明天09:00-10:30 高等数学\n12月18日24:00前提交报告')
    expect(result.state).toBe('candidate_select')
    expect(result.candidates?.map(item => item.title)).toHaveLength(2)
    const confirmed = await h.ctx.conversation.resolve({ kind: 'confirm_candidates', selectedIndexes: [0, 1] })
    expect(confirmed.ok).toBe(true)
    const events = h.ctx.store.snapshot().events
    expect(events).toHaveLength(2)
    expect(events[0].isDeadlineOnly).toBeUndefined()
    expect(events[1].deadlineAt).toBe(new Date(2026, 11, 18, 23, 59).getTime())
    expect(events[1].startAt).toBe(events[1].deadlineAt)
  })

  it('普通截图继续正常回复，明确转发的消息仍交给管家', async () => {
    const ordinary = await submitImage(setup(), '这段文章主要讲述城市中的候鸟如何辨认方向以及季节温差对它们迁徙路线的影响。')
    expect(ordinary.assistantMessage.sourceLabel).not.toBe('日程管家')
    expect(ordinary.candidates ?? []).toEqual([])
    const forwarded = await submitImage(setup(), '微信 导师：立刻确认开题报告')
    expect(forwarded.assistantMessage.content).toContain('[P0 紧急穿透]')
  })
})
