import type { GatherDraft, GatherPlan } from '@shared/gather'

function stamp(time: number): string {
  return new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

function escapeValue(text: string): string {
  return text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
}

// iCalendar folds at 75 bytes, keeping the continuation space and UTF-8 characters intact.
function fold(line: string): string {
  let bytes = 0
  let result = ''
  for (const char of line) {
    const width = Buffer.byteLength(char)
    if (bytes + width > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += width
  }
  return result
}

export function gatheringCalendar(session: {
  sessionId: string
  draft: GatherDraft
  confirmed?: GatherPlan
  confirmedAt?: number
}): string {
  const { sessionId, draft, confirmed, confirmedAt } = session
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Personal Assistant//Gather//ZH', 'CALSCALE:GREGORIAN']
  if (confirmed && confirmedAt !== undefined) {
    const start = draft.slots[confirmed.slot]
    const venue = draft.venues[confirmed.venue]
    lines.push('BEGIN:VEVENT', 'UID:' + sessionId + '@gather.local', 'DTSTAMP:' + stamp(confirmedAt),
      'DTSTART:' + stamp(start), 'DTEND:' + stamp(start + draft.duration * 60_000),
      'SUMMARY:' + escapeValue(draft.title), 'LOCATION:' + escapeValue(venue.name),
      'DESCRIPTION:预计人均 ' + venue.cost + ' 元', 'STATUS:CONFIRMED', 'END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
