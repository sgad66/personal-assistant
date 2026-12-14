import type { SkyMode } from '../../pixel/sky-math'
import type { Season, Weather } from './world'

export type Brush = CanvasRenderingContext2D
export interface Climate { season: Season; weather: Weather; light: SkyMode }
export const grass = {
  春季: ['#236461','#388b69','#65b96c','#a1dd74','#c0e983','#f7ffac'],
  夏季: ['#174959','#177664','#32a668','#75ce57','#96e568','#daf593'],
  秋季: ['#703751','#a95b46','#d98942','#f3b84d','#ffce61','#ffef99'],
  冬季: ['#385782','#457fb0','#75acd0','#bbdef1','#d6effc','#fffef3']
}
const skies = {
  day: ['#3686ef','#68c6ff','#c0f3ff','#fffcd4','#5bd4ea','#2071bc','#96cde4','#568baf','#306592'],
  dusk: ['#514697','#c669ac','#ff9b80','#ffe89b','#ffa381','#644a9c','#c27190','#894880','#503774'],
  night: ['#101340','#29388e','#615abd','#f59ac0','#8061cb','#14265e','#7155ae','#443f91','#242c68']
}

// All geometry is rasterized into integer scan lines, including the soft edges
// of the clouds and the irregular shoreline. No antialiased vector outlines.
export function box(c: Brush, color: string, x: number, y: number, w = 1, h = 1) {
  c.fillStyle = color
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}
export function oval(c: Brush, color: string, x: number, y: number, rx: number, ry: number) {
  ry = Math.max(1, Math.round(ry))
  for (let j = -ry; j <= ry; j++) {
    const span = Math.round(rx * Math.sqrt(1 - (j / (ry + .35)) ** 2))
    box(c, color, x - span, y + j, span * 2 + 1)
  }
}
export function sparkle(c: Brush, x: number, y: number, color: string, arm = 1) {
  box(c, color, x - arm, y, 2 * arm + 1)
  box(c, color, x, y - arm, 1, arm * 2 + 1)
  box(c, '#fffde9', x, y)
}
export function random(seed: number) {
  let n = Math.floor(seed * 65536) + 29
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}
export function pine(c: Brush, x: number, y: number, height: number, snow: boolean, silhouette?: string) {
  box(c, silhouette ?? '#483447', x - 1, y - height * .4, 2, height * .4)
  for (let i = 3; i >= 0; i--) {
    const h = Math.round(height * (.29 + i * .044))
    const top = y - height + i * height * .16
    for (let j = 0; j < h; j++) {
      const w = Math.floor(j * .52)
      box(c, silhouette ?? '#153652', x - w, top + j, w * 2 + 1)
      if (silhouette) continue
      box(c, '#21716a', x - w, top + j, w + 1)
      if (j < h - 2) box(c, snow ? '#a5d3eb' : '#36a879', x - w, top + j, 1 + w * 1.5)
      if (j < h * .72) box(c, snow ? '#f0ffff' : '#93dd74', x - w, top + j, w + 1)
    }
  }
}

function sky(c: Brush, width: number, height: number, { light, weather }: Climate) {
  const rand = random(.299)
  const p = skies[light], night = light === 'night', left = 192 - width / 2, top = 104 - height / 2
  const hazy = weather !== '晴朗'
  const gradient = c.createLinearGradient(0, top, 0, 104)
  p.slice(0, 4).forEach((color, i) => gradient.addColorStop(i / 3, color))
  c.fillStyle = gradient
  c.fillRect(left, top, width, 106 - top)
  if (night) {
    for (let x = left; x < left + width; x++) {
      const y = 27 + Math.sin(x / 48) * 13 + Math.sin(x / 21) * 6
      const h = 10 + 12 * rand() + 9 * Math.sin(x / 22)
      for (let j = 0; j < 8; j++) {
        c.globalAlpha = .22 * (1 - j / 8) * (.7 + .3 * Math.cos(x / 7))
        box(c, '#54edcd', x, y - h * j / 8, 1, h / 8 + 1)
      }
    }
    c.globalAlpha = 1
    for (let i = 0; i < width * (80 - top) / 160; i++) {
      const x = left + rand() * width, y = top + rand() * (80 - top)
      if (rand() < .09) sparkle(c, x, y, '#8cb4ff')
      else box(c, rand() < .5 ? '#8c9be1' : '#ffeccd', x, y)
    }
  }
  const sun = night ? '#fff6cb' : '#fffcca'
  const sy = light === 'dusk' ? 61 : 44
  for (let i = 7; i > 0; i--) oval(c, '#ffe6a00b', 72, sy, 13 + i * 4, 13 + i * 4)
  oval(c, sun, 72, sy, 14, 14)
  if (night) {
    oval(c, '#e5d6bd', 65, sy + 3, 3, 2)
    oval(c, '#e5d6bd', 69, sy + 8, 2, 1)
    oval(c, '#e5d6bd', 79, sy - 4, 2, 2)
    sparkle(c, 85, sy - 11, '#fff8ce', 2)
  }
  const clouds = night ? ['#504997','#7164ba','#b58dd5'] : light === 'day'
    ? ['#96c6ef','#d6edff','#fffef4'] : ['#ba6196','#ff99a2','#ffdeb1']
  for (let i = 0; i < width / (hazy ? 23 : 41); i++) {
    const x = left + rand() * width, y = (hazy ? 21 : 54) + rand() * (hazy ? 55 : 24)
    const size = (hazy ? 12 : 6) + rand() * 11
    for (let j = 0; j < 6; j++) {
      const r = size * (.25 + .8 * Math.sin(j / 5 * Math.PI)) * (.5 + .58 * rand())
      const cx = x + (j - 3) * size * .68
      oval(c, clouds[2], cx, y - r * .48, r * 1.18, r * .76)
      oval(c, clouds[1], cx - 1, y - r * .33 + 1, r * 1.24, r * .7)
      oval(c, clouds[0], cx - 2, y + 1, r * 1.37, r * .38)
    }
    box(c, clouds[2], x - size * 1.9, y + 4, size * 4)
    box(c, clouds[1], x - size * 2.5, y + 6, size * 1.5)
  }
  for (let layer = 0; layer < 3; layer++) {
    const color = p[6 + layer]
    let noise = 0
    for (let x = left; x <= left + width; x++) {
      noise = noise * .92 + (rand() - .5) * 2.4
      const k = x + layer * 99
      const y = Math.round(80 + layer * 10 + noise + Math.sin(k / 27) * 6 + Math.sin(k / 9) * 3
        - Math.min(25, Math.max(0, Math.abs(x - 192) - 122) * .3))
      box(c, color, x, y, 1, 108 - y)
      if (layer && rand() < .17) pine(c, x, y + 2, 3 + Math.floor(rand() * 10), false, color)
    }
  }
  const lake = c.createLinearGradient(0, 103, 0, 104 + height / 2)
  lake.addColorStop(0, p[4])
  lake.addColorStop(1, p[5])
  c.fillStyle = lake
  c.fillRect(left, 103, width, 2 + height / 2)
  for (let i = 0; i < width * height / 140; i++) {
    const x = left + rand() * width, y = 103 + rand() * height / 2
    box(c, Math.abs(x - 72) < rand() * 28 ? '#ffeacd88' : rand() < .5 ? '#99eaff55' : '#36429433',
      x, y, 1 + rand() * 10)
  }
  if (hazy) box(c, weather === '小雨' ? '#283f7966' : '#7c7fa22c', left, top, width, height)
}

function island(c: Brush, { season, light }: Climate, index: number) {
  const rand = random(.692 + index)
  const g = grass[season]
  const rock = ['#222949','#403559','#5d4966','#856279','#b4837e','#e8ac84']
  const winter = season === '冬季'
  let vein = 0
  for (let x = 17; x <= 367; x++) {
    const dx = x - 192
    const r = Math.sqrt(1 - (dx / 176) ** 2)
    const top = Math.round(137 - r * 47 + 1.8 * Math.sin(x / 9) + Math.cos(x / 4))
    const edge = Math.round(139 + 49 * r + 1.4 * Math.sin(x / 7) + Math.cos(x / 3))
    const depth = 9 + Math.floor(4 * r + 1.8 * Math.sin(x / 6))
    const floor = edge + depth
    box(c, '#12336377', x, floor + 1, 1, 5)
    box(c, '#92eff5', x, floor - 3, 1, 5)
    box(c, '#3290bf', x, floor - 2, 1, 3)
    if (rand() < .23) box(c, '#ecffff', x, floor + 1 + rand() * 2, 3)
    box(c, rock[0], x, edge - 1, 1, depth + 1)
    if (rand() < .24) vein = Math.floor(rand() * 3)
    box(c, rock[1 + vein], x, edge, 1, depth - 2 - rand() * 2)
    box(c, rock[3 + vein], x, edge, 1, depth * .42)
    if (rand() < .27) box(c, rock[0], x, edge + 2, 1, depth * .74)
    if (rand() < .18) box(c, rock[4], x, floor - 4, 2)
    box(c, g[0], x, top, 1, edge - top + 5 + rand() * 4)
    box(c, g[1], x, top + 1, 1, edge - top + rand() * 6)
    box(c, g[2], x, top + 2, 1, edge - top + rand() * 3)
    box(c, g[5], x, top + 1, 1, edge - top)
    box(c, g[3], x, top + 3, 1, edge - top - 4)
    if (rand() < .3) box(c, g[1], x, edge + 1, 1, rand() * 8)
    if (rand() < .24) box(c, g[4], x, top + 2, 1, 3 + rand() * 4)
    if (rand() < .35 && !winter) box(c, g[4], x, edge - 2, 1, 1 + rand() * 4)
  }
  for (let i = 0; i < 1650; i++) {
    const dx = (rand() - .5) * 339
    const x = 192 + dx, y = 139 + (rand() - .5) * 90 * Math.sqrt(1 - (dx / 171) ** 2)
    const color = rand() < .48 ? g[4] : g[2]
    box(c, color, x, y, 2 + rand() * 4)
    if (rand() < .4) box(c, color, x + 1, y - 1, rand() * 2)
    if (rand() < .12) {
      box(c, winter ? g[4] : g[1], x - 1, y, 3)
      box(c, g[5], x, y - 2, 1, 2)
      if (!winter && rand() < .32) box(c, rand() > .5 ? '#fff19a' : '#ff9bbc', x, y - 2, 2)
    }
  }
  if (light !== 'day') {
    c.globalCompositeOperation = 'source-atop'
    box(c, light === 'night' ? '#30308350' : '#ee71862b', 17, 88, 351, 117)
    c.globalCompositeOperation = 'source-over'
  }
}

export function backdrop(width: number, height: number, climate: Climate, index: number) {
  const layer = document.createElement('canvas')
  layer.width = width
  layer.height = height
  const c = layer.getContext('2d')!
  c.translate(width / 2 - 192, height / 2 - 104)
  sky(c, width, height, climate)
  const land = document.createElement('canvas')
  land.width = 384
  land.height = 208
  island(land.getContext('2d')!, climate, index)
  c.drawImage(land, 0, 0)
  return layer
}

export function atmosphere(c: Brush, width: number, height: number, time: number, climate: Climate) {
  const { weather, season, light } = climate
  const rand = random(.31)
  const rain = weather === '小雨', snow = weather === '飘雪'
  for (let i = 0; i < 85; i++) {
    const x = (rand() - .5) * width + 192
    const y = 105 + rand() * height / 2
    if (((x - 192) / 181) ** 2 + ((y - 146) / 58) ** 2 < 1) continue
    const shine = Math.sin(time * 2 + i)
    box(c, '#c6ffff99', x + shine * 3, y, 4 + shine * 3)
    if (shine > .85) sparkle(c, x + 3, y, '#91fff3')
  }
  if (light === 'night') for (let i = 0; i < 26; i++) {
    if (Math.sin(time * 2 + i * 13) > .55) sparkle(c, i * 39 % width + 192 - width / 2, i * 23 % 75, '#f2ce92')
  }
  const count = rain ? 178 : snow ? 114 : season === '夏季' ? 34 : 22
  for (let i = 0; i < count; i++) {
    const speed = rand() + .65
    const drift = time * (rain ? -23 : 8) + Math.sin(time * speed + i) * (rain ? 0 : 5)
    const x = 192 - width / 2 + ((rand() * width + drift) % width + width) % width
    const y = 104 - height / 2 + (rand() * height + time * speed * (rain ? 118 : snow ? 17 : 7)) % height
    if (rain) {
      box(c, '#cbf4ff8f', x, y, 1, 4)
      box(c, '#cbf4ff8f', x - 1, y + 4, 1, 3)
    } else if (snow) {
      if (i % 12 === 1) sparkle(c, x, y, '#e5fcffad')
      else box(c, '#ffffffdb', x, y, speed > 1.4 ? 2 : 1, 1)
    } else if (season === '春季' || season === '秋季') {
      box(c, season === '春季' ? '#ffb8de' : '#ff9338', x, y, 2)
      box(c, season === '春季' ? '#fff1f8' : '#ffe093', x + 1, y + 1)
    } else if (light !== 'day' && y > 83) {
      oval(c, '#ffe67338', x, y, 2, 2)
      box(c, '#ffffa0', x, y)
    }
  }
}
