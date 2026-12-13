import type { FocusScene } from './scenes'

// All coordinates in this layer are anchored to the original 1672 × 941 paintings.
// Periodic paths and the active timer's fraction are enough to reconstruct a frame.
type Brush = CanvasRenderingContext2D
const tau = Math.PI * 2

function glow(ctx: Brush, x: number, y: number, radius: number, color: string): void {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, 'transparent')
  ctx.fillStyle = light
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

function motes(ctx: Brush, t: number, stars: boolean): void {
  ctx.fillStyle = stars ? '#d9ddff' : '#ffe3a4'
  for (let i = 0; i < (stars ? 140 : 52); i++) {
    const angle = t * (.19 + i % 4 * .028) + i * 7
    const x = stars ? (i * 329 + t * (1 + i % 4)) % 1672 : 100 + (i * 337 % 600) + Math.sin(angle) * 24
    const y = (i * 137 + 941 - (t * (1 + i % 5) % 941)) % 941 + 10 * Math.cos(angle)
    ctx.globalAlpha = (.35 + .28 * Math.sin(angle)) * (x > 600 && x < 1100 ? .38 : 1)
    ctx.beginPath()
    ctx.arc(x, y, .8 + (i % 5) * .36, 0, tau)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

function turnPage(ctx: Brush, t: number): void {
  const phase = (t + 3) % 14
  if (phase > 3.2) return
  const angle = Math.PI * (.5 - .5 * Math.cos(Math.PI * phase / 3.2))
  const lift = Math.sin(angle)
  const x = 310 + Math.cos(angle) * 138
  const y = 831 - lift * 118
  ctx.globalAlpha = Math.min(1, lift * 6)
  const shade = ctx.createLinearGradient(310, 835, x, y)
  shade.addColorStop(0, '#b37542')
  shade.addColorStop(.38, '#ffe6b4')
  shade.addColorStop(1, '#fff7d9')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.moveTo(310, 838)
  ctx.quadraticCurveTo((310 + x) / 2 + 15 * lift, y - 25, x, y)
  ctx.lineTo(x + 28, y - 30)
  ctx.quadraticCurveTo((310 + x) / 2 + 45 * lift, y - 48, 338, 805)
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = 1
}

function rain(ctx: Brush, t: number, maxY: number): void {
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#d4eeff'
  for (let i = 0; i < 84; i++) {
    const phase = (i * .61 + t * (.08 + (i % 7) * .018)) % 1
    const y = maxY * phase
    const x = (i * 217 % 409) + 3 * Math.sin(y / 54 + i)
    ctx.globalAlpha = Math.sin(phase * Math.PI) * (.18 + .06 * (i % 5))
    ctx.lineWidth = 1 + i % 3 * .65
    ctx.beginPath()
    ctx.moveTo(x + 1, y - 4 - i % 15)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function scrollCode(ctx: Brush, t: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(1399, 378, 213, 183)
  ctx.clip()
  ctx.fillStyle = '#101e32'
  ctx.fillRect(1399, 378, 213, 183)
  const syntax = ['#b271b0', '#d29d55', '#53b2b8', '#85a4bf']
  for (let i = 0; i < 22; i++) {
    const y = 378 + i * 9 - t * 3 % 9
    const row = i + Math.floor(t * 3 / 9)
    if (row % 7 === 6) continue
    const x = 1404 + (row % 4) * 10
    for (let j = 0; j < 1 + row % 4; j++) {
      ctx.fillStyle = syntax[(row + j) % 4]
      ctx.fillRect(x + j * 36, y, 14 + (13 * row + j * 7) % 19, 2.5)
    }
  }
  ctx.restore()
}

function steam(ctx: Brush, t: number): void {
  const haze = ctx.createLinearGradient(0, 600, 0, 437)
  haze.addColorStop(0, '#fff0cb42')
  haze.addColorStop(1, '#ffe3ca00')
  ctx.strokeStyle = haze
  for (let i = 0; i < 6; i++) {
    ctx.beginPath()
    for (let j = 0; j < 40; j++) {
      ctx.lineTo(1292 + i * 8 + Math.sin(t * 1.2 - j * .32 + i) * (4 + j * .54), 596 - j * 4)
    }
    ctx.lineWidth = 2 + (i % 3)
    ctx.stroke()
  }
}

function study(ctx: Brush, t: number, progress: number): void {
  // The shadow moves across the desk while notes travel from the left page to the right.
  ctx.fillStyle = '#30262524'
  for (let i = 0; i < 19; i++) {
    const sway = Math.sin(t * .92 + i * 1.7)
    const x = i * 123 % 500 + 164 * progress + sway * 6
    ctx.beginPath()
    ctx.ellipse(x, 721 + i * 127 % 86, 35, 6, .35 + sway * .11, 0, tau)
    ctx.fill()
    ctx.fillStyle = '#edbb4d95'
    ctx.beginPath()
    ctx.ellipse(110 + i * 29 % 258 + sway * 5, 40 + i * 97 % 240, 11, 5, i + sway * .4, 0, tau)
    ctx.fill()
    ctx.fillStyle = '#30262524'
  }
  ctx.strokeStyle = '#62402e9c'
  ctx.lineWidth = 1.7
  for (let row = 0; row < Math.floor(20 * progress); row++) {
    const n = row % 10
    const left = row < 10
    const x = left ? 886 + n * 2 : 1178 + n * 9
    const y = (left ? 740 : 717) + n * 12
    ctx.beginPath()
    for (let j = 0; j < 90 + (row * 27 % 57); j++) {
      const u = j / 146
      const line = (left ? -28 : 6) * u + 3 * Math.sin(u * tau)
      const stroke = Math.sin(j * 1.2 + row) * Math.cos(j * .2) * 2.8
      ctx.lineTo(x + j * (left ? 1.63 : 1.23), y + line + stroke)
    }
    ctx.stroke()
  }
}

function sunrise(ctx: Brush, t: number, progress: number): void {
  // A growing halo joins the crest of the ridge to the rising sun.
  const y = 444 - progress * 47
  glow(ctx, 277, 438, 122, '#ffcd52ef')
  glow(ctx, 277, y, 170, '#fff596ad')
  ctx.fillStyle = '#fffedf'
  ctx.beginPath()
  ctx.arc(277, y, 20, 0, tau)
  ctx.fill()
  ctx.lineWidth = 2.6
  for (let i = 0; i < 94; i++) {
    const x = i % 2 ? 1030 + (113 * i) % 217 : 1450 + (i * 53 % 235)
    const y0 = 938 - (i % 2 ? 24 : 80) - i * 43 % 82
    ctx.strokeStyle = i % 3 ? '#a8ab43b0' : '#ecb74fc2'
    ctx.beginPath()
    ctx.moveTo(x, y0)
    ctx.quadraticCurveTo(x, y0 - 19, x + 13 + Math.sin(t * 1.4 + x / 173) * 9, y0 - 17 - i % 21)
    ctx.stroke()
  }
}

function curtain(ctx: Brush, t: number): void {
  // A translucent second fold next to the painted curtain.
  const sway = 27 * Math.sin(t * .69)
  const fold = ctx.createLinearGradient(16, 0, 226, 0)
  fold.addColorStop(0, '#fff6e3aa')
  fold.addColorStop(.55, '#ffecca36')
  fold.addColorStop(.85, '#fffae9a1')
  fold.addColorStop(1, '#fff6e338')
  ctx.fillStyle = fold
  ctx.beginPath()
  ctx.moveTo(180, 0)
  ctx.bezierCurveTo(158, 238, 10 + sway, 347, 95, 471)
  ctx.bezierCurveTo(133, 527, 245 + sway, 626, 290 + sway, 711)
  ctx.quadraticCurveTo(223 + sway, 764, 130, 760)
  ctx.bezierCurveTo(236 + sway, 626, -25, 468, 45, 292)
  ctx.lineTo(123, 0)
  ctx.fill()
}

export function drawScene(ctx: Brush, scene: FocusScene, t: number, progress: number, nebula: boolean): void {
  ctx.setTransform(ctx.canvas.width / 1672, 0, 0, ctx.canvas.height / 941, 0, 0)
  ctx.clearRect(0, 0, 1672, 941)
  const night = scene === 'code' || scene === 'cafe'
  if (night) {
    rain(ctx, t, scene === 'code' ? 705 : 560)
    if (scene === 'code') scrollCode(ctx, t)
    else steam(ctx, t)
    glow(ctx, scene === 'code' ? 1200 : 1385, scene === 'code' ? 415 : 160,
      125 + progress * 200, 'rgba(255,184,84,' + (.13 + progress * .28) + ')')
  } else {
    if (scene === 'library') turnPage(ctx, t)
    if (scene === 'study') study(ctx, t, progress)
    if (scene === 'trail') sunrise(ctx, t, progress)
    if (scene === 'studio') curtain(ctx, t)
    glow(ctx, 160 + 475 * progress, 440 + progress * 325,
      460 + progress * 300, 'rgba(255,192,96,' + (.09 + .38 * progress) + ')')
    if (!nebula) motes(ctx, t, false)
  }
  if (nebula) motes(ctx, t, true)
}
