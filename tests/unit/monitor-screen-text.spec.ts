import { describe, expect, it } from 'vitest'
import { sanitizeScreenText } from '../../src/main/monitor/monitor-service'
import { incomingText } from '../../src/main/concierge/inbox'
import { isFileListRow, stripFileList } from '@shared/monitor/file-list'
import { resolveDeadlineAt } from '../../src/shared/time-kit'

describe('桌面扫描文本清洗', () => {
  it.each([
    'Setup_7.2.25.600.exe 14:54 应用程序 142MB',
    '12b3d4ef-1234-5678-1234-123456789abc.tmp 15:45 TMP',
    '附件4：团队参赛证明表（1）.docx 15:33 Microsoft',
    '提交报名表.docx 2026/12/14 15：33 Microsoft Word 文档 21.0 KB',
    '评审材料 2026-12-14 15:44 文件夹',
    '录音.m4a | 12/14/2026 3:44 PM | M4A File | 1,234 KB',
    '浏览器下载 说明书.pdf 2026/12/14 16:20 Microsoft Edge P... 121 KB'
  ])('丢弃文件行和截断的标题 %s', line => {
    expect(isFileListRow(line)).toBe(true)
    expect(sanitizeScreenText(line)).toBe('')
  })

  it('分列 OCR 的独立日期、类型、大小与底部时钟不能借给同屏通知', () => {
    const fileCells = '下载\n名称\n修改日期\n类型\n大小\n实验报告.docx\n2026/12/14 15:33\nMicrosoft Word 文档\n21.0 KB'
    const notice = '群聊：\n老师：明天下午三点开会'
    expect(stripFileList(fileCells + '\n' + notice + '\n15:45\n2026/12/14')).toBe(notice)
  })

  it.each([
    '请于明天15:33前提交报告.docx',
    '提交作业.pdf',
    '提交作业.pdf 15:00',
    '周五上午十点核对作业.pdf',
    '作业.docx 15:33 前发给老师',
    '明天14:00开会，资料见会议.pdf',
    '明天 15:45 Microsoft Teams 组会',
    '请在周五前上传压缩包，大小不超过 142 MB',
    '明天 16:20 开会讨论文件的修改时间和大小'
  ])('保留含文件信息的真实要求 %s', line => {
    expect(stripFileList(line)).toBe(line)
  })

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
