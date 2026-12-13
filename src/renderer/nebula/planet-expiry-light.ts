import { clamp, lerp } from './orbit-math'
import { dustLight, type ExpiryFrame } from './planet-expiry'

const TAU = Math.PI * 2

// The caller sets the local origin and additive blending. Use a narrow hot centre
// and a much softer falloff instead of blurring the whole canvas.
function glow(ctx: CanvasRenderingContext2D, rx: number, ry: number, color: string, intensity: number): void {
  ctx.save()
  ctx.scale(rx, ry)
  ctx.globalAlpha *= intensity
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, color)
  g.addColorStop(0.2, `${color}ad`)
  g.addColorStop(0.55, `${color}35`)
  g.addColorStop(1, `${color}00`)
  ctx.fillStyle = g
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

/** A pair of grazing highlights spiral onto the limb as the progress arc recedes. */
export function drawChargingRim(ctx: CanvasRenderingContext2D, r: number, exit: ExpiryFrame): void {
  const { collapse } = exit
  const spin = collapse * 3.8
  const sweep = ctx.createConicGradient(spin, 0, 0)
  for (const start of [0, 0.5]) {
    sweep.addColorStop(start, '#779dff00')
    sweep.addColorStop(start + 0.26, '#6385ff66')
    sweep.addColorStop(start + 0.42, '#71edffde')
    sweep.addColorStop(start + 0.46, '#ffffff')
    sweep.addColorStop(start + 0.5, '#779dff00')
  }
  ctx.strokeStyle = sweep
  ctx.beginPath()
  ctx.arc(0, 0, r * lerp(1.48, 1, collapse), 0, TAU)
  ctx.lineWidth = clamp(r * 0.22, 2, 7)
  ctx.globalAlpha *= 0.22
  ctx.stroke()
  ctx.lineWidth = 1.1
  ctx.globalAlpha /= 0.22
  ctx.stroke()
}

/** Local x follows increasing time on the projected orbit. */
export function drawCoreFlare(ctx: CanvasRenderingContext2D, r: number, exit: ExpiryFrame): void {
  const { core, flare, pulse } = exit
  const span = clamp(r, 12, 56)
  glow(ctx, span * 3.1, span * 2.35, '#4834cd', core * 0.48)
  glow(ctx, span * 1.38, span * 1.38, '#379cff', core * 0.69)
  glow(ctx, span * 0.53, span * 0.53, '#e1fdff', core)
  if (!flare) return

  const reach = span * (1.1 + 3.9 * Math.sqrt(flare))
  glow(ctx, reach, span * 0.32, '#406bff', flare * 0.86)
  glow(ctx, reach, 1.3, '#b9fbff', flare)
  glow(ctx, 1.25, span * 1.65, '#8defff', flare * 0.88)
  glow(ctx, span * 0.28, span * 0.28, '#ffffff', flare)
  ctx.save()
  ctx.rotate(0.71 + pulse * 0.7)
  glow(ctx, span * 1.13, 0.9, '#98b8ff', flare * 0.72)
  glow(ctx, 0.9, span * 1.13, '#98b8ff', flare * 0.72)
  ctx.restore()
}

export function drawTangentDust(
  ctx: CanvasRenderingContext2D,
  r: number,
  exit: ExpiryFrame,
  random: () => number
): void {
  const { pulse } = exit
  const offset = random() * TAU
  const drift = clamp(r * 3.1, 23, 108)
  const count = 16
  for (let i = 0; i < count; i++) {
    const phase = offset + i * 2.399963 // golden angle
    const distance = r * exit.scale * Math.sqrt((i + 0.5) / count)
    const speed = 0.36 + 0.76 * random()
    const size = 0.48 + random() * 0.68
    const { bright, opacity, glint } = dustLight(pulse, i)
    if (!opacity) continue
    const x = Math.cos(phase) * distance + drift * speed * pulse * (1.55 - 0.55 * pulse)
    const y = Math.sin(phase) * distance
    const tail = Math.min(10, drift * 0.19) * speed * Math.sin(Math.PI * Math.sqrt(pulse))
    const color = bright ? '#84efff' : i % 2 ? '#7aafff' : '#baa6ff'
    ctx.save()
    ctx.translate(x, y)
    ctx.globalAlpha *= opacity
    const streak = ctx.createLinearGradient(-tail, 0, 0, 0)
    streak.addColorStop(0, `${color}00`)
    streak.addColorStop(0.72, color)
    streak.addColorStop(1, '#ffffff')
    ctx.fillStyle = streak
    ctx.beginPath()
    ctx.moveTo(-tail, 0)
    ctx.lineTo(0, -size)
    ctx.lineTo(0, size)
    ctx.fill()
    const head = size + glint * 0.52
    glow(ctx, head * 4, head * 3, color, 0.55)
    glow(ctx, head * 1.45, head * 1.45, '#ffffff', 1)
    if (bright) {
      const tip = head * (2.5 + glint * 4)
      glow(ctx, tip, 0.84, '#eaffff', 1)
      glow(ctx, 0.84, tip * 0.76, '#eaffff', 1)
    }
    ctx.restore()
  }
}
