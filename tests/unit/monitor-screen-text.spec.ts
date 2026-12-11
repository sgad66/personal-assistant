import { describe, expect, it } from 'vitest'
import { sanitizeScreenText } from '../../src/main/monitor/monitor-service'
import { incomingText } from '../../src/main/concierge/inbox'
import { resolveDeadlineAt } from '../../src/shared/time-kit'

describe('桌面扫描文本清洗', () => {
  it('把被识别进时间的角标还原成正常时间', () => {
    const text = '材料截止时间为【12月12日24：#5 00】，请同学们按时提交材料'
    expect(sanitizeScreenText(text)).toContain('12月12日24:00')
    expect(sanitizeScreenText(text)).not.toContain('#5')
  })

  it('去掉行首和句中孤立的引用编号', () => {
    const text = '北邮朱老师：#4 🔴 对于参与国际学院立项的社会实践项目的同学，无需再次提交材料'
    expect(sanitizeScreenText(text)).toBe(
      '北邮朱老师：🔴 对于参与国际学院立项的社会实践项目的同学，无需再次提交材料'
    )
  })
})

describe('群聊续行合并', () => {
  it('没有发件人的续行并回上一条消息，日期不会丢到另一个条目', () => {
    const list = incomingText(
      '群聊：\n北邮朱老师：对于参与立项的同学，无需再次提交材料\n材料截止时间为12月12日24:00，请按时提交材料',
      []
    )
    expect(list).toHaveLength(1)
    expect(list?.[0]?.sender).toBe('北邮朱老师')
    expect(list?.[0]?.body).toContain('材料截止时间为12月12日23点59')

    const deadline = resolveDeadlineAt(list?.[0]?.body ?? '', new Date(2026, 11, 11, 15, 57).getTime())
    const d = new Date(deadline ?? 0)
    expect(d.getMonth()).toBe(11)
    expect(d.getDate()).toBe(12)
    expect(d.getHours()).toBe(23)
    expect(d.getMinutes()).toBe(59)
  })
})
