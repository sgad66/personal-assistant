import { animalSprite, drawMyth } from './animals'
import { atmosphere, backdrop, box, oval, sparkle, type Climate } from './landscape'
import { flow, terrainSprite } from './terrain'
import type { buildWorld } from './world'

type World = ReturnType<typeof buildWorld>
interface Hit { index: number; x: number; y: number; rx: number; ry: number }

export function createScene(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d', { alpha: false })!
  const sprites = new Map<string, HTMLCanvasElement>()
  const flight = document.createElement('canvas')
  flight.width = 82
  flight.height = 48
  const sky = flight.getContext('2d')!
  sky.translate(41, 24)
  const ground = new Map<number, ReturnType<typeof terrainSprite>>()
  let background: HTMLCanvasElement
  let previous = ''
  let cx = 0, cy = 0
  const hits: Hit[] = []

  function resize() {
    const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    const minHeight = canvas.clientHeight < 420 ? 236 : 220
    const w = Math.max(384, 2 * Math.round(minHeight / 2 * ratio))
    const h = Math.max(minHeight, 2 * Math.round(192 / Math.max(.25, ratio)))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    // A new collection can reuse an already sized canvas (also in StrictMode).
    cx = w / 2 - 192
    cy = h / 2 - 104
    c.imageSmoothingEnabled = false
  }

  function draw(world: World, climate: Climate, amount: number, time: number, focus: number) {
    const { width, height } = canvas
    const newest = world.entries[Math.ceil(amount) - 1]
    const index = newest?.island ?? 0
    const key = [index, width, height, climate.light, climate.season, climate.weather].join('/')
    if (key !== previous) {
      previous = key
      background = backdrop(width, height, climate, index)
      ground.clear()
    }
    c.drawImage(background, 0, 0)
    c.save()
    c.translate(cx, cy)
    hits.length = 0
    for (const entry of world.islands[index].residents) {
      if (entry.index >= amount) continue
      const { name, size, phase } = entry
      const age = Math.min(1, amount - entry.index)
      const growth = 1 - (1 - age) ** 3
      const t = time + phase * 30
      const scale = size < 4 ? 1 + .1 * (size - 1) : .86 + .08 * (size - 4)
      let { x, y } = entry
      let rx: number, ry: number
      c.save()
      if (entry.type === 'terrain') {
        let sprite = ground.get(entry.index)
        if (!sprite) {
          sprite = terrainSprite(entry.name, climate.season, phase)
          ground.set(entry.index, sprite)
        }
        c.translate(x, y)
        c.scale(scale, scale * growth)
        c.drawImage(sprite.image, -33, -61)
        flow(c, entry.name, t)
        rx = sprite.radius * scale
        ry = sprite.height * scale * growth / 2
        y -= ry
      } else if (entry.name === '青龙' || entry.name === '凤凰') {
        x += Math.round(Math.sin(t * .58) * 11)
        y += Math.round(Math.sin(t * 1.8) * 3 - (1 - growth) * 12)
        c.translate(x, y)
        c.scale((phase < .5 ? -1 : 1) * scale * growth, scale * growth)
        sky.clearRect(-41, -24, 82, 48)
        drawMyth(sky, entry.name, t)
        c.drawImage(flight, -41, -24)
        rx = (name === '青龙' ? 35 : 26) * scale
        ry = 13 * scale
      } else {
        const stride = Math.sin(t * .87)
        const walking = Math.abs(stride) < .8
        const step = walking ? Math.round(Math.sin(t * 11)) : 0
        const blink = t % 4 < .13
        const pose = name + step + blink
        let sprite = sprites.get(pose)
        if (!sprite) {
          sprite = animalSprite(entry.name, step, blink)
          sprites.set(pose, sprite)
        }
        const hopping = name === '雪兔' || name === '青蛙'
        const lift = hopping && walking ? Math.max(0, Math.sin(t * 7)) * 4 : step === 1 ? 1 : 0
        x += Math.round(Math.max(-.8, Math.min(.8, stride)) * (size < 4 ? 7 : 5))
        rx = sprite.width * scale / 2
        ry = sprite.height * scale / 2
        oval(c, '#18255454', x, y, rx * .87 * growth, 1 + size * .2)
        y -= Math.round(lift + 10 * Math.sin(age * Math.PI))
        c.translate(x, y)
        c.scale((Math.cos(t * .87) < 0 ? -1 : 1) * scale * growth, scale * growth)
        c.drawImage(sprite, -Math.floor(sprite.width / 2), -sprite.height)
        y -= ry
      }
      c.restore()
      hits.push({ index: entry.index, x, y, rx, ry })
      if (age < 1) {
        for (let i = 0; i < size + 4; i++) {
          const angle = i * 2.4
          sparkle(c, x + Math.cos(angle) * (rx + age * 9), y + Math.sin(angle) * ry - age * 13,
            size > 3 ? '#ffcf53' : '#abfff5', age < .75 ? 2 : 1)
        }
      }
    }
    atmosphere(c, width, height, time, climate)
    const pin = hits.find(hit => hit.index === focus)
    if (pin) {
      const y = pin.y - pin.ry - 7 + Math.round(Math.sin(time * 4))
      for (let j = 0; j < 5; j++) {
        box(c, '#422546', pin.x + j - 4, y + j, 9 - j * 2)
        if (j < 4) box(c, '#ffde52', pin.x + j - 3, y + j, 7 - j * 2)
      }
      box(c, '#fff6c5', pin.x - 3, y, 7)
    }
    c.restore()
  }

  function pick(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect()
    const x = (clientX - rect.left) * canvas.width / rect.width - cx
    const y = (clientY - rect.top) * canvas.height / rect.height - cy
    // Select in reverse painting order, with some tolerance around tiny animals.
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]
      if (((x - h.x) / (h.rx + 2)) ** 2 + ((y - h.y) / (h.ry + 3)) ** 2 <= 1.15) return h.index
    }
    return -1
  }
  return { resize, draw, pick }
}
