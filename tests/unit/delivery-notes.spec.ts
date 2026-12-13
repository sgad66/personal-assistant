import { expect, it } from 'vitest'
import { deliveryExcerpts } from '@main/providers/delivery-model'
import { localNotes, noteText, personalNotes } from '@shared/delivery-notes'

const image = '1. 监控平台温湿度记录结果：截图'
const photo = '传感器记录结果与监控平台记录合照，为杜绝作弊，需增加一张合照'
const tolerance = '允许误差温度±0.2℃，湿度±0.5%RH'
const naming = '完成实验报告后，以“学号-姓名-采集实验.docx”的形式命名'
const handoff = '交由各班学委收齐'
const staff = '各班学委收齐后以“班级报告.zip”的形式于XX月XX日前发送至XX'
const theory = [
  '编码与压缩：为了适应网络传输带宽，设备依据标准的视频编码格式（如H.264/H.265）进行压缩编码',
  '网络封装与传输：压缩后的视频数据及控制指令被封装为网络数据包，通过以太网接口向外发送'
]
const lines = [image, photo + '，' + tolerance, naming + '并' + handoff + '，' + staff, ...theory]
const source = lines.join('。\r\n')

it('makes the same concise personal checks from old excerpts and unsplit model output', () => {
  const local = localNotes(source, [])
  const model = deliveryExcerpts(source, { materials: [], notes: lines }).notes
  for (const notes of [local, model]) {
    const labels = notes.map(noteText)
    expect(labels).toHaveLength(5)
    expect(labels[0]).toContain('监控平台温湿度记录结果的截图')
    expect(labels[1]).toMatch(/一张.*传感器.*监控平台/)
    expect(labels[2]).toContain('温度±0.2℃，湿度±0.5%RH')
    expect(labels[3]).toContain('学号-姓名-采集实验.docx')
    expect(labels[4]).toMatch(/交给.*学委/)
    expect(labels.every(label => label.endsWith('？'))).toBe(true)
    expect(labels.join('')).not.toMatch(/杜绝作弊|收齐|zip|XX月|编码|封装/)
    expect(notes.map(item => item.quote)).toEqual([image, photo, tolerance, naming, handoff])
    expect(notes.every(item => source.includes(item.quote))).toBe(true)
  }
})

it('keeps explicit technical reporting and packaging requirements, not explanations or coordinator tasks', () => {
  const instructions = ['报告中需说明视频编码格式及选择依据', '将源码和演示视频压缩为一个文件后上传', '需在报告中分析同一网段的配置原因']
  const rows = [...theory, ...instructions, staff]
  const text = rows.join('。')
  expect(localNotes(text, []).map(item => item.quote)).toEqual(instructions)
  const notes = rows.map(quote => ({ text: '是否检查了' + quote + '？', quote, status: 'missing' }))
  const review = deliveryExcerpts(text, { materials: [], notes }, '样例正文')
  expect(review.notes.map(item => item.quote)).toEqual([instructions[0], instructions[2], instructions[1]])
  expect(review.notes.map(item => item.status)).toEqual(['missing', 'missing', 'manual'])
})

it('checks the context of short AI quotes and of notes saved by earlier versions', () => {
  const saved = lines.map(quote => ({ quote, text: quote }))
  const filtered = personalNotes(source, saved)
  expect(filtered.map(noteText)).toEqual(localNotes(source, []).map(noteText))
  expect(personalNotes(source, filtered)).toEqual(filtered)
  const fragments = ['班级报告.zip', '编码与压缩', '网络封装与传输', '压缩后的视频数据']
  const notes = fragments.map(quote => ({ quote, text: '是否提交了' + quote + '？' }))
  expect(deliveryExcerpts(source, { materials: [], notes }).notes).toEqual([])
  const requirement = '报告须比较编码与压缩的不同方案'
  const question = { quote: '编码与压缩', text: '报告中是否比较了编码与压缩的不同方案？' }
  expect(personalNotes(requirement, [question])).toEqual([question])
})
