import { describeRemaining } from '../time-kit'

export const REMINDER_PRESENTATIONS = ['automatic', 'in_app', 'system_notification'] as const
export type ReminderPresentation = (typeof REMINDER_PRESENTATIONS)[number]

export function formatScheduleReminderStatus(startAt: number, now: number): string {
  const minutes = describeRemaining(startAt, now)
  return minutes > 0 ? `还有 ${minutes} 分钟开始` : '已开始'
}
