import { describe, expect, it } from 'vitest'
import { chooseQuickTask, quickTaskWindow } from '@shared/context/quick-task'
import { suggestTaskMerges, type TaskSource } from '@shared/task-merge'

const now = new Date(2026, 11, 14, 12).getTime()

function source(id: string, kind: TaskSource['kind'], text: string): TaskSource {
  return { id, kind, title: '', text, at: now }
}

describe('跨来源任务合并', () => {
  it('合并同名答辩并保留三个来源的内容', () => {
    const screenshot = source('a', '截图', '老师：周五下午两点嵌入式实验答辩，带学生证')
    const email = source('b', '邮件', '主题：嵌入式实验答辩\n时间：12月18日14:00\n地点：教三楼302')
    const note = source('c', '手记', '嵌入式实验答辩记得准备演示视频')
    expect(suggestTaskMerges([screenshot, email, note], now)).toEqual([
      { title: '嵌入式实验答辩', sources: [screenshot, email, note] }
    ])
  })

  it('不合并不同时间的同名活动、同类来源或缺少依据的同类事项', () => {
    const image = source('a', '截图', '主题：嵌入式实验答辩\n时间：12月18日14:00')
    const email = source('b', '邮件', '主题：嵌入式实验答辩\n时间：12月19日14:00')
    const note = source('c', '手记', '明天算法课程答辩')
    expect(suggestTaskMerges([image, email, note], now)).toEqual([])
    expect(suggestTaskMerges([image, { ...image, id: 'other' }], now)).toEqual([])
    expect(suggestTaskMerges([source('a', '截图', '准备答辩'), source('b', '邮件', '答辩')], now)).toEqual([])
  })

  it('不把无日期手记分配给两场同名答辩中的任意一场', () => {
    const a = source('a', '截图', '主题：嵌入式实验答辩\n时间：12月18日14:00')
    const b = source('b', '邮件', '主题：嵌入式实验答辩\n时间：12月19日14:00')
    const note = source('c', '手记', '嵌入式实验答辩记得带学生证')
    expect(suggestTaskMerges([note, a, b], now)).toEqual([])
  })
})

describe('按时间和设备推荐待办', () => {
  const phone = '还有 15 分钟，我现在只有手机'
  const tasks = [
    { id: 'done', done: true, title: '回复班委', due: '2026-12-16' },
    { id: 'place', done: false, title: '领实验报告', due: '2026-12-16', location: '实验室' },
    { id: 'desktop', done: false, title: '用电脑打开 MATLAB 整理讲义提纲', due: '2026-12-16' },
    { id: 'reply', done: false, title: '回复导师确认答辩时间', due: '2026-12-18' },
    { id: 'read', done: false, title: '阅读讲义', due: '2026-12-20' }
  ]

  it('选最早到期且能在手机上立即推进的未完成待办', () => {
    expect(quickTaskWindow(phone)).toEqual({ minutes: 15, phoneOnly: true })
    expect(chooseQuickTask(quickTaskWindow(phone)!, tasks, new Map())).toMatchObject({
      title: '回复导师确认答辩时间', minutes: 5
    })
    expect(chooseQuickTask({ minutes: 3, phoneOnly: true }, tasks, new Map())).toBeUndefined()
  })

  it('可沿用已保存的下一步，不截获日程录入', () => {
    const task = { id: 'prep', done: false, due: '', title: '嵌入式实验答辩' }
    const next = new Map([['prep', '询问老师是否需要纸质版']])
    expect(chooseQuickTask(quickTaskWindow(phone)!, [task], next)?.step).toBe(next.get('prep'))
    expect(quickTaskWindow('15 分钟后开会')).toBeUndefined()
  })
})
