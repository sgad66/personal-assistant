import { describe, expect, it } from 'vitest'
import { ratingFor, type Achievement } from '@renderer/profile/achievements'
import { formationAt, morphMesh, seedPhase } from '@renderer/profile/morph'
import { stride } from '@renderer/profile/mesh'
import { cameraMove, layersOf, strataMesh, viewpoint } from '@renderer/profile/strata'

function data(n: number): Achievement[] {
  return Array.from({length:n}, (_, i) => {
    const job = { id: String(i), title: '完成课题', at: new Date(2026, 0, 1 + Math.floor(i/3)).getTime(),
      minutes: [8,50,130][i%3], source: i%10 === 0 ? '目标' as const : '待办' as const }
    return { ...job, ...ratingFor(job) }
  })
}

describe('按记录生成三维造物和地层', () => {
  it('银核先从小长大，再按记录顺序向外展开，时间轴定位与回放一致', () => {
    const start = formationAt(0), middle = formationAt(seedPhase / 2), full = formationAt(seedPhase)
    expect(start.nucleus).toBeGreaterThan(0)
    expect(start.nucleus).toBeLessThan(middle.nucleus)
    expect(middle.nucleus).toBeLessThan(full.nucleus)
    expect(full.progress).toBe(0)
    expect(full.expansion).toBeLessThan(.25)
    const half = formationAt(seedPhase + (1 - seedPhase) / 2)
    expect(half.progress).toBeCloseTo(.5)
    expect(half.expansion).toBeGreaterThan(full.expansion)
    expect(half.expansion).toBeLessThan(1)
    expect(formationAt(1)).toEqual({ nucleus: 1.1, expansion: 1, progress: 1 })
  })

  it('开场、重启与切换模式后所有记录都有对应结构，个人输入决定形态', () => {
    const rows = data(9)
    const solid = morphMesh(rows, '实体', [])
    const expanded = morphMesh(rows, '解剖', [])
    expect(solid.anchors).toHaveLength(rows.length)
    expect(expanded.anchors).not.toEqual(solid.anchors)
    expect(solid.anchors).toEqual(morphMesh(rows, '实体', []).anchors)
    expect(morphMesh([{ ...rows[0], id:'other' }, ...rows.slice(1)], '实体', []).anchors).not.toEqual(solid.anchors)
    expect(morphMesh(rows, '实体', [{ id:'pending' }]).anchors).toEqual(solid.anchors)
    expect(solid.vertices.every(Number.isFinite)).toBe(true)
  })

  it('长历史不会被截断，剖切按天归组，缺时间的记录单独归组', () => {
    const rows = data(450)
    rows[0] = { ...rows[0], at: undefined }
    expect(layersOf(rows)).toHaveLength(151)
    expect(layersOf(rows).slice(0,2)).toEqual([
      { date: '时间未记录', start: 0, end: 1 }, { date: '2026.01.01', start: 1, end: 3 }
    ])
    const land = strataMesh(rows)
    expect(land.anchors).toHaveLength(450)
    expect(land.vertices.every(Number.isFinite)).toBe(true)
    expect(morphMesh(rows, '时间', []).anchors).toHaveLength(450)
  })

  it('难度影响同一条记录的地形高度', () => {
    const [one] = data(1)
    const height = (item: Achievement) => strataMesh([item]).anchors[0][1]
    expect(height({ ...one, level:'挑战' })).toBeGreaterThan(height({ ...one, level:'轻松' }))
  })

  it('沿时间轴来回移动时，后起的山峰保留先前的沉积并且可以点回原记录', () => {
    // Same seed positions both deposits on precisely the same cells.
    const [, item] = data(2)
    const mesh = strataMesh([{ ...item, level: '轻松' }, { ...item, level: '挑战' }])
    const vertices = new Float32Array(mesh.vertices)
    const surface = mesh.terrain!
    let peak = -1
    for (let p = 0; p < surface.vertexCount * stride; p += stride) {
      if (vertices[p + 6] === 1 && (peak < 0 || vertices[p + 1] > vertices[peak + 1])) peak = p
    }
    expect(peak).toBeGreaterThan(0)
    const end = vertices[peak + 1]
    surface.update(1, vertices)
    expect(vertices[peak + 6]).toBe(0)
    const first = vertices[peak + 1]
    expect(first).toBeGreaterThan(0)
    surface.update(0, vertices)
    expect(vertices[peak + 1]).toBeCloseTo(0)
    expect(vertices[peak + 6]).toBe(-1)
    surface.update(1.5, vertices)
    expect(vertices[peak + 1]).toBeGreaterThan(first)
    expect(vertices[peak + 1]).toBeLessThan(end)
    surface.update(2, vertices)
    expect(vertices[peak + 6]).toBe(1)
    expect(vertices[peak + 1]).toBeCloseTo(end)
  })

  it('从当前角度沿短弧转向侧面，中途切俯视时接续当前角度和切面', () => {
    const from = { ...viewpoint('地貌'), yaw: Math.PI * 4 + .9 }
    const side = viewpoint('剖切')
    const move = cameraMove(from, side, 1)
    expect(move.sample()).toMatchObject(from)
    move.elapsed = 410
    const halfway = move.sample()
    expect(halfway.yaw).toBeCloseTo(from.yaw - .41)
    expect(halfway.pitch).toBeGreaterThan(side.pitch)
    expect(halfway.pitch).toBeLessThan(from.pitch)
    expect(halfway.cut).toBeCloseTo(.5)
    const back = cameraMove(halfway, viewpoint('俯视'), 1)
    expect(back.sample()).toMatchObject({ yaw: halfway.yaw, pitch: halfway.pitch, cut: halfway.cut })
    back.elapsed = 1000
    expect(back.sample().cut).toBe(0)
    expect(back.sample().pitch).toBeCloseTo(Math.PI / 2)
  })

  it('剖面连续后移并与地表相接，反向切回后地形和点选数据复原', () => {
    const rows = data(9)
    const mesh = strataMesh(rows)
    const vertices = new Float32Array(mesh.vertices)
    const surface = mesh.terrain!
    const width = Math.sqrt(surface.vertexCount)
    const x = Math.floor(width / 2)
    const edge = (x * width + width - 1) * stride
    const bands = layersOf(rows).length
    const front = (surface.vertexCount + (2 * width + x + 1) * (bands + 1) - 1) * stride
    const initial = vertices[edge + 2]
    surface.update(4.5, vertices, .5)
    expect(vertices[front + 1]).toBeCloseTo(vertices[edge + 1])
    expect(vertices[front - bands * stride + 1]).toBeCloseTo(mesh.vertices[front - bands * stride + 1] / 2)
    surface.update(9, vertices, .5)
    const middle = vertices[edge + 2]
    expect(middle).toBeLessThan(initial)
    expect(vertices[front + 2]).toBeCloseTo(middle)
    expect(vertices[front + 1]).toBeCloseTo(vertices[edge + 1])
    surface.update(9, vertices, 1)
    expect(vertices[edge + 2]).toBeLessThan(middle)
    surface.update(9, vertices, 0)
    expect(vertices.every((v, i) => Math.abs(v - mesh.vertices[i]) < 1e-6)).toBe(true)
  })
})
