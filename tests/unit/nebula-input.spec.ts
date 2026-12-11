import { describe, expect, it } from 'vitest'
import { classifyNebulaInput } from '@renderer/nebula/nebula-input'

// Friday 2026-12-11 09:00 local time
const NOW = new Date(2026, 11, 11, 9, 0, 0).getTime()

function clock(ts: number): string {
  const d = new Date(ts)
  return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

describe('classifyNebulaInput', () => {
  it('turns a sentence with a clock time into a planet on the right minute', () => {
    const intent = classifyNebulaInput('下午三点半去图书馆借书', NOW)
    expect(intent.kind).toBe('planet')
    if (intent.kind !== 'planet') return
    expect(clock(intent.startAt)).toBe('11 15:30')
    expect(intent.endAt).toBeGreaterThan(intent.startAt)
    expect(intent.title).toContain('图书馆')
    expect(intent.title).not.toMatch(/下午|三点/)
  })

  it('keeps planets on other days (the caller decides whether they land on today)', () => {
    const intent = classifyNebulaInput('明天上午十点 教务处交选课确认单', NOW)
    expect(intent.kind).toBe('planet')
    if (intent.kind !== 'planet') return
    expect(clock(intent.startAt)).toBe('12 10:00')
  })

  it('turns a chore without a time into a satellite and drops filler words', () => {
    expect(classifyNebulaInput('记得买水', NOW)).toEqual({ kind: 'satellite', title: '买水' })
    expect(classifyNebulaInput('带上学生证。', NOW)).toEqual({ kind: 'satellite', title: '带上学生证' })
  })

  it('ignores blank input', () => {
    expect(classifyNebulaInput('   ', NOW)).toEqual({ kind: 'empty' })
  })
})
