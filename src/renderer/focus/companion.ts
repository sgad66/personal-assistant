import type { FocusScene } from './scenes'
import { gait, type Step } from './gait'
import { ease, gesture, mix } from './gesture'

// Palette-indexed sprites use one canvas pixel per character. Batch adjacent
// pixels of the same colour once, outside the animation loop.
const palette: Record<string, string> = {
  '#': '#392035', h: '#642d3a', r: '#8b4035', c: '#b0583f', t: '#ef8952',
  a: '#ea986e', f: '#ffd6a1', p: '#f58473', w: '#fff4cf',
  o: '#c95829', y: '#f99937', l: '#ffe088', d: '#2d495a', m: '#4f9c86', g: '#c7e671',
  b: '#4b3555', v: '#75506a', e: '#b49491'
}

// Bounce light from the window, including the cool reflections in the loft.
const twilight = { ...palette, '#': '#301328', h: '#4a1d2d', y: '#e8822f', o: '#a53d2a', v: '#603755',
  m: '#337e75', w: '#ffe6aa', c: '#974138', r: '#632636', f: '#ffbc7f', t: '#f67a40' }
const neon = { ...palette, '#': '#170f2d', h: '#33203f', c: '#823654', r: '#502646', t: '#e57ab0',
  y: '#b86549', o: '#813248', f: '#efad91', m: '#43b5c2', g: '#97e2cc', w: '#caeaff', l: '#f5a574' }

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
// Broad locks fall over the ear and curl back at the nape. Keep a stepped
// rim on the window side and break up large flat areas with reflected light.
const locks = sprite([
  '          llllltttt',
  '        lltttccccctt',
  '      ltcccrrrccccrctt',
  '     ltccrrcrcccrrcrrct',
  '    tcctrccrcrcccrrcrrct',
  '   lctrccrcrrcrrcrrrcrrct',
  '   tccrcrcrrccrrrcrrcrrrc',
  '  tcctcrcrcrcrrrrcrrrcrrrc',
  '  tccrcrrrcrrrrcrrrcrcrrrrc',
  '  ctrcrrrcrrrcrcrrrhrcrrrrh',
  '  tcrrcrrrrcrrcrrrhrhrrcrrh',
  '  crhrcrrcrrrcrrrhrhrrhrrh',
  '  crrrhrcrrrcrrhhrhrhhrrh',
  '  crhrrhrrrcrrhrhrrhrh',
  '   crhhrhrcrrhrhrhrhh',
  '   rhhrhrrrhhrhrhrrh',
  '    rhhhrrhrhrhhhrh',
  '     hhhrhhrhhhhhh',
  '      hrhhhrhhhhh',
  '       hhhrhhhh'
])
const shoe = sprite([
  ' ######',
  '#dmmmww##',
  '#dmmwmgmm##',
  '#wwwwwwwww#',
  ' #########'
])

const planted = sprite([' #######', '#dmmgmmd#', '#dmgggmd#', '#wwwwwww#', ' #######'])
const kicking = sprite([' #######', '#dmgmgmd#', '#mmgwmmm#', '#wwwwwww#', '#d#bbb#d#', ' #d###d#', '  #####'])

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
    if (color === 'y') {
      line('o', x - 2, y + 1, jointX - 1, jointY + 2)
      line('o', jointX - 1, jointY + 2, toX + 1, toY + 2)
      line('l', x, y - 2, jointX, jointY - 2)
      box('t', jointX, jointY - 1, 2)
    }
  }
  const hand = (x: number, y: number): void => {
    frame('a', x - 2, y - 2, 6, 5)
    box('f', x - 1, y - 1, 4, 2)
    if (g.stretch > .45) {
      box('f', x - 1, y - 3, 1, 3)
      box('f', x + 1, y - 4, 1, 3)
      box('f', x + 3, y - 3, 1, 3)
    }
  }
  const running = activity === 'trail'
  const painting = activity === 'studio'
  const pace = running ? gait(g) : null
  const lift = Math.round((pace?.rise ?? 0) * 2)
  const nod = Math.round(g.breath * .6 + g.nod * 4)
  const held = ease(.26, 1, g.write)
  const grab = ease(0, .26, g.write) - held
  const lean = Math.round(5 * g.reach * (1 - g.cup)
    + g.grip * (2 + 3 * Math.cos(g.leaf * Math.PI)) + 3 * grab + 2 * held)
  const x = pace ? 30 + Math.round(pace.sway) : 13 + lean
  const y = running ? 26 - lift : 30 + Math.round(g.breath * .6) - Math.round(g.stretch * 2)

  function jog(step: Step): void {
    const { side, knee, heel, lift, arm } = step
    const ankle = 40 + side * (5 + Math.round(2 * heel))
    const foot = 59 - Math.round(lift * 10)
    limb(side < 0 ? 'b' : 'v', x + 10 + side * 4, y + 13,
      40 + side * 5, y + 23 - Math.round(knee * 4 + heel * 2), ankle, foot)
    if (heel > .25) stamp(kicking, ankle - 4, foot - 2)
    else stamp(planted, ankle - 4, foot)
    const u = g.stretch
    const arc = Math.sin(Math.PI * u)
    const w = x + 10 + side * Math.round(15 + arm * 2 + u + 9 * arc)
    const h = Math.round(mix(y + 8 - arm * 5 + 9 * g.settle, 6, u))
    const elbow = x + 10 + side * Math.round(16 - arm * 2 + 4 * arc)
    limb(side < 0 ? 'o' : 'y', x + 10 + 6 * side, y + 6,
      elbow, Math.round(mix(y + 12 + arm * 2, 19, u)), w, h)
    hand(w, h)
  }

  if (pace) {
    jog(pace.left)
    jog(pace.right)
    const tail = Math.round(Math.sin(time * 9) * 2 * (1 - g.settle))
    line('d', 13, 32 + tail, x + 5, y + 3, 2)
    line('m', 14, 33 + tail, x + 5, y + 4, 1)
    box('g', 15, 33 + tail, 1 + Math.floor(progress * 4), 3)
  } else {
    // Upholstered chair and dangling feet behind the table.
    frame('r', 8, 28, 6, 22)
    box('c', 9, 29, 3, 17)
    frame('c', 9, 49, 5, 15)
    frame('c', 28, 49, 5, 15)
    frame('d', 6, 46, 29, 6)
    box('r', 8, 47, 25, 3)
    box('t', 7, 47, 10)
    box('t', 9, 30, 1, 14)
    box('t', 10, 52, 1, 7)
    box('h', 16, 49, 17, 2)
    frame('b', 25, 43, 18, 8)
    frame('b', 36, 45, 7, 14)
    stamp(shoe, 36, 57)
    limb('v', 22, 44, 34, 46, 33 - nod, 58)
    stamp(shoe, 30 - nod, 58)

    // Far-side fingers rest on the other row of keys or on the book.
    // They pass behind the shoulder and hair on their way up and back.
    const u = g.stretch
    const typing = activity === 'code'
    const farX = Math.round(mix(typing ? 49 : painting ? 31 : 44 - 7 * g.grip, 5, u))
    const farY = Math.round(mix(typing ? 37 + g.tap : painting ? 43 : 34, 7, u))
    limb('o', x + 10, y + 5, Math.round(mix(x + 20, 5, u)),
      Math.round(mix(39, 21, u)), farX - 1, farY)
    hand(farX, farY)
  }

  stamp(hoodie, x, y)
  line('t', x + 1, y + 2, x + 7, y + 3)
  line('l', x + 1, y + 1, x + 6, y + 2)
  line('o', x + 6, y + 8, x + 10, y + 6)
  line('r', x + 5, y + 5, x + 8, y + 6)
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
  stamp(locks, hx, hy + 5)
  line('h', hx + 18, hy + 16, hx + 20 + lock, hy + 21)
  box('r', hx + 18 + lock, hy + 18, 1, 3)
  if (running) {
    box('r', hx + 19, hy + 14, 7, 7)
    for (let j = 0; j < 4; j++) line('h', hx + 20 + 2 * j, hy + 16, hx + 17 + 2 * j, hy + 21)
    box('h', hx + 13, hy + 21, 11, 2)
    box('h', hx + 12, hy + 23, 9)
    frame('d', x + 2, y + 3, 15, 14)
    frame('m', x + 3, y + 9, 13, 7)
    box('d', x + 4, y + 12, 11, 3)
    box('v', x + 4, y + 4, 10)
    box('m', x + 3, y + 4, 1, 4)
    box('g', x + 5, y + 6, 4, 2)
    box('g', x + 10, y + 5, 3, 2)
    return
  }
  const eye = hx + 24
  if (g.blink > .35) box('#', eye - 1, hy + 18, 3)
  else {
    box('#', eye, hy + 16 - Math.round(g.look * 2), 2, 4)
    box('w', eye, hy + 16 - Math.round(g.look * 2))
  }
  box('h', hx + 23, hy + 21, 2)
  box('p', hx + 21, hy + 19, 2)
  if (activity === 'code') {
    line('#', hx + 10, hy + 6, hx + 14, hy + 16, 1)
    line('v', hx + 11, hy + 6, hx + 15, hy + 16)
    frame('b', hx + 11, hy + 14, 10, 9)
    box('v', hx + 13, hy + 15, 5, 6)
    box('l', hx + 15, hy + 17, 3, 2)
  }

  function arms(reach: number, height: number): void {
    const u = g.stretch
    const w = Math.round(mix(reach, 46, u) + Math.sin(Math.PI * u) * 5)
    const h = Math.round(mix(height, 7, u))
    const shoulder = x + 12 + Math.round(lean * .6 + 2 * u)
    const dx = w - 2 - shoulder
    const dy = h - y - 5
    // Advance the shoulder with the torso, then fold at the elbow as the
    // hand comes back. Round joints only once, after projecting the arm.
    const d = Math.max(1, Math.hypot(dx, dy))
    const bend = Math.min(9, Math.sqrt(Math.max(0, 15 ** 2 - d ** 2 / 4))) * (1 - u * .7)
    const ex = Math.round(mix(shoulder + dx * .48 - bend * dy / d, 42, u))
    const ey = Math.round(mix(y + 5 + dy * .48 + bend * dx / d, 24, u))
    limb('y', shoulder, y + 5, ex, ey, w - 2, h)
    box('l', shoulder - 1, y + 3, 3, 2)
    box('l', w - 5, h - 1, 2, 4)
    hand(w, h)
    if (g.grip > .7) box('f', w + 2, h - 1, 2)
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
    const down = ease(0, .72, g.settle)
    const brush = Math.round(mix(28 + g.stroke * 5, 39, down))
    const wrist = Math.round(mix(34 + g.stroke * 3, 39, down))
    const grip = Math.round(mix(43, 51, down))
    line('h', grip - 1, wrist, grip + 13, brush)
    line('h', grip - 1, wrist + 1, grip + 13, brush + 1)
    box('m', grip + 12, brush, 4, 2)
    arms(Math.round(mix(grip, 35, g.releaseBrush)), Math.round(mix(wrist, 44, g.releaseBrush)))
    return
  }

  frame('r', 48, 46, 6, 18)
  frame('r', 76, 46, 6, 18)
  frame('c', 33, 41, 53, 7)
  box('t', 34, 42, 51, 2)
  box('w', 35, 42, 25)
  box('l', 67, 42, 13)
  box('r', 34, 46, 51)
  box('h', 39, 46, 9)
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
    const mugX = Math.round(mix(63, hx + 25, g.cup))
    const mugY = Math.round(mix(32, hy + 21, g.cup) - Math.sin(g.cup * Math.PI) * 3)
    frame('d', mugX - 3, mugY + 2, 6, 5)
    // Pivot at the lip. The far rim rises only once the cup reaches it.
    for (let i = 0; i < 10; i++) {
      const top = mugY - Math.round(i / 4.5 * g.sip)
      box('#', mugX + i, top, 1, 9)
      if (i > 0 && i < 9) {
        box('b', mugX + i, top + 1, 1, 7)
        box('w', mugX + i, top + 1)
      }
    }
    box('m', mugX + 3, mugY + 4 - Math.round(g.sip), 4, 2)
    reach = Math.round(mix(42, mugX - 1, g.reach))
    height = Math.round(mix(37 - tap, mugY + 5, g.reach) - 4 * Math.sin(Math.PI * g.reach))
  } else if (activity === 'library' || activity === 'study') {
    const turn = g.leaf * Math.PI
    if (activity === 'study') {
      for (let i = 0; i < 3; i++) {
        const left = 67 + i % 2 * 2
        frame(['m', 'p', 'v'][i], left, 36 - i * 5, 15, 5)
        box('w', left + 4, 38 - i * 5, 9)
      }
    }
    for (let i = -14; i <= 14; i++) {
      const top = 31 + Math.floor(Math.abs(Math.abs(i) - 7) / 3)
      box('#', 52 + i, top - 1, 1, 40 - top)
      box('w', 52 + i, top, 1, 37 - top)
      if (Math.abs(i) < 13 && Math.abs(i) > 2) box('e', 52 + i, top + 2)
    }
    box('m', 38, 37, 29)
    box('h', 52, 33, 1, 5)
    box('p', 62 - Math.round(progress * 14), 37, 2, 4)
    frame('w', 37, 38, 21, 6)
    box('e', 42, 40, Math.round(1 + 12 * progress))
    if (g.grip > 0) {
      const tipX = 52 + Math.round(Math.cos(turn) * 11)
      const tipY = 33 - Math.round(Math.sin(turn) * 12)
      // Keep the spine fixed and pull the front corner with the fingers.
      // The back of the sheet lags slightly, exposing its reverse.
      const curl = Math.round(Math.sin(turn) * 5)
      if (curl) {
        for (let j = 6; j >= 0; j--) {
          const edge = tipX + Math.round(j * curl / 6)
          const top = tipY - Math.round(j * .66)
          line(j === 6 ? 'h' : j === 5 ? 'a' : 'w', 52, 36 - j, edge, top)
          box(j < 2 ? 'w' : 'e', edge, top)
        }
      }
      reach = Math.round(mix(43, tipX - 2, g.grip))
      height = Math.round(mix(38, tipY, g.grip) - 3 * Math.sin(Math.PI * g.grip))
    } else {
      reach = 43 + Math.round(g.write * (4 + g.scribble * .3))
      height = 38 + Math.round(g.write * Math.sin(time * 10))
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
    reach = Math.round(mix(reach, 56, grab))
    height = Math.round(mix(height, 43, grab))
    const start = Math.round(mix(54, reach - 2, held))
    const top = Math.round(mix(43, height - 8, held))
    const end = Math.round(mix(65, reach + 3, held))
    const nib = Math.round(mix(43, activity === 'cafe' ? 39 : 41, held))
    line('#', start - 1, top - 1, end - 1, nib - 1, 1)
    line(activity === 'study' ? 'l' : 'm', start, top, end, nib)
    box('p', start, top, 2, 2)
  }
  arms(reach, height)
}
