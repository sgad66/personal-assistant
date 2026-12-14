import type { DeliveryExcerpt, DeliveryExtraction } from '@shared/ipc-contracts'

export interface Material extends DeliveryExcerpt {
  path?: string
  confirmed?: boolean
  manual?: boolean
}

export interface Delivery {
  source: string
  sourceFileName?: string
  materials: Material[]
  notes?: DeliveryExcerpt[]
  reportCategory?: string
  personalChecks?: Record<string, boolean>
  receipt: boolean
}

export function deliverySummary(check: Delivery): string {
  const remaining = check.materials.filter(item => !item.confirmed)
  const count = check.materials.length
  const progress = '已核对 ' + (count - remaining.length) + '/' + count
  const names = remaining.slice(0, 2).map(item => item.text || item.quote).join('、')
  const next = names.length > 44 ? names.slice(0, 44) + '…' : names + (remaining.length > 2 ? '等' : '')
  return [progress, next && '待核对 ' + next, check.receipt ? '提交回执已确认' : '提交回执待确认'].filter(Boolean).join(' · ')
}

// Match by the original passage, never by a generated label alone.
export function refreshChecklist(check: Delivery, result: DeliveryExtraction): Delivery {
  if (!result.materials.length) return { ...check, notes: result.notes }
  const previous = new Map(check.materials.map(item => [item.quote, item]))
  const materials: Material[] = []
  const seen = new Set<string>()
  for (const item of result.materials) {
    if (!item.quote || !check.source.includes(item.quote) || seen.has(item.quote)) continue
    const old = previous.get(item.quote)
    materials.push({ ...old, ...item })
    previous.delete(item.quote)
    seen.add(item.quote)
  }
  for (const item of previous.values()) {
    if (item.manual || item.confirmed || item.path) materials.push(item)
  }
  return { ...check, materials, notes: result.notes }
}
