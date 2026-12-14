import { describe, expect, it } from 'vitest'
import { achievementsFor } from '@renderer/profile/achievements'
import { chart, starType, visibleAt } from '@renderer/profile/atlas/atlas'

const records = achievementsFor([
  { id: 'habit:a', title: '单词', source: '习惯打卡' },
  { id: 'task:b', title: '作业', source: '待办', minutes: 50 },
  { id: 'event:c', title: '开发', source: '日程', minutes: 150 },
  { id: 'goal:d', title: '毕业', source: '目标', steps: 6 },
  { id: 'goal:e', title: '读书', source: '目标' }
], {}, '')
const pending = [{ id: 'f', title: '读书', progress: 40 }]

describe('成就星图', () => {
  it('按难度与分类区分四类成就，完成目标至少为星体，支持手动标记里程碑', () => {
    expect(records.map(starType)).toEqual(['微光', '晶核', '星体', '奇点', '星体'])
    expect(starType({ ...records[2], category: '突破' })).toBe('奇点')
    expect(starType({ ...records[0], level: '投入' })).toBe('晶核')
  })
  it('胚星不占回放步数，进度更新保留位置，完成后沿用同一目标标识', () => {
    const stars = chart(records, pending)
    expect(stars.filter(s => visibleAt(s, 0))).toMatchObject([{ id: 'goal:f', type: '胚星', progress: 40 }])
    expect(stars.filter(s => visibleAt(s, 1)).map(s => s.id)).toEqual(['habit:a', 'goal:f'])
    expect(chart(records, [{ ...pending[0], progress: 80 }]).at(-1)).toEqual({ ...stars.at(-1), progress: 80 })
    const done = chart([...records, { ...records[4], id: 'goal:f' }], [])
    expect(done.at(-1)).toMatchObject({ id: stars.at(-1)?.id, type: '星体', progress: 100, index: 5 })
    expect(chart([], [])).toEqual([])
    expect(chart([], pending)[0]).toMatchObject({ x: 0, y: 0, index: null })
  })
  it('按记录稳定排布，奇点居中，大量微光不挤走主要天体', () => {
    const lights = Array.from({ length: 1000 }, (_, i) => ({ ...records[0], id: String(i) }))
    const sky = chart([...records, ...lights], pending)
    expect(sky[3]).toMatchObject({ x: 0, y: 0 })
    expect(sky[2]).toEqual(chart(records, pending)[2])
    expect(sky.every(s => Math.hypot(s.x, s.y) <= 1)).toBe(true)
    expect(new Set(sky.map(s => [s.x, s.y].join())).size).toBe(sky.length)
  })
})
