import React, { useEffect, useRef } from 'react'
import { wrapPreviewLines } from '@shared/capture/ufo-scene'

interface ClassicExtractCanvasProps {
  readonly rawText: string
  readonly imageUrl?: string
  readonly theme: 'light' | 'dark'
  readonly onComplete: () => void
}

interface ClassicPalette {
  readonly cardBg: string
  readonly cardBorder: string
  readonly cardShadow: string
  readonly ink: string
  readonly muted: string
  readonly accent: string
  readonly accentGlow: string
  readonly wash: string
  readonly underline: string
  readonly cropMark: string
  readonly divider: string
  readonly imgBg: string
}

interface DustMote {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  life: number
}

const LIGHT_PALETTE: ClassicPalette = {
  cardBg: '#FAF9F6',
  cardBorder: 'rgba(25, 24, 22, 0.14)',
  cardShadow: 'rgba(20, 18, 16, 0.14)',
  ink: '#191816',
  muted: '#847F77',
  accent: '#E06D53',
  accentGlow: 'rgba(224, 109, 83, 0.34)',
  wash: 'rgba(224, 109, 83, 0.16)',
  underline: 'rgba(224, 109, 83, 0.42)',
  cropMark: 'rgba(224, 109, 83, 0.52)',
  divider: 'rgba(25, 24, 22, 0.08)',
  imgBg: '#F4F2ED'
}

const DARK_PALETTE: ClassicPalette = {
  cardBg: '#1B1B1F',
  cardBorder: 'rgba(255, 255, 255, 0.15)',
  cardShadow: 'rgba(0, 0, 0, 0.45)',
  ink: '#F2F1EC',
  muted: '#8E8A82',
  accent: '#EE826B',
  accentGlow: 'rgba(238, 130, 107, 0.36)',
  wash: 'rgba(238, 130, 107, 0.18)',
  underline: 'rgba(238, 130, 107, 0.46)',
  cropMark: 'rgba(238, 130, 107, 0.58)',
  divider: 'rgba(255, 255, 255, 0.08)',
  imgBg: '#222227'
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function drawCropMarks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  inset: number,
  color: string,
  alpha: number
): void {
  if (alpha <= 0.01) return
  const x0 = x + inset
  const y0 = y + inset
  const x1 = x + w - inset
  const y1 = y + h - inset

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = 1.25
  ctx.lineCap = 'round'

  ctx.beginPath()
  // Top-left
  ctx.moveTo(x0, y0 + len)
  ctx.lineTo(x0, y0)
  ctx.lineTo(x0 + len, y0)
  // Top-right
  ctx.moveTo(x1 - len, y0)
  ctx.lineTo(x1, y0)
  ctx.lineTo(x1, y0 + len)
  // Bottom-left
  ctx.moveTo(x0, y1 - len)
  ctx.lineTo(x0, y1)
  ctx.lineTo(x0 + len, y1)
  // Bottom-right
  ctx.moveTo(x1 - len, y1)
  ctx.lineTo(x1, y1)
  ctx.lineTo(x1, y1 - len)
  ctx.stroke()
  ctx.restore()
}

export default function ClassicExtractCanvas({
  rawText,
  imageUrl,
  theme,
  onComplete
}: ClassicExtractCanvasProps): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      const timer = window.setTimeout(() => onCompleteRef.current(), 120)
      return () => window.clearTimeout(timer)
    }

    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    const stageW = 480
    const stageH = 210
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(stageW * dpr)
    canvas.height = Math.round(stageH * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true

    const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
    let cancelled = false
    let rafId = 0

    const startAnimation = (loadedImg: HTMLImageElement | null): void => {
      if (cancelled) return

      const isImage = Boolean(loadedImg)
      const lines = isImage ? [] : wrapPreviewLines(rawText || '剪贴板内容', 22, 3)

      const fontSpec = '500 16.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif'
      const headerFont = '600 10.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif'
      const statusFont = '500 10.5px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif'

      ctx.font = fontSpec
      const lineWidths = lines.map((line) => ctx.measureText(line).width)
      const maxLineW = lineWidths.reduce((acc, w) => Math.max(acc, w), 0)

      const padX = 24
      const headerH = 34
      const lineH = 28
      const bodyPadTop = 14
      const bodyPadBottom = 18

      const slipW = isImage
        ? 300
        : Math.max(264, Math.min(436, Math.ceil(maxLineW) + padX * 2))
      const slipH = isImage
        ? headerH + bodyPadTop + 98 + bodyPadBottom
        : headerH + bodyPadTop + Math.max(1, lines.length) * lineH + bodyPadBottom

      const slipX = Math.round((stageW - slipW) / 2)
      const baseSlipY = Math.round((stageH - slipH) / 2)

      const motes: DustMote[] = []
      let lastMoteAt = 0

      const T = {
        enterEnd: 280,
        sweepStart: 260,
        sweepEnd: 1120,
        sealEnd: 1620
      }

      const startAt = performance.now()

      const frame = (now: number): void => {
        if (cancelled) return
        const elapsed = now - startAt
        ctx.clearRect(0, 0, stageW, stageH)

        const enterP = easeOutCubic(clamp01(elapsed / T.enterEnd))
        const slipY = baseSlipY + (1 - enterP) * 14
        const cardAlpha = enterP

        ctx.save()
        ctx.globalAlpha = cardAlpha

        // Soft warm editorial card shadow & surface
        ctx.save()
        ctx.shadowColor = palette.cardShadow
        ctx.shadowBlur = 24
        ctx.shadowOffsetY = 8
        drawRoundedRectPath(ctx, slipX, slipY, slipW, slipH, 16)
        ctx.fillStyle = palette.cardBg
        ctx.fill()
        ctx.restore()

        // Hairline card border
        drawRoundedRectPath(ctx, slipX, slipY, slipW, slipH, 16)
        ctx.strokeStyle = palette.cardBorder
        ctx.lineWidth = 1
        ctx.stroke()

        // Corner crop marks (tighten gently during extraction)
        const sweepAll = clamp01((elapsed - T.sweepStart) / (T.sweepEnd - T.sweepStart))
        const cropInset = 9 - sweepAll * 1.5
        drawCropMarks(ctx, slipX, slipY, slipW, slipH, 8, cropInset, palette.cropMark, 0.85 * enterP)

        // Header row: breathing coral dot + EXCERPT label + live status
        const dotX = slipX + padX + 3
        const dotY = slipY + 20
        const pulse = elapsed < T.sweepEnd ? 0.85 + 0.2 * Math.sin(elapsed * 0.008) : 1

        ctx.beginPath()
        ctx.arc(dotX, dotY, 3.2 * pulse, 0, Math.PI * 2)
        ctx.fillStyle = palette.accent
        ctx.fill()

        // Stage 3: expanding coral hairline seal ripple
        if (elapsed >= T.sweepEnd) {
          const sealP = easeOutCubic(clamp01((elapsed - T.sweepEnd) / (T.sealEnd - T.sweepEnd)))
          if (sealP < 1) {
            ctx.save()
            ctx.globalAlpha = cardAlpha * (1 - sealP) * 0.85
            ctx.strokeStyle = palette.accent
            ctx.lineWidth = 1.25
            ctx.beginPath()
            ctx.arc(dotX, dotY, 3.5 + sealP * 14, 0, Math.PI * 2)
            ctx.stroke()
            ctx.restore()
          }
        }

        ctx.font = headerFont
        ctx.fillStyle = palette.muted
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText('EXCERPT · 素笺摘录', dotX + 10, dotY + 0.5)

        const done = elapsed >= T.sweepEnd
        ctx.font = statusFont
        ctx.fillStyle = done ? palette.accent : palette.muted
        ctx.textAlign = 'right'
        ctx.fillText(done ? '摘录完成' : isImage ? '正在读取画面' : '正在划取要点', slipX + slipW - padX, dotY + 0.5)

        // Subtle header divider
        ctx.beginPath()
        ctx.moveTo(slipX + padX, slipY + headerH)
        ctx.lineTo(slipX + slipW - padX, slipY + headerH)
        ctx.strokeStyle = palette.divider
        ctx.lineWidth = 1
        ctx.stroke()

        const contentTop = slipY + headerH + bodyPadTop

        if (isImage && loadedImg) {
          const imgW = 176
          const imgH = 98
          const imgX = Math.round(slipX + (slipW - imgW) / 2)
          const imgY = Math.round(contentTop)

          ctx.save()
          drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 10)
          ctx.fillStyle = palette.imgBg
          ctx.fill()
          ctx.clip()
          ctx.drawImage(loadedImg, imgX, imgY, imgW, imgH)

          // Top-to-bottom optical warm scan hairline
          if (elapsed >= T.sweepStart && elapsed <= T.sweepEnd + 60) {
            const scanP = easeInOutQuad(clamp01((elapsed - T.sweepStart) / (T.sweepEnd - T.sweepStart)))
            const scanY = imgY + imgH * scanP
            const fade = elapsed > T.sweepEnd ? clamp01(1 - (elapsed - T.sweepEnd) / 60) : 1

            ctx.globalAlpha = cardAlpha * fade
            const wake = ctx.createLinearGradient(0, scanY - 26, 0, scanY + 2)
            wake.addColorStop(0, 'rgba(224, 109, 83, 0)')
            wake.addColorStop(1, palette.accentGlow)
            ctx.fillStyle = wake
            ctx.fillRect(imgX, scanY - 26, imgW, 28)

            ctx.strokeStyle = palette.accent
            ctx.lineWidth = 1.6
            ctx.beginPath()
            ctx.moveTo(imgX, scanY)
            ctx.lineTo(imgX + imgW, scanY)
            ctx.stroke()
          }
          ctx.restore()

          drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 10)
          ctx.strokeStyle = palette.cardBorder
          ctx.lineWidth = 1
          ctx.stroke()

          drawCropMarks(ctx, imgX, imgY, imgW, imgH, 7, -4 + sweepAll * 2, palette.accent, 0.72 * cardAlpha)
        } else {
          const count = Math.max(1, lines.length)
          const totalSweepDur = T.sweepEnd - T.sweepStart
          const lineSpan = totalSweepDur / count

          for (let idx = 0; idx < lines.length; idx += 1) {
            const line = lines[idx]!
            const lineW = Math.min(slipW - padX * 2, lineWidths[idx] ?? 0)
            const lx = slipX + padX
            const ly = contentTop + idx * lineH
            const localP = easeInOutQuad(
              clamp01((elapsed - (T.sweepStart + idx * lineSpan * 0.82)) / (lineSpan * 0.92))
            )

            // 1) Warm watercolor coral highlight wash behind text
            if (localP > 0.01 && lineW > 2) {
              const washW = Math.max(6, (lineW + 8) * localP)
              ctx.save()
              drawRoundedRectPath(ctx, lx - 4, ly + 2, washW, 21, 5)
              ctx.fillStyle = palette.wash
              ctx.fill()
              ctx.restore()

              // Hairline underline under highlighted portion
              ctx.save()
              ctx.strokeStyle = palette.underline
              ctx.lineWidth = 1.15
              ctx.beginPath()
              ctx.moveTo(lx, ly + 23.5)
              ctx.lineTo(lx + lineW * localP, ly + 23.5)
              ctx.stroke()
              ctx.restore()
            }

            // 2) Crisp editorial text
            ctx.font = fontSpec
            ctx.fillStyle = palette.ink
            ctx.textAlign = 'left'
            ctx.textBaseline = 'top'
            ctx.fillText(line, lx, ly + 4)

            // 3) Delicate leading ink-nib hairline & warm dust motes
            if (localP > 0.02 && localP < 0.98 && elapsed <= T.sweepEnd) {
              const nibX = lx + lineW * localP
              const nibTop = ly + 2
              const nibBot = ly + 23

              ctx.save()
              const nibGlow = ctx.createRadialGradient(nibX, (nibTop + nibBot) / 2, 1, nibX, (nibTop + nibBot) / 2, 12)
              nibGlow.addColorStop(0, palette.accentGlow)
              nibGlow.addColorStop(1, 'rgba(224, 109, 83, 0)')
              ctx.fillStyle = nibGlow
              ctx.fillRect(nibX - 12, nibTop - 4, 24, 30)

              ctx.strokeStyle = palette.accent
              ctx.lineWidth = 1.5
              ctx.lineCap = 'round'
              ctx.beginPath()
              ctx.moveTo(nibX, nibTop)
              ctx.lineTo(nibX, nibBot)
              ctx.stroke()
              ctx.restore()

              if (elapsed - lastMoteAt > 42 && motes.length < 18) {
                lastMoteAt = elapsed
                motes.push({
                  x: nibX + (Math.random() - 0.5) * 3,
                  y: nibTop + Math.random() * 18,
                  vx: (Math.random() - 0.5) * 0.45,
                  vy: -0.35 - Math.random() * 0.45,
                  radius: 1.2 + Math.random() * 1.0,
                  life: 1
                })
              }
            }
          }

          // Render drifting warm circular motes
          for (let i = motes.length - 1; i >= 0; i -= 1) {
            const m = motes[i]!
            m.x += m.vx
            m.y += m.vy
            m.life -= 0.045
            if (m.life <= 0) {
              motes.splice(i, 1)
              continue
            }
            ctx.save()
            ctx.globalAlpha = cardAlpha * clamp01(m.life) * 0.75
            ctx.fillStyle = palette.accent
            ctx.beginPath()
            ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2)
            ctx.fill()
            ctx.restore()
          }
        }

        ctx.restore()

        if (elapsed < T.sealEnd) {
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
  }, [rawText, imageUrl, theme])

  return (
    <canvas
      ref={canvasRef}
      className="classic-extract-canvas"
      width={480}
      height={210}
      aria-label="素笺摘录动画"
    />
  )
}
