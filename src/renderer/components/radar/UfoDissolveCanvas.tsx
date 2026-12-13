import React, { useEffect, useRef } from 'react'
import { wrapPreviewLines } from '@shared/capture/ufo-scene'
import { canvasFontFamily } from '../../font-presets'

interface UfoDissolveCanvasProps {
  readonly rawText: string
  readonly imageUrl?: string
  readonly onComplete: () => void
}

interface PixelCell {
  readonly ox: number
  readonly oy: number
  readonly nx: number
  readonly ny: number
  readonly phase: number
  readonly coverage: number
  readonly color: string
  readonly dx: number
  readonly dy: number
  readonly curve: number
  done: boolean
  morphSparked: boolean
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  col: string
}

const UFO_COLS = 36
const UFO_ROWS = 18
const UFO_SCALE = 1.5
const UFO_HALF = [
  '..................',
  '............oooooo',
  '..........oogggggg',
  '.........ogggggggg',
  '........ogGGgggggg',
  '........oGGGaaGGGG',
  '........oGGGGGGGGG',
  '....ooooLLLLLLLLLL',
  '..ooLLLLLLLLLLLLLL',
  '.oLMMMMMMMMMMMMMMM',
  'oMMMMMMMMMMMMMMMMM',
  '.ommmmmmmmmmmmmmmm',
  '...ooBBBBBBBBBBBBB',
  '......ooBBBBBBBBBB',
  '.........ooEEEEEEE',
  '...........oEEeeee',
  '.............oeeee',
  '..................'
] as const

const UFO_PALETTE: Readonly<Record<string, string>> = {
  o: '#0F172A',
  g: '#AEF8FF',
  G: '#38BDF8',
  a: '#4ADE80',
  L: '#F8FAFC',
  M: '#64748B',
  m: '#334155',
  B: '#1E293B',
  E: '#22F3E8',
  e: '#E0F7FF'
}

const LAMP_COLS = [5, 11, 17, 23, 29]
const LAMP_COLORS = ['#22F3E8', '#FDE047', '#FF7E5F', '#A78BFA', '#22F3E8']

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t))
}
function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}
function easeInCubic(t: number): number {
  return t * t * t
}
function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

function buildUfoSprite(): HTMLCanvasElement {
  const scale = 2
  const c = document.createElement('canvas')
  c.width = UFO_COLS * scale
  c.height = UFO_ROWS * scale
  const g = c.getContext('2d')
  if (!g) return c
  for (let y = 0; y < UFO_ROWS; y += 1) {
    const half = UFO_HALF[y]!
    for (let x = 0; x < UFO_COLS; x += 1) {
      const ch = x < UFO_COLS / 2 ? half.charAt(x) : half.charAt(UFO_COLS - 1 - x)
      const color = UFO_PALETTE[ch]
      if (!color) continue
      g.fillStyle = color
      g.fillRect(x * scale, y * scale, scale, scale)
    }
  }
  g.fillStyle = '#FFFFFF'
  g.fillRect(13 * scale, 2 * scale, 3 * scale, scale)
  g.fillRect(12 * scale, 3 * scale, 2 * scale, 2 * scale)
  return c
}

export default function UfoDissolveCanvas({
  rawText,
  imageUrl,
  onComplete
}: UfoDissolveCanvasProps): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    const stageW = 480
    const stageH = 236
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(stageW * dpr)
    canvas.height = Math.round(stageH * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false

    const ufoSprite = buildUfoSprite()
    let cancelled = false
    let rafId = 0

    const startAnimation = (loadedImg: HTMLImageElement | null): void => {
      if (cancelled) return

      const isImage = Boolean(loadedImg)
      const lines = isImage ? [] : wrapPreviewLines(rawText || '[剪贴板内容]', 20, 3)

      let boxW: number
      let boxH: number
      let cell: number
      let cleanCanvas: HTMLCanvasElement
      let maskCanvas: HTMLCanvasElement

      if (isImage && loadedImg) {
        boxW = 164
        boxH = 96
        cell = 5
        cleanCanvas = document.createElement('canvas')
        cleanCanvas.width = boxW
        cleanCanvas.height = boxH
        cleanCanvas.getContext('2d')?.drawImage(loadedImg, 0, 0, boxW, boxH)
        maskCanvas = cleanCanvas
      } else {
        const fontSpec = '600 21px ' + canvasFontFamily(canvas, '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif')
        const probe = document.createElement('canvas').getContext('2d')
        let maxW = 0
        if (probe) {
          probe.font = fontSpec
          for (const line of lines) {
            maxW = Math.max(maxW, probe.measureText(line).width)
          }
        }
        const padX = 14
        const padY = 8
        const lineH = 28
        boxW = Math.max(96, Math.min(436, Math.ceil(maxW) + padX * 2))
        boxH = Math.max(42, lines.length * lineH + padY * 2)
        cell = 3

        cleanCanvas = document.createElement('canvas')
        cleanCanvas.width = boxW
        cleanCanvas.height = boxH
        const cg = cleanCanvas.getContext('2d')
        if (cg) {
          cg.font = fontSpec
          cg.textBaseline = 'top'
          cg.textAlign = 'center'
          cg.lineJoin = 'round'
          lines.forEach((line, idx) => {
            const ly = padY + idx * lineH
            cg.save()
            cg.shadowColor = 'rgba(7, 11, 26, 0.78)'
            cg.shadowBlur = 5
            cg.shadowOffsetY = 1
            cg.strokeStyle = 'rgba(11, 18, 32, 0.94)'
            cg.lineWidth = 3.2
            cg.strokeText(line, boxW / 2, ly)
            cg.fillStyle = idx === 0 ? '#FFFFFF' : '#E2F8FF'
            cg.fillText(line, boxW / 2, ly)
            cg.restore()
          })
        }

        maskCanvas = document.createElement('canvas')
        maskCanvas.width = boxW
        maskCanvas.height = boxH
        const mg = maskCanvas.getContext('2d')
        if (mg) {
          mg.font = fontSpec
          mg.textBaseline = 'top'
          mg.textAlign = 'center'
          lines.forEach((line, idx) => {
            mg.fillStyle = idx === 0 ? '#FFF9EB' : '#AEF8F2'
            mg.fillText(line, boxW / 2, padY + idx * lineH)
          })
        }
      }

      const targetX = stageW / 2
      const targetY = 166
      const boxLeft = Math.round(targetX - boxW / 2)
      const boxTop = Math.round(targetY - boxH / 2)
      const hoverX = targetX
      const hoverY = 38

      const maskCtx = maskCanvas.getContext('2d')
      const data = maskCtx ? maskCtx.getImageData(0, 0, boxW, boxH).data : new Uint8ClampedArray()
      const cols = Math.floor(boxW / cell)
      const rows = Math.floor(boxH / cell)
      const cells: PixelCell[] = []
      for (let gy = 0; gy < rows; gy += 1) {
        for (let gx = 0; gx < cols; gx += 1) {
          let r = 0
          let g = 0
          let b = 0
          let a = 0
          let n = 0
          for (let sy = 0; sy < cell; sy += 1) {
            for (let sx = 0; sx < cell; sx += 1) {
              const idx = ((gy * cell + sy) * boxW + gx * cell + sx) * 4
              const alpha = data[idx + 3] ?? 0
              if (alpha < 30) continue
              r += data[idx] ?? 0
              g += data[idx + 1] ?? 0
              b += data[idx + 2] ?? 0
              a += alpha
              n += 1
            }
          }
          if (n === 0) continue
          const coverage = a / (cell * cell * 255)
          if (coverage < (isImage ? 0.35 : 0.22)) continue
          const phase = ((gx * 17 + gy * 11) % 100) / 100
          const nx = cols > 1 ? gx / (cols - 1) : 0.5
          const ny = rows > 1 ? gy / (rows - 1) : 0.5
          cells.push({
            ox: boxLeft + gx * cell,
            oy: boxTop + gy * cell,
            nx,
            ny,
            phase,
            coverage,
            color: isImage
              ? `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`
              : gy % 3 === 0
                ? '#FFF9EB'
                : gx % 2 === 0
                  ? '#B8FAFF'
                  : '#7DF9FF',
            dx: Math.sin(phase * 6.283) * 7,
            dy: -(13 + phase * 14),
            curve: (nx - 0.5) * 40 + Math.sin(phase * 12.566) * 22,
            done: false,
            morphSparked: false
          })
        }
      }
      if (cells.length > 1500) {
        cells.sort((p, q) => q.coverage - p.coverage)
        cells.length = 1500
      }

      const T = {
        flyIn: 280,
        beamOn: 200,
        morphStart: 320,
        morphEnd: 1120,
        peelStart: 1240,
        peelDur: 460,
        suckDur: 680,
        flashStart: 2560,
        flashEnd: 2820,
        end: 2860
      }

      const sparks: Spark[] = []
      const motes = Array.from({ length: 14 }, () => ({
        rx: (Math.random() - 0.5) * 0.9,
        ry: Math.random(),
        speed: 0.009 + Math.random() * 0.012,
        size: Math.random() < 0.5 ? 1.5 : 2
      }))

      const pathPoint = (c: PixelCell, st: number, hx: number, hy: number): [number, number] => {
        const e = easeInCubic(st)
        const sx = c.ox + c.dx
        const sy = c.oy + c.dy
        const u = 1 - e
        const cx = (sx + hx) * 0.5 + c.curve
        const cy = hy + (sy - hy) * 0.32
        const swirl = Math.sin(st * 11 + c.phase * 6.283) * (1 - st) * 10
        return [
          u * u * sx + 2 * u * e * cx + e * e * hx + swirl,
          u * u * sy + 2 * u * e * cy + e * e * hy
        ]
      }

      const drawUfo = (x: number, y: number, tilt: number, absorb: number, tick: number): void => {
        const w = UFO_COLS * UFO_SCALE
        const h = UFO_ROWS * UFO_SCALE
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(tilt)
        const halo = ctx.createRadialGradient(0, 2, 2, 0, 2, 28)
        halo.addColorStop(0, `rgba(34, 243, 232, ${(0.2 + absorb * 0.34).toFixed(3)})`)
        halo.addColorStop(1, 'rgba(34, 243, 232, 0)')
        ctx.fillStyle = halo
        ctx.fillRect(-32, -24, 64, 48)

        ctx.shadowColor = 'rgba(34, 243, 232, 0.72)'
        ctx.shadowBlur = 5 + absorb * 8
        ctx.drawImage(ufoSprite, -w / 2, -h / 2, w, h)
        ctx.shadowBlur = 0

        for (let i = 0; i < LAMP_COLS.length; i += 1) {
          const lx = LAMP_COLS[i]! * UFO_SCALE - w / 2
          const on = ((tick / 520 + i * 0.2) % 1) < 0.44
          ctx.globalAlpha = on ? 1 : 0.3
          ctx.fillStyle = LAMP_COLORS[i % LAMP_COLORS.length]!
          ctx.fillRect(lx, 0.5, 3, 2.5)
          if (on) {
            ctx.globalAlpha = 1
            ctx.fillStyle = '#FFFFFF'
            ctx.fillRect(lx + 0.75, 1, 1.5, 1.5)
          }
        }
        if (absorb > 0.01) {
          const glowAlpha = Math.min(1, absorb * 1.35)
          const bloom = ctx.createRadialGradient(0, 12, 1, 0, 12, 13)
          bloom.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * glowAlpha).toFixed(3)})`)
          bloom.addColorStop(0.5, `rgba(125, 249, 255, ${(0.55 * glowAlpha).toFixed(3)})`)
          bloom.addColorStop(1, 'rgba(34, 243, 232, 0)')
          ctx.fillStyle = bloom
          ctx.fillRect(-14, -2, 28, 25)
        }
        ctx.restore()
      }

      const startAt = performance.now()
      const drawCell = Math.max(1.5, cell - 0.45)
      const trailSize = Math.max(1.2, cell * 0.5)

      const frame = (now: number): void => {
        if (cancelled) return
        const elapsed = now - startAt
        ctx.clearRect(0, 0, stageW, stageH)

        const flyP = easeOutCubic(clamp01(elapsed / T.flyIn))
        const ufoX = hoverX
        const ufoY = -22 + (hoverY + 22) * flyP + Math.sin(elapsed / 180) * 2
        const tilt = (1 - flyP) * -0.15 + Math.sin(elapsed / 420) * 0.025
        const beam = easeOutCubic(clamp01((elapsed - T.beamOn) / 200))
        const hatchX = ufoX
        const hatchY = ufoY + 13

        // Volumetric holographic tractor beam (wraps floating text cleanly, zero box)
        if (beam > 0.02) {
          const topY = hatchY - 1
          const botY = boxTop + boxH + 14
          const spreadHalf = Math.min(boxW * 0.55 + 14, 224)
          const beamGrad = ctx.createLinearGradient(0, topY, 0, botY)
          beamGrad.addColorStop(0, `rgba(125, 249, 255, ${(0.44 * beam).toFixed(3)})`)
          beamGrad.addColorStop(0.55, `rgba(34, 243, 232, ${(0.15 * beam).toFixed(3)})`)
          beamGrad.addColorStop(1, 'rgba(34, 243, 232, 0.01)')

          ctx.save()
          ctx.beginPath()
          ctx.moveTo(ufoX - 5.5, topY)
          ctx.lineTo(ufoX + 5.5, topY)
          ctx.lineTo(ufoX + spreadHalf, botY)
          ctx.lineTo(ufoX - spreadHalf, botY)
          ctx.closePath()
          ctx.fillStyle = beamGrad
          ctx.fill()
          ctx.clip()

          for (let ri = 0; ri < 4; ri += 1) {
            const rp = 1 - ((elapsed * 0.00095 + ri * 0.25) % 1)
            const ry = topY + (botY - topY) * rp
            const rw = 6 + (spreadHalf - 6) * rp
            ctx.strokeStyle = `rgba(224, 247, 255, ${((1 - rp) * 0.34 * beam).toFixed(3)})`
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.ellipse(ufoX, ry, rw, Math.max(2, rw * 0.11), 0, 0, Math.PI * 2)
            ctx.stroke()
          }
          for (const mt of motes) {
            mt.ry -= mt.speed
            if (mt.ry < 0) {
              mt.ry = 1
              mt.rx = (Math.random() - 0.5) * 0.9
            }
            const my = topY + (botY - topY) * mt.ry
            const mx = ufoX + mt.rx * (6 + (spreadHalf - 6) * mt.ry)
            ctx.fillStyle = `rgba(255, 255, 255, ${(0.55 * beam * (1 - Math.abs(mt.ry - 0.5))).toFixed(2)})`
            ctx.fillRect(Math.round(mx), Math.round(my), mt.size, mt.size)
          }
          ctx.restore()
        }

        // Smooth original floating text (no box!) on the right side of the pixel-crystallization wave
        const morphP = easeInOutQuad(clamp01((elapsed - T.morphStart) / (T.morphEnd - T.morphStart)))
        const waveX = boxLeft - 14 + (boxW + 28) * morphP
        if (morphP < 1 && waveX < boxLeft + boxW) {
          const clipLeft = Math.max(boxLeft, waveX)
          ctx.save()
          ctx.beginPath()
          ctx.rect(clipLeft, boxTop - 4, boxLeft + boxW - clipLeft + 4, boxH + 8)
          ctx.clip()
          ctx.globalAlpha = clamp01(elapsed / 180)
          ctx.drawImage(cleanCanvas, boxLeft, boxTop)
          ctx.restore()
        }

        // Crisp vertical holo-quantizer laser front
        if (elapsed >= T.morphStart && elapsed <= T.morphEnd + 50) {
          const laserFade = elapsed > T.morphEnd ? clamp01(1 - (elapsed - T.morphEnd) / 50) : 1
          const lx = Math.max(boxLeft - 2, Math.min(boxLeft + boxW + 2, waveX))
          ctx.save()
          ctx.globalAlpha = laserFade
          const haloScan = ctx.createLinearGradient(lx - 16, 0, lx + 4, 0)
          haloScan.addColorStop(0, 'rgba(34, 243, 232, 0)')
          haloScan.addColorStop(0.75, 'rgba(125, 249, 255, 0.35)')
          haloScan.addColorStop(1, 'rgba(255, 255, 255, 0.78)')
          ctx.fillStyle = haloScan
          ctx.fillRect(lx - 16, boxTop - 4, 20, boxH + 8)
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(Math.round(lx), boxTop - 5, 2, boxH + 10)
          ctx.fillStyle = '#FDE047'
          ctx.fillRect(Math.round(lx) - 1, boxTop - 7, 4, 3)
          ctx.fillRect(Math.round(lx) - 1, boxTop + boxH + 4, 4, 3)
          ctx.restore()
        }

        // Pixel-art crystallization -> Peel off with afterimage -> Vortex absorb
        let absorbed = 0
        if (elapsed >= T.morphStart) {
          for (const c of cells) {
            const morphLocal = clamp01((waveX - c.ox) / 22)
            if (morphLocal <= 0) continue

            if (morphLocal < 1 && !c.morphSparked && Math.random() < 0.08) {
              c.morphSparked = true
              sparks.push({
                x: c.ox,
                y: c.oy,
                vx: (Math.random() - 0.5) * 1.1,
                vy: -0.5 - Math.random() * 0.9,
                life: 0.75,
                col: '#7DF9FF'
              })
            }

            if (elapsed < T.peelStart) {
              ctx.globalAlpha = morphLocal
              ctx.fillStyle = 'rgba(11, 18, 32, 0.76)'
              ctx.fillRect(c.ox + 1, c.oy + 1, drawCell, drawCell)
              ctx.fillStyle = morphLocal < 0.55 ? '#FFFFFF' : morphLocal < 0.85 ? '#7DF9FF' : c.color
              ctx.fillRect(c.ox, c.oy, drawCell, drawCell)
              continue
            }

            const peelDelay = c.nx * 250 + c.ny * 100 + c.phase * 95
            const lt = elapsed - T.peelStart - peelDelay
            if (lt < 0) {
              const preJitter = lt > -95 ? Math.sin(elapsed * 0.06 + c.phase * 12) * 0.8 : 0
              ctx.globalAlpha = 1
              ctx.fillStyle = 'rgba(11, 18, 32, 0.76)'
              ctx.fillRect(c.ox + 1, c.oy + 1 + preJitter, drawCell, drawCell)
              ctx.fillStyle = lt > -80 ? '#B8FAFF' : c.color
              ctx.fillRect(c.ox, c.oy + preJitter, drawCell, drawCell)
              continue
            }

            const ghostAlpha = 0.28 * (1 - clamp01(lt / 360))
            if (ghostAlpha > 0.02) {
              ctx.globalAlpha = ghostAlpha
              ctx.fillStyle = '#38BDF8'
              ctx.fillRect(c.ox, c.oy, drawCell, drawCell)
            }

            if (lt < T.peelDur) {
              const pt = easeOutCubic(clamp01(lt / T.peelDur))
              const px = Math.round(c.ox + c.dx * pt)
              const py = Math.round(c.oy + c.dy * pt)
              ctx.globalAlpha = 1
              ctx.fillStyle = 'rgba(11, 18, 32, 0.45)'
              ctx.fillRect(px + 1, py + 1, drawCell, drawCell)
              ctx.fillStyle = pt < 0.35 ? '#FFFFFF' : pt < 0.7 ? '#7DF9FF' : c.color
              ctx.fillRect(px, py, drawCell, drawCell)
              continue
            }

            const st = (lt - T.peelDur) / T.suckDur
            if (st >= 1) {
              absorbed += 1
              if (!c.done) {
                c.done = true
                if (Math.random() < 0.45) {
                  sparks.push({
                    x: hatchX + (Math.random() - 0.5) * 9,
                    y: hatchY + (Math.random() - 0.5) * 3,
                    vx: (Math.random() - 0.5) * 1.9,
                    vy: 0.3 + Math.random() * 1.1,
                    life: 0.9,
                    col: Math.random() < 0.5 ? '#FDE047' : '#7DF9FF'
                  })
                }
              }
              continue
            }

            const [t1x, t1y] = pathPoint(c, Math.max(0, st - 0.11), hatchX, hatchY)
            ctx.globalAlpha = 0.18
            ctx.fillStyle = '#38BDF8'
            ctx.fillRect(Math.round(t1x), Math.round(t1y), trailSize, trailSize)
            const [t2x, t2y] = pathPoint(c, Math.max(0, st - 0.055), hatchX, hatchY)
            ctx.globalAlpha = 0.44
            ctx.fillStyle = '#7DF9FF'
            ctx.fillRect(Math.round(t2x), Math.round(t2y), trailSize, trailSize)
            const [px, py] = pathPoint(c, st, hatchX, hatchY)
            ctx.globalAlpha = 1
            ctx.fillStyle = st > 0.65 ? '#FFFFFF' : st > 0.35 ? '#7DF9FF' : c.color
            const sz = st < 0.35 ? drawCell : st < 0.72 ? drawCell * 0.78 : Math.max(1.2, drawCell * 0.52)
            ctx.fillRect(Math.round(px), Math.round(py), sz, sz)
          }
          ctx.globalAlpha = 1
        }

        for (let si = sparks.length - 1; si >= 0; si -= 1) {
          const sk = sparks[si]!
          sk.x += sk.vx
          sk.y += sk.vy
          sk.life -= 0.068
          if (sk.life <= 0) {
            sparks.splice(si, 1)
            continue
          }
          ctx.globalAlpha = clamp01(sk.life)
          ctx.fillStyle = sk.col
          ctx.fillRect(Math.round(sk.x), Math.round(sk.y), 2, 2)
        }
        ctx.globalAlpha = 1

        if (elapsed >= T.flashStart && elapsed <= T.flashEnd) {
          const bp = easeOutCubic(clamp01((elapsed - T.flashStart) / (T.flashEnd - T.flashStart)))
          ctx.save()
          ctx.globalAlpha = 1 - bp
          ctx.strokeStyle = bp < 0.5 ? '#FFFFFF' : '#FDE047'
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.ellipse(hatchX, hatchY, 5 + bp * 20, 2 + bp * 7, 0, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }

        const glow = cells.length > 0 ? absorbed / cells.length : 0
        drawUfo(ufoX, ufoY, tilt, glow, elapsed)

        if (elapsed < T.end) {
          rafId = window.requestAnimationFrame(frame)
        } else {
          onCompleteRef.current()
        }
      }

      rafId = window.requestAnimationFrame(frame)
    }

    if (imageUrl) {
      const img = new Image()
      img.onload = () => startAnimation(img)
      img.onerror = () => startAnimation(null)
      img.src = imageUrl
    } else {
      startAnimation(null)
    }

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [rawText, imageUrl])

  return (
    <canvas
      ref={canvasRef}
      className="ufo-dissolve-canvas"
      width={480}
      height={236}
      aria-label="UFO 像素剥离吸收动画"
    />
  )
}
