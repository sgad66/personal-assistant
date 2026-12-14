import type { OpenGoal } from '@shared/ipc-contracts'
import type { Achievement, Rating } from '../achievements'
import { seed, tau } from '../mesh'

export const types = ['微光', '晶核', '星体', '奇点', '胚星'] as const
export type StarType = typeof types[number]
export const guide: Record<StarType, [string, string, string]> = {
  微光: ['日常事项', '轻松完成的小事化作微光，点点积累成星尘。', '#86ceff'],
  晶核: ['普通任务', '投入的小事和普通大事凝成晶核，随呼吸闪烁。', '#66ece8'],
  星体: ['高难度任务', '挑战任务或完成的目标拥有自己的轨道和粒子环。', '#d5a0ff'],
  奇点: ['人生里程碑', '难度为「挑战」、分类为「突破」的成就会扭曲星光，激起涟漪。', '#ffbb63'],
  胚星: ['未完成目标', '进行中和暂停的目标随进度凝实。完成后才计入统计。', '#76baff']
}

export function starType({ kind, level, category }: Rating): StarType {
  if (level === '挑战' && category === '突破') return '奇点'
  if (kind === '目标' || level === '挑战') return '星体'
  return kind === '小事' && level === '轻松' ? '微光' : '晶核'
}

export interface Star {
  id: string
  title: string
  type: StarType
  progress: number
  // Only completions occupy a position on the time ruler.
  index: number | null
  phase: number
  x: number
  y: number
  orbit: number
}

export function chart(rows: readonly Achievement[], pending: readonly OpenGoal[]): Star[] {
  const stars: Star[] = []
  function add(id: string, title: string, type: StarType, index: number | null, progress: number) {
    stars.push({ id, title, type, index, progress, phase: seed(id) * tau, x: 0, y: 0, orbit: 0 })
  }
  rows.forEach((r, i) => add(r.id, r.title, starType(r), i, 100))
  pending.forEach(g => add('goal:' + g.id, g.title, '胚星', null, Math.max(0, Math.min(100, g.progress || 0))))

  // Place the most significant body at the focus. Keep drawing order independent of playback.
  const weight = { 微光: 0, 晶核: 1, 胚星: 2, 星体: 3, 奇点: 4 }
  const ordered = stars.slice().reverse().sort((a, b) => weight[b.type] - weight[a.type])
  const large = ordered.filter(s => s.type !== '微光').length
  const count = stars.length
  const clearance = { 微光: .035, 晶核: .058, 星体: .098, 奇点: .113, 胚星: .071 }
  const density = Math.min(1, Math.sqrt(22 / Math.max(1, large)))
  for (let i = 1; i < count; i++) {
    const star = ordered[i]
    // A golden-angle spiral leaves space between adjacent orbits. Distribute faint stars
    // between the major bodies, so a long history doesn't squeeze the planets together.
    const major = i < large
    const f = major ? i / large : (i - Math.max(0, large - 1)) / (count - Math.max(0, large - 1))
    let angle = i * 2.399963 + .23 + .1 * Math.sin(star.phase)
    const r = major ? .29 + .63 * Math.sqrt(f) : .28 + .71 * Math.sqrt(f)
    // Rotate crowded orbits to the nearest clear angle. Bound the packing work even
    // for long histories. Zoom and keyboard selection can separate the dense dust.
    if (i < 160) {
      let best = -Infinity
      for (let k = 0; k < 18; k++) {
        const trial = i * 2.399963 + .23 + .1 * Math.sin(star.phase) + k * (k % 2 ? -.19 : .19)
        const x = r * Math.cos(trial), y = r * Math.sin(trial)
        let margin = Infinity
        for (let j = 0; j < i; j++) {
          const placed = ordered[j]
          const dx = x - placed.x, dy = y - placed.y - .24 * dx
          const reach = j ? clearance[placed.type] * density : .162
          margin = Math.min(margin, Math.hypot(dx * .78, dy * .46) - reach)
        }
        if (margin > best) { best = margin; angle = trial }
        if (best > clearance[star.type] * density + .026) break
      }
    }
    star.orbit = r
    star.x = r * Math.cos(angle)
    star.y = r * Math.sin(angle)
  }
  return stars
}

export function visibleAt(s: Star, count: number) {
  return s.index === null || s.index < count
}
