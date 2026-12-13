// Roots are in trail.webp coordinates. The openings between clumps are the
// footpath, boulders and foreground flowers, including the left portrait crop.
// Each tuple gives the root, blade length, prevailing lean and light exposure.
const clumps = [
  [56, 952, 80, -.18, 0], [189, 950, 57, .43, 0], [313, 946, 65, .16, 1],
  [354, 949, 89, .48, 2], [415, 959, 71, .68, 1], [631, 951, 58, -.38, 0],
  [706, 955, 74, .14, 0], [894, 926, 66, .22, 1], [937, 912, 48, .36, 0],
  [1065, 856, 67, -.49, 1], [1113, 846, 104, .13, 2], [1151, 816, 86, .51, 2],
  [1176, 829, 63, .36, 0], [1261, 764, 48, .39, 2], [1337, 724, 42, .32, 1],
  [1333, 608, 36, .52, 2], [1564, 637, 39, .42, 2], [1592, 611, 41, .17, 2],
  [1462, 873, 28, .25, 1], [1552, 847, 34, -.24, 1], [1668, 853, 53, -.14, 0]
] as const

const light = [
  ['#143e35', '#3d6739', '#82924c'],
  ['#284e31', '#809139', '#e5b94e'],
  ['#38532e', '#c5a43a', '#ffdb6e']
]

// A gust travels across the slope. The low-frequency envelope creates lulls.
function wind(t: number, x: number, y: number): number {
  const phase = t * 1.52 - x * .012 + y * .008
  return (.095 + .055 * Math.cos(t * .57 - x * .007)) * Math.sin(phase)
    + .033 * Math.sin(phase * 1.76 + y * .04)
}

// Taller seed heads nestled among the painted stalks, root then tip.
const stems = [
  [211, 852, 261, 737], [350, 926, 400, 823], [1120, 812, 1084, 709],
  [1134, 799, 1194, 681], [1170, 785, 1232, 710], [1326, 598, 1353, 548],
  [1566, 624, 1598, 566]
] as const

export function drawTrailGrass(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save()
  const alpha = ctx.globalAlpha
  for (const [x, y, length, lean, exposure] of clumps) {
    const [base, green, tip] = light[exposure]
    const paint = ctx.createLinearGradient(x, y, x, y - length)
    paint.addColorStop(0, base + '00')
    paint.addColorStop(.38, base)
    paint.addColorStop(.72, green)
    paint.addColorStop(1, tip)
    ctx.fillStyle = paint
    const gust = wind(t, x, y)
    for (let i = 0; i < 11; i++) {
      const seed = i * 2.4 + x
      const fan = Math.sin(seed) * .78
      const root = x + length * (fan * .14 + Math.cos(seed * 5) * .08)
      const size = length * (.82 + .19 * Math.cos(seed * 3))
      const bend = lean + fan + gust + .035 * Math.sin(t * 2.5 + seed)
      const dx = size * Math.sin(bend)
      const dy = size * Math.cos(bend * .88)
      const width = size * (.044 + .021 * Math.cos(seed * 4))
      const arch = size * (.84 + .14 * Math.sin(seed * 7))
      ctx.globalAlpha = alpha * (.65 + .24 * Math.sin(seed * 8))
      ctx.beginPath()
      ctx.moveTo(root, y)
      ctx.quadraticCurveTo(root + dx * .29 - width, y - arch, root + dx, y - dy)
      ctx.quadraticCurveTo(root + dx * .29 + width, y - arch, root + width * .6, y)
      ctx.fill()
    }
  }

  for (const [x, y, tipX, tipY] of stems) {
    const sway = wind(t, x, y)
    const dx = tipX - x + (y - tipY) * sway
    const h = y - tipY - (tipX - x) * sway
    const paint = ctx.createLinearGradient(x, y, x, y - h)
    paint.addColorStop(0, '#79712a00')
    paint.addColorStop(.56, '#dfaa42')
    paint.addColorStop(1, '#f7c46d')
    ctx.globalAlpha = alpha * .78
    ctx.strokeStyle = ctx.fillStyle = paint
    ctx.lineWidth = h * .012
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + .3 * dx, y - .8 * h, x + dx, y - h)
    ctx.stroke()
    // Place each grain at a point on the bent stem, facing along its tangent.
    for (let i = 0; i < 8; i++) {
      const u = .7 + .041 * i + .01 * Math.sin(i + x)
      const px = x + dx * u * (.6 + .4 * u)
      const py = y - h * u * (1.6 - .6 * u)
      const angle = Math.atan2(-h * (1.6 - 1.2 * u), dx * (.6 + .8 * u)) + (i % 2 ? .45 : -.55) * (1.35 - i * .13)
      const r = h * (.033 + .009 * Math.cos(x + i))
      ctx.beginPath()
      ctx.ellipse(px + r * Math.cos(angle), py + r * Math.sin(angle), r, r * .27, angle, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  ctx.restore()
}
