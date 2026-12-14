import type { Achievement } from '../achievements'
import { seed } from '../mesh'

export const seasons = ['春季', '夏季', '秋季', '冬季'] as const
export const skies = ['晴朗', '多云', '小雨', '飘雪'] as const
export type Season = typeof seasons[number]
export type Weather = typeof skies[number]

export function seasonAt(at: number): Season {
  return seasons[Math.floor(((new Date(at).getMonth() + 10) % 12) / 3)]
}

// Keep the weather steady while fast-forwarding through many dates.
export function weatherAt(at: number, season: Season): Weather {
  const cycle = Math.floor(at / 90_000) % 6
  if (cycle === 1 || cycle === 5) return '多云'
  if (cycle === 2 || (cycle === 4 && season === '冬季')) return season === '冬季' ? '飘雪' : '小雨'
  return '晴朗'
}

const lowlands = ['花丘', '月牙池', '水晶岩', '蘑菇坡'] as const
const highlands = ['雪峰', '飞瀑', '古树台地'] as const
const small = ['雪兔', '松鼠', '青蛙', '雏鸭', '刺猬'] as const
const large = ['赤狐', '棕熊', '梅花鹿', '大熊猫'] as const
const mythical = ['凤凰', '青龙'] as const
export type Terrain = typeof lowlands[number] | typeof highlands[number]
export type Animal = typeof small[number] | typeof large[number]
export type Myth = typeof mythical[number]
type Feature =
  | { type: 'terrain'; name: Terrain }
  | { type: 'animal'; name: Animal | Myth }

export function featureFor(row: Achievement) {
  const minor = row.kind === '小事'
  const effort = row.level === '挑战' ? 2 : row.level === '投入' ? 1 : 0
  const size = (minor ? 1 : 4) + effort + Number(row.kind === '目标')
  const roll = seed('species' + row.id)
  const pick = <T>(names: readonly T[]) => names[Math.floor(roll * names.length)]
  const chance = (row.kind === '目标' ? .35 : .05) + effort * .1
  let feature: Feature
  if (seed('kind' + row.id) >= .5) {
    feature = { type: 'terrain', name: minor ? pick(lowlands) : highlands[Math.floor(seed('land' + row.id) * highlands.length)] }
  } else if (!minor && seed('myth' + row.id) < chance) {
    feature = { type: 'animal', name: seed('art' + row.id) < .5 ? '凤凰' : '青龙' }
  } else {
    feature = { type: 'animal', name: minor ? pick(small) : pick(large) }
  }
  return { ...feature, size, phase: seed('phase' + row.id) }
}

export function describe(row: Achievement): string {
  const feature = featureFor(row)
  return (feature.type === 'terrain' ? '形成' : '迎来') + feature.name
}

// Logical coordinates in the 384 × 208 island. Fill from the centre out, leaving
// the back ridge free for tall landforms and the sky clear for winged creatures.
const ridge = [[169, 104], [238, 110], [105, 109], [297, 117], [57, 126], [340, 134]]
const sky = [[161, 39], [253, 52], [82, 60]]
const meadow = [
  [193, 149], [122, 139], [267, 142], [162, 124], [225, 127], [81, 156], [298, 161],
  [147, 169], [242, 170], [49, 140], [331, 151], [197, 176], [95, 128], [281, 125],
  [161, 147], [229, 151], [113, 161], [263, 158], [66, 131], [314, 135], [193, 125],
  [138, 122], [254, 123], [91, 143], [296, 144], [171, 177], [218, 179], [139, 152],
  [247, 138], [46, 154], [320, 161], [118, 175], [269, 177]
]

export type Resident = ReturnType<typeof featureFor> & {
  index: number; island: number; x: number; y: number
}
export interface Island { start: number; residents: Resident[] }

// Append-only placement during playback. An island fills when one habitat runs
// out of room. Older islands remain reachable without dropping or stacking IDs.
export function buildWorld(rows: readonly Achievement[]) {
  const islands: Island[] = [{ start: 0, residents: [] }]
  const entries: Resident[] = []
  const slots = { ridge, sky, meadow }
  let used = { ridge: 0, sky: 0, meadow: 0 }
  rows.forEach((row, index) => {
    const feature = featureFor(row)
    const habitat = feature.name === '青龙' || feature.name === '凤凰' ? 'sky'
      : feature.type === 'terrain' && row.kind !== '小事' ? 'ridge' : 'meadow'
    if (used[habitat] === slots[habitat].length) {
      islands.push({ start: index, residents: [] })
      used = { ridge: 0, sky: 0, meadow: 0 }
    }
    const [x, y] = slots[habitat][used[habitat]++]
    const entry = { ...feature, index, island: islands.length - 1, x, y }
    entries.push(entry)
    islands[entry.island].residents.push(entry)
  })
  for (const island of islands) island.residents.sort((a, b) => a.y - b.y)
  return { islands, entries }
}
