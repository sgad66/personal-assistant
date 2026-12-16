import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { parseImageInput } from '../src/shared/parse/image'
import { recalcConflictFlags } from '../src/shared/schedule-conflicts'
import type { ScheduleEvent } from '../src/shared/domain/types'

// Run from the repository root with vite-node --config vitest.config.ts materials/benchmark.ts
const text = '10:36\n5G 88%\n班级通知群\n今天 09:18\n教务老师\n会议通知\n主题：开题答辩\n时间：11月18日 14:00-15:30\n地点：主楼 A302\n请提前15分钟签到。\n阅读 125'
const ref = new Date(2026, 10, 9, 10).getTime()
const parse = () => parseImageInput({ texts: [text], question: '' }, ref)
assert.equal(parse().candidates[0].startExpression, '11月18日 14:00-15:30')
function measure(name: string, fn: () => void) {
  for (let i = 0; i < 100; i++) fn()
  const ms = Array.from({ length: 1000 }, () => {
    const start = performance.now()
    fn()
    return performance.now() - start
  }).sort((a, b) => a - b)
  const mean = ms.reduce((sum, duration) => sum + duration, 0) / ms.length
  console.log(name, 'mean', mean.toFixed(4), 'P50', ms[499].toFixed(4), 'P95', ms[949].toFixed(4), 'ms')
}
measure('OCR text only', parse)
for (const size of [1000, 10000]) {
  const events = Array.from({ length: size }, (_, i) => {
    const startAt = ref + ((i * 997) % size) * 60000
    return { startAt, endAt: startAt + 90000, status: 'active' } as ScheduleEvent
  })
  measure(String(size), () => recalcConflictFlags(events))
  assert.ok(events.every(e => e.hasConflict))
}
