import type { Season, Terrain } from './world'
import { box, grass, oval, pine, random, sparkle, type Brush } from './landscape'

const rock = ['#242743', '#37395c', '#515378', '#767297', '#a099ae', '#c9c4c7']
const foliage = {
  春季: ['#893f69', '#c96187', '#ff95b0', '#ffbecb', '#fff3d5'],
  夏季: ['#174956', '#166e5a', '#2f9e58', '#7dd943', '#d1f975'],
  秋季: ['#74304b', '#ae3e33', '#e46236', '#ff9e45', '#ffe382'],
  冬季: ['#294974', '#4381b2', '#78aed8', '#b7e3f1', '#fffef5']
}

function tree(c: Brush, season: Season, phase: number) {
  const colors = foliage[season], rand = random(phase)
  box(c, '#34243d', -3, -23, 7, 23)
  for (let i = 0; i < 9; i++) {
    box(c, '#34243d', i - 1, -6 - i, 4, 2)
    box(c, '#58364b', -i - 2, -9 - i, 3, 2)
    box(c, '#734146', -2 + Math.floor(i / 5), -1 - i * 2, 3, 2)
  }
  box(c, '#d07b4c', -2, -10, 1, 9)
  box(c, '#422947', -5, -1, 12, 2)
  for (const [x, y, r] of [[-2,-18,10],[-11,-16,6],[10,-15,6],[5,-21,8],[-8,-22,7],[-2,-26,7]]) {
    oval(c, colors[0], x, y, r + 1, r - 1)
    oval(c, colors[1], x, y - 1, r, r - 1)
    oval(c, colors[2], x - 1, y - 2, r - 1, r - 2)
    for (let i = 0; i < r * 2; i++) {
      const dx = Math.round((rand() - .5) * r * 1.65)
      const dy = Math.round((rand() - .7) * r)
      const color = colors[dy < -1 ? (rand() < .37 ? 4 : 3) : rand() < .5 ? 1 : 2]
      box(c, color, x + dx, y + dy, 2 + rand() * 2)
      box(c, color, x + dx + 1, y + dy - 1, 1 + rand())
    }
  }
}

function peak(c: Brush, x: number, y: number, w: number, height: number, phase: number) {
  const rand = random(phase)
  for (let j = 0; j <= height; j++) {
    const r = Math.round(w * j / height + Math.sin(j * .63) + rand())
    const ridge = Math.round(Math.sin(j / 4) * 1.6 - j * .09)
    box(c, rock[0], x - r - 1, y - height + j, r * 2 + 3, 2)
    for (let i = -r; i <= r; i++) {
      const t = i - ridge
      const shade = t < 0 ? (i + r < 3 ? 5 : 4) : 2
      const facet = Math.floor((t + Math.sign(t) * j * .28) / 3) % 3
      const cap = height * .29 + 3 * Math.sin(t * .63) - Math.abs(t) * .25 + rand() * 3
      const color = j < cap ? (t < 0 ? '#fff9e1' : facet === 1 ? '#9dbfe3' : '#c4e7f4') :
        rock[Math.max(1, shade - Number(facet === 0) - Number(j > height * .85))]
      box(c, color, x + i, y - height + j)
    }
  }
}

function crystal(c: Brush, x: number, y: number, height: number, w: number) {
  for (let j = 0; j < height; j++) {
    const r = Math.min(w, Math.floor(j / 1.6)) + 1
    box(c, '#432766', x - r, y - height + j, r * 2 + 1)
    box(c, '#824eda', x - r + 1, y - height + j, r * 2 - 1)
    box(c, j < w * 2 ? '#f5ceff' : '#cb8eff', x - r + 1, y - height + j, r)
    box(c, '#fff1ff', x - r + 1, y - height + j)
  }
}

// Each landform includes its own ground cover. Cache it between frames.
export function terrainSprite(name: Terrain, season: Season, phase: number) {
  const g = grass[season], rand = random(phase), snow = season === '冬季'
  const image = document.createElement('canvas')
  image.width = 66
  image.height = 70
  const c = image.getContext('2d')!
  c.translate(33, 61)
  const tall = name === '飞瀑' || name === '古树台地' || name === '雪峰'
  const radius = tall ? 28 : 10
  oval(c, '#12285242', 2, 1, radius + 1, tall ? 7 : 3)
  if (name === '月牙池') {
    oval(c, g[5], 0, 0, 10, 5)
    oval(c, g[0], 0, -1, 10, 5)
    oval(c, '#2090bc', 0, 0, 9, 4)
    oval(c, '#41e0dc', -1, 1, 8, 3)
    oval(c, g[3], 5, -2, 5, 2)
    box(c, '#defcff', -6, 1, 7)
    box(c, '#176465', 1, 2, 4)
    box(c, '#ff80ad', 2, 0, 2, 2)
    box(c, '#fff7d0', 2, 0)
    return { image, radius, height: 6 }
  }
  const h = name === '飞瀑' ? 32 : name === '古树台地' ? 18 : name === '雪峰' ? 9 : 5
  let vein = 0
  for (let i = -radius; i <= radius; i++) {
    const t = Math.abs(i / radius)
    const edge = Math.round((1 - t * t) * (tall ? 4 : 2))
    const rise = Math.round(h * (1 - t ** (tall ? 4 : 2)) + Math.sin(i * .54 + phase) + rand())
    if (rand() < .35) vein = Math.floor(rand() * 3)
    box(c, tall ? rock[0] : g[0], i, -rise, 1, rise + edge + 1)
    box(c, tall ? rock[1 + vein] : g[1], i, -rise, 1, rise + edge - 1)
    if (tall) {
      box(c, rock[2 + vein], i, -rise, 1, rise * .57)
      if (rand() < .24) box(c, rock[4], i, -rise + 6, 1, rand() * rise * .42)
    }
    box(c, g[0], i, -rise - edge, 1, edge * 2 + 2 + rand() * 3)
    box(c, g[2], i, -rise - edge, 1, edge * 2 + 2)
    box(c, g[4], i, -rise - edge, 1, edge * 2 + 1)
    if (rand() < .34) box(c, g[5], i, -rise - edge, 1, rand() * 3)
  }
  if (name === '雪峰') {
    peak(c, 8, -8, 16, 32, phase)
    peak(c, -6, -7, 19, 47, phase + .5)
    pine(c, 14, -3, 23, snow)
    pine(c, -18, -1, 16, snow)
    pine(c, 6, -1, 13, snow)
  } else if (name === '古树台地') {
    c.save()
    c.translate(-2, -18)
    tree(c, season, phase)
    c.restore()
    pine(c, 16, -14, 14, snow)
    pine(c, -17, -1, 16, snow)
  } else if (name === '飞瀑') {
    pine(c, -12, -31, 21, snow)
    pine(c, -19, -24, 14, snow)
    pine(c, 13, -28, 14, snow)
    pine(c, 19, 0, 22, snow)
    oval(c, '#3190c4', 0, -32, 9, 2)
    for (let i = -6; i <= 6; i++) {
      const shade = ['#e4fffa','#87f9fb','#4cd8f9','#389ae0'][Math.abs(i + 5) % 4]
      box(c, shade, i, -32, 1, 34)
    }
    oval(c, '#278abf', 0, 1, 15, 5)
    oval(c, '#45e0ec', 0, 1, 13, 4)
    oval(c, '#c9ffff', 0, 0, 9, 2)
  } else if (name === '水晶岩') {
    crystal(c, 1, -3, 13, 3)
    crystal(c, -5, -1, 7, 2)
    crystal(c, 6, -2, 5, 1)
  } else if (name === '蘑菇坡') {
    for (const [x, y, r] of [[-2,-6,4],[4,-2,3],[-6,-1,2]]) {
      box(c, '#743d47', x - 1, y - r, 3, r + 1)
      box(c, '#ffefc5', x - 1, y - r, 2, r)
      oval(c, '#913041', x, y - r, r, r / 2)
      oval(c, '#f05244', x, y - r - 1, r, r / 2)
      box(c, '#fff3d1', x - 2, y - r - 2, 2)
      box(c, '#ffccb0', x + 1, y - r - 1)
    }
  } else {
    for (let i = 0; i < 7; i++) {
      const x = i * 2 - 6, y = -7 + Math.abs(x) * .4 - rand() * 4
      box(c, '#207159', x, y, 1, 5)
      sparkle(c, x, y, ['#ff5781','#ffcf3c','#f36dd4'][i % 3])
    }
  }
  if (tall) for (let i = 0; i < 12; i++) {
    const x = (rand() - .5) * 46
    if (name === '飞瀑' && Math.abs(x) < 11) continue
    oval(c, g[0], x, 1, 3, 2)
    oval(c, g[2], x, 0, 3, 2)
    box(c, g[5], x - 1, -2, 2)
  }
  return { image, radius, height: tall ? 54 : name === '水晶岩' ? 16 : 12 }
}

export function flow(c: Brush, name: Terrain, time: number) {
  if (name === '飞瀑') {
    for (let i = 0; i < 12; i++) {
      const y = (i * 17 + time * 30) % 27 - 31
      box(c, '#fffefbba', (i * 5 % 13) - 6, y, 1, 2 + i % 3)
      box(c, '#ffffff', (i * 7 % 21) - 10, -Math.sin(i + time * 5) * 2, 2)
    }
  } else if (name === '月牙池') {
    box(c, '#e6ffff', 2 + Math.sin(time * 2) * 3, 3)
  } else if (name === '水晶岩' && Math.sin(time * 2.5) > .55) sparkle(c, 3, -14, '#ffedff', 2)
}
