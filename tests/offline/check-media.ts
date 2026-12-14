// Run explicitly with vite-node on Windows. See docs/offline-ai.md.
import { strict as assert } from 'node:assert'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { MemoryVault } from '@main/ai/credential-vault'
import { resolveAccess } from '@main/ai/provider-resolver'
import { silentLogger } from '@main/observability/logger'
import { emptyShellConfig } from '@shared/ai/access-config'
import { getPresetCatalog } from '@shared/ai/preset-catalog'
import type { InputPart } from '@shared/ipc-contracts'
import { formatLocalDate, formatTime } from '@shared/time-kit'
import { at, createHarness } from '../helpers/harness'

const dir = process.argv[2]
assert(dir && process.env.PA_SHARED_DIR, 'Pass the fixture directory and set PA_SHARED_DIR')
const now = at(2026, 12, 14, 10)
const calls: string[] = []
const unexpected = (): never => { calls.push('network'); throw new Error('Unexpected external provider') }
globalThis.fetch = unexpected
const access = resolveAccess(emptyShellConfig(now), 1, {
  catalog: getPresetCatalog(), vault: new MemoryVault(), logger: silentLogger, providerFactory: unexpected
})
for (const channel of [access.text, access.asr, access.vision]) {
  assert(channel.kind === 'ready' && channel.actualPresetId === 'local' && channel.endpoint === 'local')
}
const harness = createHarness(now, { access })
const stamp = (value?: number) => value === undefined ? '' : formatLocalDate(value).slice(-2) + ' ' + formatTime(value)
const context = {
  referenceTime: now, timeZone: 'Asia/Shanghai',
  readLocalSchedule: () => [{ title: '团建', startAt: at(2026, 12, 15, 15), endAt: at(2026, 12, 15, 16) }]
}

// Match actionable facts, not a verbatim transcription or only the intent name.
const tests: [string, RegExp, string?][] = [
  ['card.png', /^schedule 1 .*产品评审.*16 14:30-16 16:00.*主楼302.*电脑/],
  ['table.png', /^schedule 2 .*高等数学.*17 08:30-17 09:30.*教三201.*大学英语.*17 10:00-17 11:30.*主楼302/],
  ['dark.png', /^schedule 1 .*自习.*15 19:00.*图书馆三楼.*学生证/],
  ['small.png', /^schedule 1 .*提交实验报告.*截止18 23:59.*电子版/],
  ['chat.png', /^schedule 1 .*开会.*15 15:00-15 17:00.*会议室.*电脑/],
  ['order.png', /^chitchat 0 .*35.80/],
  ['files.png', /^chitchat 0 /],
  ['cancel.png', /^chitchat 0 /],
  ['code.png', /^chitchat 0 .*8-1234/, '取件码是多少？'],
  ['long.png', /^schedule 2 .*早会.*15 09:00.*晚自习.*15 19:00/],
  ['blank.png', /^E_OCR_NO_TEXT$/],
  ['meeting.wav', /^schedule 1 .*开会.*15 15:30.*会议室/],
  ['parcel.wav', /^schedule 1 .*取快递.*14 19:00/],
  ['water.wav', /^schedule 1 .*喝水.*14 10:30/],
  ['call.wav', /^schedule 1 .*妈妈打电话.*14 10:15/],
  ['report.wav', /^schedule 1 .*提交实验报告.*截止18 17:00/],
  ['morning.wav', /^schedule 1 .*起床.*15 07:15/],
  ['date.wav', /^schedule 1 .*还书.*20 09:00.*图书馆/],
  ['two.wav', /^schedule 2 .*早餐.*15 08:00.*跑步.*15 19:00/],
  ['ask.wav', /^chitchat 0 .*团建/],
  ['weekday.wav', /^chitchat 0 .*周三/],
  ['refuse.wav', /^chitchat 0 /],
  ['cancelled.wav', /^(?:cancel|chitchat) 0 /],
  ['math.wav', /^chitchat 0 .*61/],
  ['repeat.wav', /^goal 0 .*睡觉/],
  ['quiet.webm', /^schedule 1 .*取快递.*14 19:00/],
  ['silence.wav', /^E_ASR_FAIL$/],
  ['noise.wav', /^E_ASR_FAIL$/],
  ['flight.png', /^schedule 1 .*CA1234.*22 14:30.*首都机场/],
  ['booking.png', /^schedule 1 .*体检.*21 08:30.*门诊楼.*身份证/],
  ['message.png', /^chitchat 0 .*小雨/],
  ['package.png', /^schedule 1 取件 截止16 18:00.*南门快递站/],
  ['short.wav', /^schedule 1 .*跑步.*15 08:00/],
  ['interval.wav', /^schedule 1 .*出门.*14 11:30/],
  ['unit.wav', /^chitchat 0 .*(?:1\.5小时|1小时30分钟)/],
  ['free.wav', /^chitchat 0 .*12:00.*15:00.*16:00.*18:00/],
  ['noisy-speech.wav', /^schedule 1 .*喝水.*14 10:30/]
]

const selected = process.argv.slice(3)
// This reuses five clips above. Run it on request and keep the primary set independent.
if (selected.includes('agenda.wav')) {
  tests.push(['agenda.wav', /^schedule 5 .*起床.*15 07:15.*取快递.*14 19:00.*开会.*15 15:30.*会议室.*提交实验报告.*截止18 17:00.*还书.*20 09:00.*图书馆/])
}
const cases = selected.length ? tests.filter(([name]) => selected.includes(name)) : tests
if (selected.length) assert.equal(cases.length, selected.length, 'Unknown or repeated input name')
let failures = 0
for (const [name, expected, question] of cases) {
  const file = join(dir, name)
  const modality = name.endsWith('.png') ? 'image' : 'voice'
  const tempFilePath = harness.tempFiles.stage(file, modality)
  const parts: InputPart[] = [modality === 'image'
    ? { kind: 'image', tempFilePath, byteSize: statSync(file).size, mimeType: 'image/png' }
    : { kind: 'voice', tempFilePath, durationMs: name === 'agenda.wav' ? Math.round((statSync(file).size - 44) / 32) : 6000 }]
  if (question) parts.push({ kind: 'text', text: question })
  const start = Date.now()
  const result = await harness.parser.parse({ clientMessageId: name, modality: question ? 'composite' : modality, parts }, context)
  const elapsed = Date.now() - start
  const data = result.ok ? result.data : undefined
  if (data) {
    assert(data.usedLocalRules && data.sourceTrace?.length === 2 && data.sourceTrace.every(t =>
      t.actualPresetId === 'local' && t.result === 'success'))
    if (modality === 'image') assert(data.images?.[0]?.regions?.length)
  }
  const actual = result.ok ? [
    result.data.intentKind, result.data.candidates.length,
    ...result.data.candidates.map(c => [
      c.title, c.isDeadlineOnly ? '截止' + stamp(c.deadlineAt) : stamp(c.startAt) + '-' + stamp(c.endAt),
      c.location, c.note
    ].filter(Boolean).join(' ')),
    result.data.candidates.length ? '' : result.data.replyText
  ].join(' ').replace(/\s+/g, ' ') : result.error.code
  const ok = expected.test(actual)
  if (!ok) failures++
  console.log(JSON.stringify({ name, ok, elapsed, recognized: data?.description, actual }))
  harness.tempFiles.clearAll()
}
assert.equal(calls.length, 0)
console.log('Passed ' + (cases.length - failures) + '/' + cases.length + ', external calls ' + calls.length)
if (failures) process.exitCode = 1
