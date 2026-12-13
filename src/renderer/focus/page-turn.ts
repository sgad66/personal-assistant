type Point = { x: number; y: number }
type Brush = CanvasRenderingContext2D
const pi = Math.PI
const strips = 36

// Sample the two open positions on the painting. The near and far edges have
// different projected lengths and meet the same binding at every angle.
function profile(x: number, y: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
  return Array.from({ length: strips + 1 }, (_, i) => {
    const u = i / strips
    const v = 1 - u
    return {
      x: v ** 3 * x + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u ** 3 * x3,
      y: v ** 3 * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u ** 3 * y3
    }
  })
}

function hinge(right: Point[], left: Point[]) {
  const segments = right.slice(1).map((p, i) => {
    const dx = p.x - right[i].x
    const dy = p.y - right[i].y
    const lx = left[i + 1].x - left[i].x
    const ly = left[i + 1].y - left[i].y
    return {
      from: Math.atan2(-dy, dx), to: pi + Math.atan2(ly, -lx),
      startLength: Math.hypot(dx, dy), endLength: Math.hypot(lx, ly)
    }
  })
  return (phase: number) => {
    const amount = phase * phase * (3 - 2 * phase)
    const curl = Math.sin(pi * amount)
    const points = [right[0]]
    for (const [i, edge] of segments.entries()) {
      // Integrating tangents keeps the sheet extended as the free edge leads
      // the turn, then relaxes onto the opposite stack.
      const u = (i + .5) / strips
      const angle = edge.from + (edge.to - edge.from) * amount + curl * (u - .42) * 1.42
      const length = edge.startLength + amount * (edge.endLength - edge.startLength)
      points.push({
        x: points[i].x + length * Math.cos(angle),
        y: points[i].y - length * Math.sin(angle)
      })
    }
    return points
  }
}

function binding(nearRight: Point[], nearLeft: Point[], farRight: Point[], farLeft: Point[]) {
  return { nearRight, nearLeft, farRight, farLeft, nearEdge: hinge(nearRight, nearLeft), farEdge: hinge(farRight, farLeft) }
}

const books = {
  library: binding(
    profile(308, 835, 325, 804, 378, 825, 433, 837),
    profile(308, 835, 299, 804, 252, 819, 185, 821),
    profile(367, 804, 398, 786, 435, 800, 482, 811),
    profile(367, 804, 359, 777, 298, 792, 252, 797)
  ),
  study: binding(
    profile(322, 836, 344, 813, 420, 831, 486, 831),
    profile(322, 836, 294, 807, 211, 831, 160, 829),
    profile(346, 754, 365, 733, 418, 750, 468, 752),
    profile(346, 754, 322, 729, 245, 745, 211, 749)
  ),
  atlas: binding(
    profile(335, 835, 350, 811, 410, 829, 451, 829),
    profile(335, 835, 318, 812, 263, 829, 221, 829),
    profile(335, 761, 353, 742, 392, 758, 423, 758),
    profile(335, 761, 317, 742, 276, 758, 247, 758)
  )
}

function pageEdge(ctx: Brush, near: Point[], far: Point[], lift: number): void {
  ctx.beginPath()
  for (const p of near) ctx.lineTo(p.x, p.y)
  const a = near[strips]
  const b = far[strips]
  ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + lift * 8, b.x, b.y)
}

function outline(ctx: Brush, near: Point[], far: Point[], lift: number): void {
  pageEdge(ctx, near, far, lift)
  for (let i = strips; i >= 0; i--) ctx.lineTo(far[i].x, far[i].y)
  ctx.closePath()
}

function shadow(ctx: Brush, lift: number, phase: number, book: typeof books.library): void {
  const { nearRight, nearLeft, farRight, farLeft } = book
  ctx.save()
  outline(ctx, nearRight, farRight, 0)
  ctx.clip()
  const reach = 127 - 121 * phase + 56 * lift
  const ink = ctx.createLinearGradient(322, 807, 322 + reach, 829)
  ink.addColorStop(0, 'rgba(78,35,13,' + .68 * lift + ')')
  ink.addColorStop(.55, 'rgba(108,52,13,' + .46 * lift + ')')
  ink.addColorStop(1, 'rgba(120,64,20,0)')
  ctx.fillStyle = ink
  ctx.fillRect(302, 725, 196, 130)
  ctx.restore()

  // Contact shadow narrows as the paper settles onto the left stack.
  if (phase < .58) return
  ctx.save()
  outline(ctx, nearLeft, farLeft, 0)
  ctx.clip()
  ctx.globalAlpha = .32 * Math.sin(pi * (phase - .58) / .42)
  ctx.fillStyle = '#773611'
  ctx.translate(135 * lift, 0)
  outline(ctx, nearLeft, farLeft, 0)
  ctx.fill()
  ctx.restore()
}

// Faded letterpress rows follow the curved surface, including the foreshortened
// part of the sheet. Leave a gutter and irregular line and paragraph endings.
function drawInk(ctx: Brush, near: Point[], far: Point[]): void {
  ctx.lineWidth = 1.2
  ctx.strokeStyle = '#6e32154d'
  ctx.setLineDash([3, .9, 1.5, .6, 4, 1.7, 2, .7])
  for (let row = 0; row < 17; row++) {
    if (row === 6 || row === 13) continue
    const v = .14 + row * .044
    ctx.lineDashOffset = row * 3.4
    ctx.beginPath()
    const end = row === 5 || row === 12 ? 22 : 31 - row % 3
    for (let i = row % 7 ? 7 : 10; i <= end; i++) {
      ctx.lineTo(near[i].x + (far[i].x - near[i].x) * v, near[i].y + (far[i].y - near[i].y) * v)
    }
    ctx.stroke()
  }
  ctx.setLineDash([])
}

export function pageTurnPhase(time: number): number {
  // First turn four seconds in, then one turn every nineteen seconds.
  const phase = ((time + 15) % 19) / 4.2
  return phase < 1 ? phase : 0
}

// The hand grasps the quadratic free edge a little way in from the near
// corner. Return that exact point, including at rest on either stack.
export function drawPageTurn(ctx: Brush, at: number | { leaf: number }, id: keyof typeof books = 'library'): Point {
  const { nearRight, nearLeft, farRight, farLeft, nearEdge, farEdge } = books[id]
  const phase = typeof at === 'number' ? pageTurnPhase(at) : at.leaf
  const lift = Math.sin(pi * phase)
  const near = phase === 0 ? nearRight : phase === 1 ? nearLeft : nearEdge(phase + .018 * lift)
  const far = phase === 0 ? farRight : phase === 1 ? farLeft : farEdge(phase - .021 * lift)
  // The fingers slide towards the far corner as the hand crosses the spine.
  const v = .18 + .59 * phase * phase * (3 - 2 * phase)
  const grip = {
    x: near[strips].x * (1 - v) + far[strips].x * v,
    y: near[strips].y * (1 - v) + far[strips].y * v + 16 * lift * v * (1 - v)
  }
  if (phase === 0 || phase === 1) return grip

  ctx.save()
  shadow(ctx, lift, phase, books[id])
  // Ease between the painted paper and moving ink only while they coincide.
  ctx.globalAlpha *= Math.min(1, lift * 3.6)
  const x = (near[strips].x + far[strips].x) / 2
  const y = (near[strips].y + far[strips].y) / 2
  const shade = ctx.createLinearGradient((near[0].x + far[0].x) / 2, (near[0].y + far[0].y) / 2, x, y)
  shade.addColorStop(0, '#ddad70')
  shade.addColorStop(.23, '#f8d89d')
  shade.addColorStop(.5, '#fff1ca')
  shade.addColorStop(.74, '#ffe5b2')
  shade.addColorStop(.91, '#f3cc90')
  shade.addColorStop(1, '#fff6d3')
  outline(ctx, near, far, lift)
  ctx.fillStyle = shade
  ctx.fill()
  ctx.save()
  ctx.clip()
  drawInk(ctx, near, far)
  ctx.restore()
  ctx.lineWidth = 1.25
  ctx.strokeStyle = '#fff5d4e0'
  pageEdge(ctx, near, far, lift)
  ctx.stroke()
  ctx.restore()
  return grip
}
