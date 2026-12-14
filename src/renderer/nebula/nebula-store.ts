import { create } from 'zustand'
import { classifyCategory, type PlanetCategory, type PlanetSource } from './orbit-math'

export interface Satellite {
  readonly id: string
  readonly title: string
  /** Planet (event id, or `sample:*`) this chore orbits. Re-anchored if that planet is gone. */
  readonly planetKey: string
  readonly createdAt: number
  readonly doneAt?: number
  readonly sample?: boolean
}

export interface Asteroid {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly doneAt?: number
  readonly estimatedMinutes?: number
  readonly category?: PlanetCategory
  readonly sample?: boolean
}

interface NebulaState {
  satellites: readonly Satellite[]
  asteroids: readonly Asteroid[]
  categoryOverrides: Readonly<Record<string, PlanetCategory>>
  samplesDismissed: boolean
  addSatellite: (title: string, planetKey: string) => Satellite
  completeSatellite: (id: string) => void
  removeSatellite: (id: string) => void
  reassignSatellite: (id: string, planetKey: string) => void
  addAsteroid: (title: string, opts?: { estimatedMinutes?: number; category?: PlanetCategory }) => Asteroid
  updateAsteroid: (id: string, patch: { estimatedMinutes?: number; category?: PlanetCategory }) => void
  completeAsteroid: (id: string) => void
  restoreAsteroid: (id: string) => void
  removeAsteroid: (id: string) => void
  convertAsteroidToSatellite: (asteroidId: string, planetKey: string) => Satellite | null
  setCategoryOverride: (eventKey: string, category: PlanetCategory) => void
  ensureSampleSatellites: () => void
  dismissSamples: () => void
}

const STORAGE_KEY = 'pa-nebula-satellites-v1'
const ASTEROIDS_KEY = 'pa-nebula-asteroids-v1'
const CATEGORIES_KEY = 'pa-nebula-categories-v1'
const SAMPLES_KEY = 'pa-nebula-samples-v2'
// Keep the working set bounded without expiring completed stars or duplicating their data.
function limitOpen<T extends Satellite | Asteroid>(items: T[]): T[] {
  let remaining = 120
  return items.reverse().filter(item => item.doneAt !== undefined || remaining-- > 0).reverse()
}

export function clearCompletedStars(): void {
  const state = useNebulaStore.getState()
  const satellites = state.satellites.filter(item => item.doneAt === undefined)
  const asteroids = state.asteroids.filter(item => item.doneAt === undefined)
  writeSatellites(satellites)
  writeAsteroids(asteroids)
  useNebulaStore.setState({ satellites, asteroids })
}
const VALID_CATEGORIES = new Set<PlanetCategory>(['work', 'study', 'life', 'play', 'other'])

function readSatellites(): Satellite[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return limitOpen(parsed
      .filter(
        (item): item is Satellite =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Satellite).id === 'string' &&
          typeof (item as Satellite).title === 'string' &&
          typeof (item as Satellite).planetKey === 'string' &&
          typeof (item as Satellite).createdAt === 'number' &&
          (item.doneAt === undefined || Number.isFinite(item.doneAt))
      ))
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

function readAsteroids(): Asteroid[] {
  try {
    const raw = localStorage.getItem(ASTEROIDS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return limitOpen(parsed
      .filter(
        (item): item is Asteroid =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Asteroid).id === 'string' &&
          typeof (item as Asteroid).title === 'string' &&
          typeof (item as Asteroid).createdAt === 'number' &&
          (item.doneAt === undefined || Number.isFinite(item.doneAt))
      ))
  } catch {
    return []
  }
}

function writeAsteroids(asteroids: readonly Asteroid[]): void {
  try {
    localStorage.setItem(ASTEROIDS_KEY, JSON.stringify(asteroids))
  } catch {
    // ignore
  }
}

function readCategoryOverrides(): Record<string, PlanetCategory> {
  try {
    const raw = localStorage.getItem(CATEGORIES_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, PlanetCategory> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && VALID_CATEGORIES.has(v as PlanetCategory)) {
        out[k] = v as PlanetCategory
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeCategoryOverrides(overrides: Readonly<Record<string, PlanetCategory>>): void {
  try {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(overrides))
  } catch {
    // ignore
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

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

const SAMPLE_CHORES: readonly (readonly [string, string])[] = [
  ['sample:ds', '交上周作业'],
  ['sample:ds', '带充电器'],
  ['sample:ds', '打印讲义'],
  ['sample:work', '同步需求进度'],
  ['sample:work', '准备演示稿'],
  ['sample:lab', '预习实验步骤'],
  ['sample:run', '带水'],
  ['sample:run', '换跑鞋'],
  ['sample:play', '提前更新补丁'],
  ['sample:play', '领体力'],
  ['sample:review', '整理今日笔记'],
  ['sample:review', '写三行日记']
]

const SAMPLE_ASTEROIDS: readonly { title: string; minutes: number; category: PlanetCategory }[] = [
  { title: '取楼下快递', minutes: 15, category: 'life' },
  { title: '喝够 8 杯水', minutes: 10, category: 'life' },
  { title: '回复群里消息', minutes: 15, category: 'work' },
  { title: '背 20 个单词', minutes: 25, category: 'study' }
]

export function samplePlanets(dayStart: number): PlanetSource[] {
  const at = (h: number, m = 0): number => dayStart + (h * 60 + m) * 60_000
  return [
    {
      key: 'sample:ds',
      title: '数据结构课',
      startAt: at(8, 30),
      endAt: at(10, 5),
      location: '教学楼 A203',
      category: 'study',
      isRecurring: true,
      sample: true
    },
    {
      key: 'sample:work',
      title: '项目周会评审',
      startAt: at(11),
      endAt: at(12),
      location: '会议室 302',
      category: 'work',
      isRecurring: true,
      sample: true
    },
    {
      key: 'sample:lab',
      title: '系统实验课',
      startAt: at(14),
      endAt: at(16, 15),
      location: '实验楼 B 区',
      category: 'study',
      linkedGoalTitle: '本学期实验满分',
      sample: true
    },
    {
      key: 'sample:run',
      title: '傍晚跑步',
      startAt: at(18),
      endAt: at(18, 45),
      location: '东操场',
      category: 'life',
      sample: true
    },
    {
      key: 'sample:play',
      title: '打绝区零',
      startAt: at(21),
      endAt: at(21, 45),
      category: 'play',
      sample: true
    },
    {
      key: 'sample:review',
      title: '睡前阅读复盘',
      startAt: at(23, 15),
      endAt: at(23, 45),
      category: 'study',
      linkedGoalTitle: '每天阅读 30 分钟',
      sample: true
    }
  ]
}

export function createDemoSandbox(dayStart: number): {
  planets: PlanetSource[]
  satellites: Satellite[]
  asteroids: Asteroid[]
} {
  const now = Date.now()
  return {
    planets: samplePlanets(dayStart),
    satellites: SAMPLE_CHORES.map(([planetKey, title], index) => ({
      id: `demo_sat_${index}`,
      title,
      planetKey,
      createdAt: now,
      sample: true
    })),
    asteroids: SAMPLE_ASTEROIDS.map((item, index) => ({
      id: `demo_ast_${index}`,
      title: item.title,
      estimatedMinutes: item.minutes,
      category: item.category,
      createdAt: now,
      sample: true
    }))
  }
}

export const useNebulaStore = create<NebulaState>((set, get) => ({
  satellites: readSatellites(),
  asteroids: readAsteroids(),
  categoryOverrides: readCategoryOverrides(),
  samplesDismissed: readSampleFlag().dismissed,

  addSatellite: (title, planetKey) => {
    const satellite: Satellite = { id: newId('sat'), title, planetKey, createdAt: Date.now() }
    const next = limitOpen([...get().satellites, satellite])
    writeSatellites(next)
    set({ satellites: next })
    return satellite
  },

  completeSatellite: (id) => {
    const next = get().satellites.map((item) => (item.id === id && !item.doneAt ? { ...item, doneAt: Date.now() } : item))
    writeSatellites(next)
    set({ satellites: next })
  },

  removeSatellite: (id) => {
    const next = get().satellites.filter((item) => item.id !== id)
    writeSatellites(next)
    set({ satellites: next })
  },

  reassignSatellite: (id, planetKey) => {
    const next = get().satellites.map((item) => (item.id === id ? { ...item, planetKey } : item))
    writeSatellites(next)
    set({ satellites: next })
  },

  addAsteroid: (title, opts) => {
    const category = opts?.category ?? classifyCategory(title)
    const asteroid: Asteroid = {
      id: newId('ast'),
      title,
      createdAt: Date.now(),
      category,
      ...(opts?.estimatedMinutes !== undefined ? { estimatedMinutes: opts.estimatedMinutes } : {})
    }
    const next = limitOpen([...get().asteroids, asteroid])
    writeAsteroids(next)
    set({ asteroids: next })
    return asteroid
  },

  updateAsteroid: (id, patch) => {
    const next = get().asteroids.map((item) => {
      if (item.id !== id) return item
      return {
        ...item,
        ...(patch.estimatedMinutes !== undefined ? { estimatedMinutes: patch.estimatedMinutes } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {})
      }
    })
    writeAsteroids(next)
    set({ asteroids: next })
  },

  completeAsteroid: (id) => {
    const next = get().asteroids.map((item) => (item.id === id && !item.doneAt ? { ...item, doneAt: Date.now() } : item))
    writeAsteroids(next)
    set({ asteroids: next })
  },

  restoreAsteroid: (id) => {
    const next = get().asteroids.map((item) => {
      if (item.id !== id) return item
      const { doneAt: _ignored, ...rest } = item
      return rest
    })
    writeAsteroids(next)
    set({ asteroids: next })
  },

  removeAsteroid: (id) => {
    const next = get().asteroids.filter((item) => item.id !== id)
    writeAsteroids(next)
    set({ asteroids: next })
  },

  convertAsteroidToSatellite: (asteroidId, planetKey) => {
    const found = get().asteroids.find((item) => item.id === asteroidId && !item.doneAt)
    if (!found) return null
    const nextAsteroids = get().asteroids.filter((item) => item.id !== asteroidId)
    const satellite: Satellite = { id: newId('sat'), title: found.title, planetKey, createdAt: Date.now() }
    const nextSats = limitOpen([...get().satellites, satellite])
    writeAsteroids(nextAsteroids)
    writeSatellites(nextSats)
    set({ asteroids: nextAsteroids, satellites: nextSats })
    return satellite
  },

  setCategoryOverride: (eventKey, category) => {
    const next = { ...get().categoryOverrides, [eventKey]: category }
    writeCategoryOverrides(next)
    set({ categoryOverrides: next })
  },

  ensureSampleSatellites: () => {
    const flag = readSampleFlag()
    if (flag.dismissed) return
    const hasSampleSats = get().satellites.some((item) => item.sample)
    const hasSampleAsts = get().asteroids.some((item) => item.sample)
    if (flag.seeded && hasSampleSats && hasSampleAsts) return

    const now = Date.now()
    const nextSats = hasSampleSats
      ? get().satellites
      : [
          ...get().satellites.filter((item) => !item.sample),
          ...SAMPLE_CHORES.map(([planetKey, title], index) => ({
            id: `sample_${index}`,
            title,
            planetKey,
            createdAt: now,
            sample: true
          }))
        ]
    const nextAsts = hasSampleAsts
      ? get().asteroids
      : [
          ...get().asteroids.filter((item) => !item.sample),
          ...SAMPLE_ASTEROIDS.map((item, index) => ({
            id: `sample_ast_${index}`,
            title: item.title,
            estimatedMinutes: item.minutes,
            category: item.category,
            createdAt: now,
            sample: true
          }))
        ]
    writeSatellites(nextSats)
    writeAsteroids(nextAsts)
    try {
      localStorage.setItem(SAMPLES_KEY, 'seeded')
    } catch {
      // ignore
    }
    set({ satellites: nextSats, asteroids: nextAsts })
  },

  dismissSamples: () => {
    const nextSats = get().satellites.filter((item) => !item.sample)
    const nextAsts = get().asteroids.filter((item) => !item.sample)
    writeSatellites(nextSats)
    writeAsteroids(nextAsts)
    try {
      localStorage.setItem(SAMPLES_KEY, 'dismissed')
    } catch {
      // ignore
    }
    set({ satellites: nextSats, asteroids: nextAsts, samplesDismissed: true })
  }
}))
