import { describe, expect, it } from 'vitest'
import { parsePhoneCapture } from '@shared/parse/capture'

const now = new Date(2026, 11, 15, 8).getTime()
describe('手机与桌面共享解析', () => {
  it.each([false, true])('文字或 OCR 多项 %s', image => {
    const { drafts } = parsePhoneCapture('明天 10:00 到 11:00 开项目周会\n后天 14:00 到 15:00 做实验', image, now)
    expect(drafts).toMatchObject([
      { startAt: new Date(2026, 11, 16, 10).getTime(), certain: true },
      { startAt: new Date(2026, 11, 17, 14).getTime(), certain: true }
    ])
  })
  it.each(['好的', '发票已开', '明天 10:00 的会议取消', '删除明天的安排', '谢谢你', '不用安排明天下午三点开会'])('跳过 %s', text => {
    expect(parsePhoneCapture(text, false, now).drafts).toEqual([])
  })
  it.each(['今天下午有空吗？', '明天开会', '下午三点开会', '明天 10:00 可能开会', '明天下午三点面试', '明天 10:00 前提交报告'])('不能自动安排 %s', text => {
    expect(parsePhoneCapture(text, false, now).drafts.some(item => item.certain)).toBe(false)
  })
  it('聊天状态栏与敏感内容不会转发', () => {
    const { outbound } = parsePhoneCapture('10:10 5G 80%\n班级通知群\n明天三点开会\n手机号 13800000000', true, now)
    expect(outbound).not.toMatch(/13800000000|5G|班级通知群/)
    expect(outbound).toContain('开会')
  })
})
