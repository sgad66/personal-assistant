import { describe, expect, it } from 'vitest'
import type { Achievement } from '@renderer/profile/achievements'
import { buildWorld, featureFor, seasonAt, weatherAt } from '@renderer/profile/world/world'

function task(n: number, kind: Achievement['kind'] = '小事'): Achievement {
  return { id: 'task:' + n, title: '同名事项', source: '待办', kind, level: '挑战', category: '学习' }
}

describe('像素成就世界', () => {
  it('初始只有平地，按记录 ID 生成唯一的地形或动物，追加、筛选、改名和撤销不重抽', () => {
    expect(buildWorld([]).islands).toEqual([{ start: 0, residents: [] }])
    const rows = Array.from({ length: 500 }, (_, i) => task(i, i % 2 ? '目标' : '小事'))
    const { islands, entries } = buildWorld(rows)
    expect(islands.length).toBeGreaterThan(1)
    expect(entries).toHaveLength(rows.length)
    const all = islands.flatMap(island => island.residents).sort((a, b) => a.index - b.index)
    expect(all).toEqual(entries)
    expect(buildWorld(rows.slice(0, 35)).entries).toEqual(entries.slice(0, 35))
    for (const [i, row] of rows.entries()) {
      expect(entries[i]).toMatchObject({ index: i, ...featureFor({ ...row, title: '改名' }) })
    }
    const filtered = rows.filter((_, i) => i % 3 === 1)
    buildWorld(filtered).entries.forEach((entry, i) => expect(entry).toMatchObject(featureFor(rows[i * 3 + 1])))
  })

  it('小事不出神兽，规模变大仍是同一类变化，普通大动物、地形和两种神兽均可出现', () => {
    const found = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const small = featureFor(task(i)), big = featureFor(task(i, '大事'))
      expect(small.type).toBe(big.type)
      expect(small.size).toBeLessThan(big.size)
      expect(['凤凰', '青龙']).not.toContain(small.name)
      expect(featureFor({ ...task(i), level: '轻松' }).size).toBeLessThan(small.size)
      found.add(big.name)
    }
    for (const name of ['飞瀑', '棕熊', '凤凰', '青龙']) expect(found.has(name)).toBe(true)
  })

  it('按本地月份换季，天气自动轮转，夏雨冬雪', () => {
    expect(Array.from({ length: 12 }, (_, m) => seasonAt(new Date(2026, m, 1).getTime())))
      .toEqual(['冬季','冬季','春季','春季','春季','夏季','夏季','夏季','秋季','秋季','秋季','冬季'])
    expect(weatherAt(0, '夏季')).toBe('晴朗')
    expect(weatherAt(90_000, '夏季')).toBe('多云')
    expect(weatherAt(180_000, '夏季')).toBe('小雨')
    expect(weatherAt(180_000, '冬季')).toBe('飘雪')
  })
})
