import type { FocusScene } from './scenes'

// Palette-indexed sprites use one canvas pixel per character. Batch adjacent
// pixels of the same colour once, outside the animation loop.
const palette: Record<string, string> = {
  '#': '#292339', h: '#542f42', r: '#88423b', c: '#b65a3f', t: '#ef8952',
  a: '#ea986e', f: '#ffd6a1', p: '#f58473', w: '#fff4cf',
  o: '#cd592c', y: '#ffad32', l: '#ffe075', d: '#275564', m: '#40ad91', g: '#b4f28a',
  b: '#444275', v: '#6d7bb1', e: '#abacbc'
}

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
export function drawCompanion(ctx: CanvasRenderingContext2D, activity: FocusScene, time: number, progress: number): void {
  const box = (color: string, x: number, y: number, w = 1, h = 1): void => {
    ctx.fillStyle = palette[color]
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
  const stride = Math.sin(time * 6)
  const lift = Math.round(Math.abs(stride) * 2)
  const nod = Math.sin(time * 2) >= 0 ? 1 : 0
  const x = running ? 30 : 13
  const y = running ? 26 - lift : 30

  function jog(side: number): void {
    const swing = Math.round(stride * side * 10)
    const recovery = Math.round(Math.max(0, side * Math.cos(time * 6)) * 8)
    const knee = y + 22 - Math.max(0, Math.round(swing / 2)) - Math.floor(recovery / 2)
    const foot = 59 - lift - Math.max(0, -swing) - recovery
    const ankle = 39 + swing * 2 - recovery
    limb(side < 0 ? 'b' : 'v', 40, y + 13, 44 + swing, knee, ankle, foot)
    stamp(shoe, ankle - 3, foot)
    const wrist = 45 - swing
    limb(side < 0 ? 'o' : 'y', 42, y + 6, 39 - swing, y + 12, wrist, y + 9 + Math.round(swing / 3))
    hand(wrist + 2, y + 8 + Math.round(swing / 3))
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
  const hx = x + (running ? 4 : 1)
  const hy = y - 23 + (running ? 0 : nod)
  stamp(head, hx, hy)
  for (const eye of [18, 24]) {
    if (time % 4.7 > 4.48) box('#', hx + eye - 1, hy + 18, 3)
    else {
      box('#', hx + eye, hy + 16, 2, 4)
      box('w', hx + eye, hy + 16)
    }
  }
  box('h', hx + 21, hy + 21, 2)
  if (running) {
    jog(1)
    return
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
    const brush = 29 + Math.round(Math.sin(time * 2) * 4)
    line('h', 38, 35, 56, brush)
    line('h', 38, 36, 56, brush + 1)
    box('m', 55, brush, 4, 2)
    const wrist = 35 + Math.round((brush - 35) / 3)
    limb('y', 25, 35, 31, 40, 41, wrist)
    hand(44, wrist)
    return
  }

  frame('r', 48, 46, 6, 18)
  frame('r', 76, 46, 6, 18)
  frame('c', 33, 41, 53, 7)
  box('t', 34, 42, 51, 2)
  box('w', 35, 42, 25)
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
    const tap = Math.round(Math.sin(time * 10))
    limb('o', 31, 35, 38, 36, 47, 37 + tap)
    hand(50, 37 + tap)
    height = 37 - tap
  } else if (activity === 'library') {
    const turn = Math.max(0, time % 6 - 4.5) / 1.5 * Math.PI
    for (let i = -15; i <= 15; i++) {
      const top = 34 + Math.floor(Math.abs(Math.abs(i) - 7) / 3)
      box('#', 55 + i, top - 1, 1, 43 - top)
      box('w', 55 + i, top, 1, 40 - top)
      if (Math.abs(i) < 13 && Math.abs(i) > 2) box('e', 55 + i, top + 2)
    }
    box('m', 40, 40, 31)
    box('h', 55, 36, 1, 5)
    box('p', 62 - Math.round(progress * 14), 40, 2, 4)
    if (turn > 0) {
      const tipX = 55 + Math.round(Math.cos(turn) * 14)
      const tipY = 35 - Math.round(Math.sin(turn) * 14)
      line('h', 54, 34, tipX - 1, tipY - 1, 1)
      line('w', 55, 35, tipX, tipY)
    }
    height = 37 + nod
  } else {
    if (activity === 'study') {
      for (let i = 0; i < 3; i++) {
        const left = 66 + i % 2 * 2
        frame(['m', 'p', 'v'][i], left, 36 - i * 5, 15, 5)
        box('w', left + 4, 38 - i * 5, 9)
      }
    } else {
      frame('w', 77, 32, 6, 7)
      frame('r', 68, 31, 11, 10)
      box('w', 69, 32, 9)
      for (let i = 0; i < 9; i++) box('w', 73 + Math.round(Math.sin(i * .6 + time * 2)), 21 + i)
    }
    frame('w', 36, 36, 27, 7)
    for (let row = 0; row < 3; row++) {
      const width = Math.min(21, Math.floor(progress * 63) - 21 * row)
      if (width > 0) box('v', 39, 37 + row * 2, width)
    }
    reach = 46 + Math.round(time % 2.5 * 2)
    height = 36 + Math.round(Math.sin(time * 12))
    line('#', reach - 3, height - 9, reach + 2, 39, 1)
    line(activity === 'study' ? 'l' : 'm', reach - 2, height - 8, reach + 3, 39)
    box('p', reach - 2, height - 8, 2, 2)
  }
  limb('y', 25, 35, 29, 41, reach - 3, height)
  box('l', 24, 33, 3, 2)
  box('o', 28, 43, 4)
  box('l', reach - 5, height - 1, 2, 4)
  hand(reach, height)
}
