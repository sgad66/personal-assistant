import { create } from 'zustand'
import { DAY_MS, type PlanetSource } from './orbit-math'

export interface Satellite {
  readonly id: string
  readonly title: string
  /** Planet (event id, or `sample:*`) this chore orbits. Re-anchored if that planet is gone. */
  readonly planetKey: string
  readonly createdAt: number
  readonly doneAt?: number
  readonly sample?: boolean
}

interface NebulaState {
  satellites: readonly Satellite[]
  samplesDismissed: boolean
  addSatellite: (title: string, planetKey: string) => Satellite
  completeSatellite: (id: string) => void
  ensureSampleSatellites: () => void
  dismissSamples: () => void
}

const STORAGE_KEY = 'pa-nebula-satellites-v1'
const SAMPLES_KEY = 'pa-nebula-samples-v1'
const KEEP_DONE_MS = 2 * DAY_MS
const MAX_SATELLITES = 120

function readSatellites(): Satellite[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const cutoff = Date.now() - KEEP_DONE_MS
    return parsed
      .filter(
        (item): item is Satellite =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Satellite).id === 'string' &&
          typeof (item as Satellite).title === 'string' &&
          typeof (item as Satellite).planetKey === 'string' &&
          typeof (item as Satellite).createdAt === 'number'
      )
      .filter((item) => item.doneAt === undefined || item.doneAt > cutoff)
      .slice(-MAX_SATELLITES)
  } catch {
    return []
  }
}

function writeSatellites(satellites: readonly Satellite[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(satellites))
  } catch {
    // Storage full or unavailable: satellites still work for this session.
  }
}

function readSampleFlag(): { seeded: boolean; dismissed: boolean } {
  try {
    const value = localStorage.getItem(SAMPLES_KEY)
    return { seeded: value === 'seeded' || value === 'dismissed', dismissed: value === 'dismissed' }
  } catch {
    return { seeded: false, dismissed: false }
  }
}

function newId(): string {
  return `sat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

const SAMPLE_CHORES: readonly (readonly [string, string])[] = [
  ['sample:ds', '交上周作业'],
  ['sample:ds', '带充电器'],
  ['sample:ds', '打印讲义'],
  ['sample:lunch', '顺路取快递'],
  ['sample:lab', '预习实验步骤'],
  ['sample:lab', '借护目镜'],
  ['sample:run', '带水'],
  ['sample:run', '换跑鞋'],
  ['sample:run', '校园跑打卡'],
  ['sample:review', '写三行日记']
]

export function samplePlanets(dayStart: number): PlanetSource[] {
  const at = (h: number, m = 0): number => dayStart + (h * 60 + m) * 60_000
  return [
    { key: 'sample:ds', title: '数据结构', startAt: at(8, 30), endAt: at(10, 5), location: '教学楼 A203', sample: true },
    { key: 'sample:lunch', title: '午餐', startAt: at(12), endAt: at(12, 50), location: '二食堂', sample: true },
    { key: 'sample:lab', title: '实验课', startAt: at(14), endAt: at(16, 30), location: '实验楼 B 区', sample: true },
    { key: 'sample:run', title: '跑步', startAt: at(18), endAt: at(18, 45), location: '东操场', sample: true },
    { key: 'sample:review', title: '晚间复盘', startAt: at(21, 30), endAt: at(22), sample: true }
  ]
}

export const useNebulaStore = create<NebulaState>((set, get) => ({
  satellites: readSatellites(),
  samplesDismissed: readSampleFlag().dismissed,

  addSatellite: (title, planetKey) => {
    const satellite: Satellite = { id: newId(), title, planetKey, createdAt: Date.now() }
    const next = [...get().satellites, satellite].slice(-MAX_SATELLITES)
    writeSatellites(next)
    set({ satellites: next })
    return satellite
  },

  completeSatellite: (id) => {
    const next = get().satellites.map((item) => (item.id === id && !item.doneAt ? { ...item, doneAt: Date.now() } : item))
    writeSatellites(next)
    set({ satellites: next })
  },

  ensureSampleSatellites: () => {
    if (readSampleFlag().seeded) return
    const now = Date.now()
    const seeded = SAMPLE_CHORES.map(([planetKey, title], index) => ({
      id: `sample_${index}`,
      title,
      planetKey,
      createdAt: now,
      sample: true
    }))
    const next = [...get().satellites.filter((item) => !item.sample), ...seeded]
    writeSatellites(next)
    try {
      localStorage.setItem(SAMPLES_KEY, 'seeded')
    } catch {
      // ignore
    }
    set({ satellites: next })
  },

  dismissSamples: () => {
    const next = get().satellites.filter((item) => !item.sample)
    writeSatellites(next)
    try {
      localStorage.setItem(SAMPLES_KEY, 'dismissed')
    } catch {
      // ignore
    }
    set({ satellites: next, samplesDismissed: true })
  }
}))
