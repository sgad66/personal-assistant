import { describe, expect, it } from 'vitest'
import { classifyNebulaInput, planAsteroidAutoSchedule } from '@renderer/nebula/nebula-input'
import { buildPlanets } from '@renderer/nebula/orbit-math'

// Friday 2026-12-11 09:00 local time
const DAY = new Date(2026, 11, 11).getTime()
const NOW = new Date(2026, 11, 11, 9, 0, 0).getTime()
const at = (h: number, m = 0): number => DAY + (h * 60 + m) * 60_000

function clock(ts: number): string {
  const d = new Date(ts)
  return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

describe('classifyNebulaInput', () => {
  it('turns a sentence with a clock time into a categorized planet', () => {
    const intent = classifyNebulaInput('下午三点半去图书馆借书', NOW)
    expect(intent.kind).toBe('planet')
    if (intent.kind !== 'planet') return
    expect(clock(intent.startAt)).toBe('11 15:30')
    expect(intent.endAt).toBeGreaterThan(intent.startAt)
    expect(intent.title).toContain('图书馆')
    expect(intent.title).not.toMatch(/下午|三点/)
    expect(intent.category).toBe('study')
    expect(intent.satellites).toEqual([])
    expect(intent.asteroids).toEqual([])
  })

  it('decomposes one multi-part sentence into planet + satellites + asteroids', () => {
    const intent = classifyNebulaInput('晚上9点打绝区零，提前更新补丁和领体力，顺便取个快递', NOW)
    expect(intent.kind).toBe('planet')
    if (intent.kind !== 'planet') return
    expect(clock(intent.startAt)).toBe('11 21:00')
    expect(intent.category).toBe('play')
    expect(intent.title).toContain('打绝区零')
    expect(intent.satellites).toEqual(['更新补丁', '领体力'])
    expect(intent.asteroids).toEqual(['取个快递'])
  })

  it('routes untimed chores to the asteroid belt by default, or satellite when focused', () => {
    expect(classifyNebulaInput('记得买水 20分钟', NOW)).toMatchObject({
      kind: 'asteroid',
      title: '买水 20分钟',
      estimatedMinutes: 20
    })
    expect(classifyNebulaInput('带上学生证。', NOW, { focusedPlanetKey: 'p1' })).toEqual({
      kind: 'satellite',
      title: '带上学生证'
    })
    expect(classifyNebulaInput('记得买水', NOW, { focusedPlanetKey: 'p1', preferKind: 'asteroid' })).toMatchObject({
      kind: 'asteroid',
      title: '买水'
    })
  })

  it('detects auto-schedule commands and AI question prompts', () => {
    expect(classifyNebulaInput('帮我把小行星见缝插针塞进今天空档', NOW)).toEqual({ kind: 'auto_schedule' })
    expect(classifyNebulaInput('明天有什么安排？', NOW)).toEqual({ kind: 'ask_ai', query: '明天有什么安排？' })
  })

  it('ignores blank input', () => {
    expect(classifyNebulaInput('   ', NOW)).toEqual({ kind: 'empty' })
  })
})

describe('planAsteroidAutoSchedule', () => {
  it('fits asteroids into free orbit gaps without overlapping existing planets', () => {
    const planets = buildPlanets(
      [
        { key: 'p1', title: '晨会', startAt: at(9, 30), endAt: at(10, 30) },
        { key: 'p2', title: '评审', startAt: at(14), endAt: at(16) }
      ],
      DAY,
      at(9)
    )
    const plan = planAsteroidAutoSchedule(
      [
        { id: 'a1', title: '取快递', estimatedMinutes: 20 },
        { id: 'a2', title: '背单词', estimatedMinutes: 45 }
      ],
      planets,
      DAY,
      at(9),
      true
    )
    expect(plan.scheduled).toHaveLength(2)
    expect(plan.unscheduled).toEqual([])
    expect(plan.scheduled[0]!.startAt).toBeGreaterThanOrEqual(at(9))
    expect(plan.scheduled[0]!.endAt).toBeLessThanOrEqual(at(9, 30))
    expect(plan.scheduled[1]!.startAt).toBeGreaterThanOrEqual(at(10, 30))
    expect(plan.scheduled[1]!.endAt).toBeLessThanOrEqual(at(14))
  })
})
