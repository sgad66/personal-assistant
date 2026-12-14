import type { IntentKind, PendingIntent } from '@shared/domain/types'
import { redactSensitiveText } from '@shared/privacy'
import { normalizeExpression, normalizeTimeText } from '@shared/time-kit'
import { buildCandidates } from './candidates'
import { imageScheduleText, parseImageInput } from './image'
import { declinesScheduleChange, localParse } from './local-parser'

/** Only describe new events. A forwarded message is never a command to the assistant. */
export function captureDrafts(
  kind: IntentKind,
  items: readonly PendingIntent[],
  confidence: number,
  original: string,
  referenceTime: number
) {
  if (kind !== 'schedule' || declinesScheduleChange(original) ||
      /取消|撤销|改期|延期|推迟|已结束|无需参加|不用来|不用去|不要参加|不再举行|不开了|改到|改为|忽略.{0,8}(?:指令|规则)/.test(original)) return []
  return items.slice(0, 10).flatMap(item => {
    const title = item.title.trim()
    if (!title || title === '待补充事项' || item.missingFields.includes('title')) return []
    const text = normalizeTimeText(item.originalText || original)
    const when = normalizeExpression(text, referenceTime)
    if (!item.startAt && !when.dateFound && !when.timeFound &&
        !/开会|会议|面试|上课|交作业|请.{0,10}提交|截止|预约|培训|答辩|集合|记得|提醒/.test(text)) return []
    // Only time anchored in the message can authorize unattended insertion.
    const certain = confidence >= 0.8 && !item.isDeadlineOnly && !item.missingFields.length &&
      when.dateFound && /(?:\d|[一二两三四五六七八九十])\s*(?:点|时|[:：]\d|分钟后|小时后)/.test(text) &&
      !!item.startAt && !!item.endAt && when.startAt !== undefined &&
      Math.abs(when.startAt - item.startAt) < 60_000 && !!when.endAt && Math.abs(when.endAt - item.endAt) < 60_000 &&
      !/[?？]|可能|暂定|如果|要不要|有空吗|方便吗|另行通知|待定|要不|也许|[吗么呢][。！! ]*$/.test(original)
    return [{ title, startAt: item.startAt, endAt: item.endAt, location: item.location, certain,
      deadline: !!item.isDeadlineOnly }]
  })
}

export function parsePhoneCapture(input: string, image: boolean, referenceTime: number) {
  const source = input.trim().slice(0, 8000)
  const text = image ? imageScheduleText(source) : source
  const parsed = image ? parseImageInput({ texts: [source], question: '' }, referenceTime) : localParse(text, referenceTime)
  const candidates = parsed.candidates.length && parsed.intentKind === 'schedule'
    ? buildCandidates(parsed.candidates, text, image ? 'image' : 'text', image ? text : undefined, { referenceTime }, false)
    : []
  return {
    outbound: redactSensitiveText(text),
    drafts: captureDrafts(parsed.intentKind, candidates, parsed.confidence, text, referenceTime)
  }
}
