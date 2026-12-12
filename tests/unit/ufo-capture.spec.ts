import { describe, expect, it } from 'vitest'
import { parseClipboardCapture } from '@shared/capture/ufo-capture'

describe('UFO 剪贴板捕获解析', () => {
  it('能结构化解析带星期、时间、地点与备注的复合文本', () => {
    // 2026-12-07 10:00 (周一)
    const refTime = new Date(2026, 11, 7, 10, 0, 0, 0).getTime()
    const draft = parseClipboardCapture('周四晚上7点老地方吃火锅，别忘了带Switch', refTime)

    expect(draft.kind).toBe('schedule')
    expect(draft.title).toContain('吃火锅')
    expect(draft.location).toBe('老地方')
    expect(draft.note).toContain('Switch')
    expect(draft.startAt).toBeDefined()
    const start = new Date(draft.startAt!)
    expect(start.getDay()).toBe(4) // 周四
    expect(start.getHours()).toBe(19)
    expect(start.getMinutes()).toBe(0)
  })

  it('无具体时间但包含动作词时识别为待办', () => {
    const refTime = new Date(2026, 11, 7, 10, 0, 0, 0).getTime()
    const draft = parseClipboardCapture('记得去物业续费停车位并买猫粮', refTime)

    expect(draft.kind).toBe('todo')
    expect(draft.startAt).toBeUndefined()
    expect(draft.title.length).toBeGreaterThan(2)
  })

  it('无时间且偏攻略/资讯类文本收入灵感库与焦点', () => {
    const refTime = new Date(2026, 11, 7, 10, 0, 0, 0).getTime()
    const draft = parseClipboardCapture('《英雄联盟》贾克斯上单对线攻略：一级学E抢线，六级卡三环消耗', refTime)

    expect(draft.kind).toBe('note')
    expect(draft.tags).toContain('焦点灵感')
  })
})
