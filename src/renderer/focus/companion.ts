import type { FocusScene } from './scenes'
import { gesture, mix } from './gesture'

// Palette-indexed sprites use one canvas pixel per character. Batch adjacent
// pixels of the same colour once, outside the animation loop.
const palette: Record<string, string> = {
  '#': '#292339', h: '#542f42', r: '#88423b', c: '#b65a3f', t: '#ef8952',
  a: '#ea986e', f: '#ffd6a1', p: '#f58473', w: '#fff4cf',
  o: '#cd592c', y: '#ffad32', l: '#ffe075', d: '#275564', m: '#40ad91', g: '#b4f28a',
  b: '#444275', v: '#6d7bb1', e: '#abacbc'
}

// Bounce light from the window, including the cool reflections in the loft.
const twilight = { ...palette, '#': '#1d102a', y: '#ed8940', o: '#a73f31', v: '#53609a',
  m: '#34a990', w: '#ffeab5', c: '#954035', r: '#642a3b', f: '#ffc387', t: '#f7804c' }
const neon = { ...palette, '#': '#160e25', h: '#33203f', c: '#823654', r: '#502646', t: '#e57ab0',
  y: '#d57a47', o: '#813248', f: '#fac492', m: '#43b5c2', g: '#97e2cc', w: '#caeaff', l: '#ffbe73' }

function sprite(rows: string[]) {
  return rows.flatMap((row, y) => Array.from(row.matchAll(/([^ .])\1*/g), match => ({
    x: match.index, y, width: match[0].length, color: match[1]
  })))
}

const head = sprite([
  '         ######     ####',
  '        #ggggmm#   #gggm#',
  '         #mgmmm####gmmm#',
  '          ##ddm#m#dm###',
  '         #####ddd###',
  '       ##rccccccccc###',
  '     ##rcccctttcttcccc##',
  '    #rccctttccccccccccc##',
  '   #rccctcccccccccccccccc#',
  '  #rccccccccccccrccccccccc#',
  '  #rcccccccccccrrccccrccccc#',
  ' #rccctttcccrccrrcccrrccrcc#',
  ' #rcttctcccrrccrhcccrhrcrrc#',
  ' #rcccrcccrrrcrhfrcrhfrcrhr#',
  ' #rrccrccrrhrchffrrhfffrhf##',
  ' #rrccrrrhhhrhaffhhffffhfff#',
  ' #hrrcrrhfffhhfffffffffffff#',
  ' #hrrrrhfaaffhfffffffffffff#',
  ' #hhrrrhfaffahfffffffffffff#',
  ' #hhrhrrhaffhffffffffffffff#',
  '  #hhhrrh###hfffpppfffffff#',
  '  #h#hhhrhhhafafffffffffff#',
  '   # #hhhhrhhaaafffffffff#',
  '     #h##hh##haaaaaafff##',
  '      #  ###  #########'
])
const hoodie = sprite([
  '  ###############',
  ' #yylllllllyyooaa##',
  '#oyyyyyyyyyyyyoooy#',
  '#ooyyyyooooooyyylll#',
  ' #oooohyyyyyyoyyyyw#',
  '  ####yyyyyyyyoyywy#',
  '    #oyyyyyyyyoyywy#',
  '    #oyyyyyyyyoyyyy#',
  '   #ooyyyyyyyyoyyyy#',
  '   #ooyyyyyyyyyyyyy#',
  '   #ooyyyyyyyyyyyyy#',
  '  #oooyyyyyyyyyyyyy#',
  '  #oooyyyyyyyyyyyy#',
  '  #ooooooooyyyyoo#',
  '   ##############'
])
const shoe = sprite([
  ' ######',
  '#dmmmww##',
  '#dmmwmgmm##',
  '#wwwwwwwww#',
  ' #########'
])

/** Render at the bottom centre of an 88 × 64 tile. Only the caller advances time (seconds). */
export function drawCompanion(ctx: CanvasRenderingContext2D, activity: FocusScene, time: number, progress: number,
  g = gesture(activity, time), scene = activity): void {
  const colors: Record<string, string> = scene === 'code' ? neon
    : scene === 'library' || scene === 'cafe' || scene === 'trail' ? twilight : palette
  const box = (color: string, x: number, y: number, w = 1, h = 1): void => {
    ctx.fillStyle = colors[color]
    ctx.fillRect(x - 44, y - 64, w, h)
  }
  const stamp = (image: typeof head, x: number, y: number): void => {
    for (const run of image) box(run.color, x + run.x, y + run.y, run.width)
  }
  const frame = (color: string, x: number, y: number, w: number, h: number): void => {
    box('#', x, y, w, h)
    box(color, x + 1, y + 1, w - 2, h - 2)
  }
  const line = (color: string, x: number, y: number, endX: number, endY: number, radius = 0): void => {
    const steps = Math.max(1, Math.abs(x - endX), Math.abs(y - endY))
    for (let i = 0; i <= steps; i++) {
      box(color, x + Math.round((endX - x) * i / steps), y + Math.round((endY - y) * i / steps), radius * 2 + 1, radius * 2 + 1)
    }
  }
  const limb = (color: string, x: number, y: number, jointX: number, jointY: number, toX: number, toY: number): void => {
    for (const r of [3, 2]) {
      line(r === 3 ? '#' : color, x - r, y - r, jointX - r, jointY - r, r)
      line(r === 3 ? '#' : color, jointX - r, jointY - r, toX - r, toY - r, r)
    }
  }
  const hand = (x: number, y: number): void => {
    frame('a', x - 2, y - 2, 6, 5)
    box('f', x - 1, y - 1, 4, 2)
  }
  const running = activity === 'trail'
  const painting = activity === 'studio'
  const stride = Math.sin(g.stride) * (1 - g.settle)
  const lift = Math.round(Math.abs(stride) * 2)
  const nod = Math.round(g.breath * .6 + g.nod * 4)
  const x = running ? 30 : 13
  const y = running ? 26 - lift : 30 + Math.round(g.breath * .6) - Math.round(g.stretch * 2)

  function jog(side: number): void {
    const swing = Math.round(stride * side * 10)
    const recovery = Math.round(Math.max(0, side * Math.cos(g.stride)) * 8 * (1 - g.settle))
    const knee = y + 22 - Math.max(0, Math.round(swing / 2)) - Math.floor(recovery / 2)
    const foot = 59 - lift - Math.max(0, -swing) - recovery
    const ankle = 40 + side * 5 + Math.round(swing / 4)
    limb(side < 0 ? 'b' : 'v', 40 + side * 4, y + 13, 40 + side * 5, knee, ankle, foot)
    stamp(shoe, ankle - 5, foot)
    const wrist = 40 + side * 16 - Math.round(swing / 4)
    const h = y + 8 + Math.round(swing / 3) - Math.round(26 * g.stretch)
    limb(side < 0 ? 'o' : 'y', 41 + 6 * side, y + 6, 41 + 14 * side, Math.round((h + y + 14) / 2), wrist, h)
    hand(wrist, h)
  }

  if (running) {
    jog(-1)
    const tail = Math.round(Math.sin(time * 9) * 2)
    line('d', 13, 32 + tail, 35, y + 3, 2)
    line('m', 14, 33 + tail, 35, y + 4, 1)
    box('g', 15, 33 + tail, 1 + Math.floor(progress * 4), 3)
  } else {
    // Upholstered chair and dangling feet behind the table.
    frame('r', 8, 28, 6, 22)
    box('c', 9, 29, 3, 17)
    frame('c', 9, 49, 5, 15)
    frame('c', 28, 49, 5, 15)
    frame('d', 6, 46, 29, 6)
    box('m', 8, 47, 25, 2)
    frame('b', 25, 43, 18, 8)
    frame('b', 36, 45, 7, 14)
    stamp(shoe, 36, 57)
    limb('v', 22, 44, 34, 46, 33 - nod, 58)
    stamp(shoe, 30 - nod, 58)
  }

  stamp(hoodie, x, y)
  box('t', x + 4, y + 6, 2, 6)
  box('o', x + 7, y + 11, 3)
  box('t', x + 11, y + 7, 4)
  box('l', x + 2, y + 1, 4)
  const hx = x + (running ? -3 : 1 + Math.round(g.grip * 2 - 3 * g.look))
  const hy = y - 23 + (running ? 0 : nod)
  stamp(head, hx, hy)
  // The same leaf and hoodie, seen from behind on the trail and in
  // three-quarter view when seated. Keep every mark on the room's pixel grid.
  const lock = Math.round(g.flutter)
  box('r', hx + 5, hy + 14, 14, 7)
  box('h', hx + 5, hy + 20, 12, 2)
  box('c', hx + 14 + lock, hy + 13, 6, 5)
  box('r', hx + 17 + lock, hy + 18, 2, 3)
  box('c', hx + 3, hy + 15, 3, 2)
  box('t', hx + 2, hy + 11, 1, 3)
  box('t', hx + 4, hy + 9, 2)
  box('o', hx + 18, hy + 8, 3)
  box('h', hx + 9, hy + 15, 1, 4)
  box('c', hx + 11, hy + 14, 2, 4)
  if (running) {
    box('r', hx + 12, hy + 14, 14, 7)
    box('h', hx + 13, hy + 21, 11, 2)
    box('h', hx + 12, hy + 23, 9)
    box('c', hx + 19, hy + 13, 4, 6)
    jog(1)
    frame('d', 32, y + 3, 15, 14)
    frame('m', 33, y + 9, 13, 7)
    box('g', 35, y + 6, 4, 2)
    box('g', 40, y + 5, 3, 2)
    return
  }
  const eye = hx + 24
  if (g.blink > .35) box('#', eye - 1, hy + 18, 3)
  else {
    box('#', eye, hy + 16 - Math.round(g.look * 2), 2, 4)
    box('w', eye, hy + 16 - Math.round(g.look * 2))
  }
  box('h', hx + 23, hy + 21, 2)
  if (activity === 'code') {
    line('#', hx + 10, hy + 6, hx + 14, hy + 16, 1)
    line('v', hx + 11, hy + 6, hx + 15, hy + 16)
    frame('b', hx + 11, hy + 14, 10, 9)
    box('v', hx + 13, hy + 15, 5, 6)
    box('l', hx + 15, hy + 17, 3, 2)
  }

  function arms(reach: number, height: number): void {
    const u = g.stretch
    const w = Math.round(mix(reach, 46, u))
    const h = Math.round(mix(height, 7, u))
    if (u) {
      const other = Math.round(mix(37, 5, u))
      limb('o', 15, y + 5, Math.max(4, other - 3), Math.round(mix(39, 21, u)), other, h)
      hand(other, h)
    }
    limb('y', 25, y + 5, Math.round(mix(30, 39, u)), Math.round(mix(41, 24, u)), w - 2, h)
    box('l', 24, y + 3, 3, 2)
    box('l', w - 5, h - 1, 2, 4)
    hand(w, h)
  }

  if (painting) {
    frame('c', 64, 4, 5, 56)
    for (const left of [true, false]) {
      const dx = left ? -1 : 1
      line('#', 64 + 6 * dx, 36, 64 + 14 * dx, 59, 2)
      line('c', 65 + 6 * dx, 37, 65 + 14 * dx, 60, 1)
    }
    frame('w', 50, 10, 33, 30)
    frame('c', 48, 39, 37, 4)
    for (let i = 0; i < 27; i++) {
      const hill = Math.round(27 + 4 * Math.sin(i / 5))
      box('v', 53 + i, 13, 1, hill - 13)
      box('g', 53 + i, hill, 1, 37 - hill)
      if (i < progress * 27) box('m', 53 + i, 30 + i % 3, 1, 5 - i % 3)
    }
    box('l', 69, 17, 5, 5)
    line('d', 16, 33, 29, 44, 1)
    line('d', 27, 33, 16, 44, 1)
    const brush = Math.round(mix(28 + g.stroke * 5, 39, g.settle))
    const wrist = Math.round(mix(34 + g.stroke * 3, 39, g.settle))
    line('h', 42, wrist, 56, brush)
    line('h', 42, wrist + 1, 56, brush + 1)
    box('m', 55, brush, 4, 2)
    arms(43, wrist)
    return
  }

  frame('r', 48, 46, 6, 18)
  frame('r', 76, 46, 6, 18)
  frame('c', 33, 41, 53, 7)
  box('t', 34, 42, 51, 2)
  box('w', 35, 42, 25)
  box('o', 59, 45, 16)
  box('r', 46, 45, 11)
  box('r', 75, 44, 8)
  box('t', 79, 48, 1, 10)
  box('t', 50, 48, 1, 12)
  box('h', 49, 48, 4, 2)
  box('h', 77, 48, 4, 2)
  let reach = 42
  let height = 39
  if (activity === 'code') {
    frame('v', 65, 33, 6, 8)
    frame('b', 56, 14, 26, 22)
    box('#', 58, 16, 22, 17)
    for (let row = 0; row < 3 + Math.floor(progress * 4); row++) {
      const step = row + Math.floor(time / 2)
      box(['m', 'p', 'l'][step % 3], 60 + step % 3, 18 + row * 2, 5 + step % 6)
      box('v', 72, 18 + row * 2, 3 + step % 4)
    }
    frame('e', 39, 39, 20, 3)
    for (let key = 41; key < 58; key += 3) box('b', key, 39, 2)
    const tap = Math.round(g.tap)
    if (!g.stretch) {
      limb('o', 31, 35, 38, 36, 47, 37 + tap)
      hand(50, 37 + tap)
    }
    const mugX = Math.round(mix(68, 43, g.cup))
    const mugY = Math.round(mix(32, hy + 21, g.cup))
    frame('d', mugX - 3, mugY + 2, 6, 5)
    frame('b', mugX, mugY, 10, 9)
    box('w', mugX + 1, mugY + 1, 8)
    box('m', mugX + 3, mugY + 4, 4, 2)
    reach = Math.round(mix(42, mugX - 1, g.reach))
    height = Math.round(mix(37 - tap, mugY + 5, g.reach))
  } else if (activity === 'library' || activity === 'study') {
    const turn = g.leaf * Math.PI
    if (activity === 'study') {
      for (let i = 0; i < 3; i++) {
        const left = 67 + i % 2 * 2
        frame(['m', 'p', 'v'][i], left, 36 - i * 5, 15, 5)
        box('w', left + 4, 38 - i * 5, 9)
      }
    }
    for (let i = -15; i <= 15; i++) {
      const top = 34 + Math.floor(Math.abs(Math.abs(i) - 7) / 3)
      box('#', 55 + i, top - 1, 1, 43 - top)
      box('w', 55 + i, top, 1, 40 - top)
      if (Math.abs(i) < 13 && Math.abs(i) > 2) box('e', 55 + i, top + 2)
    }
    box('m', 40, 40, 31)
    box('h', 55, 36, 1, 5)
    box('p', 62 - Math.round(progress * 14), 40, 2, 4)
    if (g.grip > 0) {
      const tipX = 55 + Math.round(Math.cos(turn) * 12)
      const tipY = 35 - Math.round(Math.sin(turn) * 13)
      line('h', 54, 34, tipX - 1, tipY - 1, 1)
      line('w', 55, 35, tipX, tipY)
      reach = Math.round(mix(43, tipX, g.grip))
      height = Math.round(mix(37, tipY, g.grip))
    } else {
      reach = 43 + Math.round(g.write * (5 + g.scribble * .32))
      height = 37 + Math.round(g.write * Math.sin(time * 10))
    }
  } else {
    frame('w', 77, 32, 6, 7)
    frame('r', 68, 31, 11, 10)
    box('w', 69, 32, 9)
    for (let i = 0; i < 9; i++) box('w', 73 + Math.round(Math.sin(i * .6 + time * 2)), 21 + i)
    frame('w', 36, 36, 27, 7)
    for (let row = 0; row < 3; row++) {
      const width = Math.min(21, Math.floor(progress * 63) - 21 * row)
      if (width > 0) box('v', 39, 37 + row * 2, width)
    }
    reach = 46 + Math.round(g.scribble * .38 * g.write)
    height = 36 + Math.round(g.write * Math.sin(time * 12)) - Math.round(g.look * 2)
  }
  if (activity !== 'code') {
    const start = Math.round(mix(55, reach - 2, g.write))
    const top = Math.round(mix(40, height - 8, g.write))
    const end = Math.round(mix(66, reach + 3, g.write))
    line('#', start - 1, top - 1, end - 1, 38, 1)
    line(activity === 'study' ? 'l' : 'm', start, top, end, 39)
    box('p', start, top, 2, 2)
  }
  arms(reach, height)
}
