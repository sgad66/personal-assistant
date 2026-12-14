import type { Animal, Myth } from './world'
import { box, oval, sparkle, type Brush } from './landscape'

// Each grid is a side-facing sprite. Feet, blinking eyes and tails have separate
// poses. The high-contrast outline keeps small animals legible against snow.
const ink = '#201c37'
const paint: Record<string, string> = {
  k: ink, e: '#161528', w: '#fffbeb', c: '#e3d1c1', s: '#aba1b4', p: '#ff8c99',
  r: '#bc4c2d', o: '#f68b35', y: '#ffd05b', b: '#743d32', t: '#b46740', a: '#e69b61',
  f: '#ffdb9f', g: '#227550', l: '#6ed947', m: '#c1f765', d: '#474360', z: '#565574'
}
const bodies: Record<Animal, string[]> = {
  雪兔: [
    '.....kk.kk..',
    '.....kwkwwk.',
    '.....kpkwpk.',
    '.....kpkwpk.',
    '..kkkkwwwwk.',
    '.kwwwwwwwwek',
    '.kwwwwwwpwwk',
    'kwwccwwwwwck',
    'kccwcccccck.',
    '.kkkkkkkkk..'
  ],
  松鼠: [
    '..kkkk..k.k..',
    '.kooaak.kkok.',
    'koorrrk.kaaak',
    'korkk.kkaoaek',
    'kork..koofffk',
    'kaak.kootffk.',
    '.korkooffbbyk',
    '..krrottfbbyk',
    '...kkttttkkk.',
    '.....kkkkk...'
  ],
  青蛙: [
    '...kk...kk..',
    '..kmwk.kmwk.',
    '..klekmmlek.',
    '.klllmmllllk',
    'kglplllllplk',
    'kglffkkkkffk',
    'kgllgfffffk.',
    '.kkkkkkkkk..'
  ],
  雏鸭: [
    '......kkk...',
    '.....kwwwk..',
    '....kwyyywk.',
    '....kyyyyeyk',
    'kk..kyyypkoo',
    'kykkyyyyyyk.',
    'kwyyyyyyyk..',
    '.kywwyyfyk..',
    '..koooook...',
    '...kkkkk....'
  ],
  刺猬: [
    '..k.kk.kk....',
    '.kbkbakbak...',
    'kbabtbbbbbk..',
    '.kbbtbfffkk..',
    'kbtbtfpfffek.',
    'kbkbffffpffkk',
    '.kbbfaaaaakk.',
    '..kkkkkkkk...'
  ],
  赤狐: [
    '..............kk.....kk.',
    '..............kok...kok.',
    '..............koopkpoak.',
    '..............korooorok.',
    '.............kooooooaook',
    '...kkk......krooooowoaek',
    '..kwwokk....krowooowowwk',
    '.kwwrooookkkkoowwwwwwwkk',
    '.kwrooorrkoooooowwwwwwk.',
    'kwwroorrkoooooooffwwck..',
    'kwroorrkooaaoorooffck...',
    'kkrrrbkrooooorrroock....',
    '..kkk.krorrrrbbrrrk.....',
    '.......kbbkkkkkbbk......'
  ],
  棕熊: [
    '...........kkk...kkk.',
    '..........ktatkkktatk',
    '.........kbtbaaaabtbk',
    '......kkkkttaaaaattbk',
    '....kkttataattttttttk',
    '..kktttttttttttteettk',
    '.ktttaattttttttttffkk',
    'kbtattttttttttttfffee',
    'kbtttttttttttttbaaffk',
    'kbtttttttttbttttbbbk.',
    '.kbbtttttttbbbtttbk..',
    '..kbbbbbbbbbbbbbbbk..',
    '...kbbkkkbbkkkbbbk...'
  ],
  梅花鹿: [
    '...........b....b.b.',
    '...........b.b..bbb.',
    '..........b.b.b.b...',
    '...........bb.bbb...',
    '..........kk.b.b.kk.',
    '..........kakkkkpak.',
    '...........ktaaattk.',
    '............kaaaatak',
    '............kattteak',
    '...........ktatttffk',
    'k..........ktatfffkk',
    'kwkkkkkkkkktatffkk..',
    'kctaaawaaaaatffk....',
    '.kawataatawttffk....',
    '.kttttwtttttffk.....',
    '.kbttttttbbffk......',
    '..kbtbkkkbbbk.......',
    '...kkk...kkk........'
  ],
  大熊猫: [
    '.........kkkk....kkk.',
    '........kdddk...kdddk',
    '........kddkkkkkkdddk',
    '.........kwwwwwwwkkk.',
    '....kkkkkwwwwwwwwwwk.',
    '...kwwwwkwwwwwwwwwwk.',
    '..kwwwwwkdwwwwkkkwcwk',
    '.kdwwwwwkddwwkdwekwwk',
    'kddwwwwwkdddwkdddkwwk',
    'kdddwwwwkddddwwwwcckk',
    'kdkkdwwwcdddddwwwwck.',
    '.kdddwcccdkddddcckk..',
    '..kdddkcckkdddk.......',
    '...kkkkkk..kkk.......'
  ]
}

function pixels(c: Brush, rows: string[], x: number, y: number, palette: Record<string, string>, blink = false) {
  rows.forEach((line, j) => {
    for (let i = 0; i < line.length; i++) {
      const p = line[i]
      if (p !== '.') box(c, blink && p === 'e' ? '#b97767' : palette[p], x + i, y + j)
    }
  })
}

export function animalSprite(name: Animal, step: number, blink: boolean) {
  const grid = bodies[name]
  const deer = name === '梅花鹿', fox = name === '赤狐', big = grid.length > 11
  const feet = deer ? 5 : big ? 3 : 1
  const image = document.createElement('canvas')
  image.width = Math.max(...grid.map(row => row.length))
  image.height = grid.length + feet
  const c = image.getContext('2d')!
  const color = name === '大熊猫' ? paint.d : name === '雪兔' ? paint.w
    : name === '青蛙' ? paint.l : name === '雏鸭' ? paint.o : paint.b
  const legs = big ? (fox ? [8, 10, 15, 17] : [3, 5, 11, 13]) : [3, 8]
  legs.forEach((pos, i) => {
    const x = pos + (i % 3 ? -step : step)
    const y = grid.length - 2
    box(c, ink, x, y, big && !deer ? 3 : 2, feet + 2)
    box(c, color, x, y, 2, feet + 1)
  })
  pixels(c, grid, 0, 0, paint, blink)
  return image
}

function dragon(c: Brush, time: number) {
  const wave = (i: number) => Math.round(Math.sin(i * .14 + time * 2.5) * 5)
  // Taper the tail and move the crest and belly with the same travelling wave.
  for (let i = 0; i <= 53; i++) {
    const x = i - 30, y = wave(i), r = 1 + Math.min(3, Math.floor(i / 8))
    box(c, '#1d2e57', x, y - r - 1, 1, r * 2 + 3)
    box(c, '#1b9097', x, y - r, 1, r * 2 + 1)
    box(c, '#50f3c7', x, y - r, 1, r)
    box(c, '#fff1aa', x, y + r - 1, 1, 2)
    if (i % 4 === 0) {
      box(c, '#ffc957', x - 1, y - r - 3, 1, 2)
      box(c, '#fff2ac', x, y - r - 2, 1, 2)
      box(c, '#246888', x, y, 1, 2)
    }
    if (i === 19 || i === 44) {
      box(c, '#1b5977', x, y + 3, 3, 6)
      box(c, '#43e0ba', x + 1, y + 4, 2, 4)
      box(c, '#ffdd6b', x + 1, y + 8, 5)
      box(c, '#fffad0', x + 1, y + 9, 2)
    }
  }
  const head = wave(53)
  pixels(c, [
    'y....y..............',
    '.yy..yy..y..........',
    '...yy.yyy...........',
    'ww..kykkkykkk.......',
    '.wcwkggggggggk......',
    '..kwgggggccyyyk.....',
    'wwkgggtkggkgwkk.kk..',
    '.wwkgttgggkekgggggk.',
    'wwkgggtttggggggggkk.',
    '.wkttttwwwwwwwyyyyk.',
    '.wwkkwwkkkkkkkkkkk..',
    'ww..kwwwwwwwwwwk....',
    '.....kkwwwwkkkk.....',
    '.......wwkk.........'
  ], 14, head - 10, { k: ink, w: '#fffae4', c: '#a5ffe9', t: '#208798', g: '#4ee4b0', y: '#ffca50', e: '#ef476f' })
  for (let i = 0; i < 14; i++) box(c, '#ffda66', 29 - i, head + 1 + Math.sin(i * .35 + time * 3) * 2 + i * .3)
  sparkle(c, 36, head + 3, '#ffe15d', 2)
}

function phoenix(c: Brush, time: number) {
  const beat = Math.sin(time * 4)
  for (let k = -1; k < 2; k++) {
    for (let j = 26; j >= 0; j--) {
      const y = 1 + j * .24 + Math.sin(time * 3 - j * .22) * (j / 7) + k * j * .23
      const x = 1 - j
      box(c, '#99254a', x, y - 1, 1, 4)
      box(c, '#ff6431', x, y, 1, 2)
      box(c, '#ffdb4a', x, y)
    }
  }
  for (const wing of [1, -1]) {
    for (let i = 21; i > 0; i--) {
      const x = 5 + wing * i
      const y = i * (.39 * beat - .38) - Math.sin(i / 7) * 4
      const h = 1 + (1 - i / 22) * 8 + i % 4
      box(c, '#922746', x, y - 1, 1, h + 2)
      box(c, '#fa4a2b', x, y, 1, h)
      box(c, '#ffa426', x, y, 1, h * .58)
      box(c, '#fff29c', x, y, 1, h * .2 + 1)
    }
  }
  oval(c, '#e03726', 5, 1, 8, 4)
  oval(c, '#ffbb32', 6, 2, 6, 2)
  pixels(c, [
    'y.y.........',
    '.rgyy.......',
    '..kggggkk...',
    '...kgyyyyk..',
    '..kgyykkgyy.',
    '.krggywkggyy',
    'krggyyggkk..',
    'rgggyykk....',
    'gggyyk......',
    'gyyyk.......'
  ], 5, -10, { k: ink, w: '#fffeec', g: '#ff9821', r: '#e7382c', y: '#fff09a' })
}

export function drawMyth(c: Brush, name: Myth, time: number) {
  for (let i = 0; i < 14; i++) {
    const t = (time * .45 + i * .31) % 1
    if (t < .82) sparkle(c, -11 - t * 26, Math.sin(i * 7 + time) * 11, name === '青龙' ? '#61ffe0' : '#ffb13b')
  }
  if (name === '青龙') dragon(c, time)
  else phoenix(c, time)
}
