export interface ScreenBoundsLike {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface ScreenPointLike {
  readonly x: number
  readonly y: number
}

export interface UfoSceneConfig {
  readonly width: number
  readonly height: number
  readonly targetX: number
  readonly targetY: number
  readonly hoverX: number
  readonly hoverY: number
  readonly taskbarX: number
  readonly taskbarY: number
  readonly previewLines: readonly string[]
  readonly isImage: boolean
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return Math.round((min + max) / 2)
  return Math.max(min, Math.min(max, value))
}

export function wrapPreviewLines(rawText: string, maxLineLen = 22, maxLines = 3): readonly string[] {
  const compact = rawText.replace(/\s+/g, ' ').trim()
  if (!compact) return ['[已捕获内容]']

  const lines: string[] = []
  let cursor = 0
  while (cursor < compact.length && lines.length < maxLines) {
    const remaining = compact.slice(cursor)
    if (remaining.length <= maxLineLen) {
      lines.push(remaining)
      break
    }
    const isLast = lines.length === maxLines - 1
    if (isLast) {
      lines.push(`${remaining.slice(0, maxLineLen - 1)}…`)
      break
    }
    lines.push(remaining.slice(0, maxLineLen))
    cursor += maxLineLen
  }
  return lines
}

export function computeUfoScene(
  bounds: ScreenBoundsLike,
  cursor: ScreenPointLike,
  payload: { readonly kind: 'text' | 'image' | 'empty'; readonly text?: string }
): UfoSceneConfig {
  const width = Math.max(480, Math.round(bounds.width))
  const height = Math.max(400, Math.round(bounds.height))
  const localX = Math.round(cursor.x - bounds.x)
  const localY = Math.round(cursor.y - bounds.y)

  const targetX = clamp(localX, 180, width - 180)
  const targetY = clamp(localY, 190, height - 190)
  const hoverX = targetX
  const hoverY = Math.max(88, targetY - 116)
  const taskbarX = clamp(Math.round(targetX * 0.65 + width * 0.175), 140, width - 140)
  const taskbarY = height + 54

  const isImage = payload.kind === 'image'
  const previewLines = isImage
    ? ['[截图捕获]', '正在像素剥离…']
    : wrapPreviewLines(payload.text ?? '', 18, 3)

  return {
    width,
    height,
    targetX,
    targetY,
    hoverX,
    hoverY,
    taskbarX,
    taskbarY,
    previewLines,
    isImage
  }
}

export function summarizeUfoReply(text: string, maxChars = 76): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (!compact) return '已写入 AI 助手对话。'
  if (compact.length <= maxChars) return compact
  return `${compact.slice(0, Math.max(1, maxChars - 1))}…`
}
