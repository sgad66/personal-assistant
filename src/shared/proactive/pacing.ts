import { atClock, dateKey, normalizeClock } from '@shared/care/schedule'
import {
  DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
  DEFAULT_DEADLINE_REMINDER_TIME,
  normalizeDeadlineReminderIntervalHours
} from '@shared/reminder/deadline-reminder'
import { HOUR_MS, MINUTE_MS } from '@shared/time-kit'
import type { ReminderPresentation } from '@shared/reminder/presentation'

export type ProactivePace = 'minimal' | 'gentle' | 'normal'

export type ProactiveChannel =
  | 'care'
  | 'monitor_scan'
  | 'monitor_checkin'
  | 'mind_spark'
  | 'mind_crystal'
  | 'mind_kickoff'
  | 'goal'

export interface ProactiveSettings {
  readonly pace: ProactivePace
  readonly minIntervalMinutes: number
  readonly maxDailyMessages: number
  readonly quietStart: string
  readonly quietEnd: string
  readonly silentBackgroundNotify: boolean
  readonly scheduleReminderPresentation: ReminderPresentation
  readonly deadlineReminderIntervalHours: number
  readonly deadlineReminderTime: string
}

export interface ProactiveState {
  readonly sentDate?: string
  readonly sentToday: number
  readonly lastSentAt?: number
  readonly lastChannel?: ProactiveChannel
}

export interface ProactiveView {
  readonly settings: ProactiveSettings
  readonly sentToday: number
  readonly lastSentAt?: number
  readonly effectiveMonitorIntervalMinutes: number
}

export interface ProactivePresetSpec {
  readonly label: string
  readonly summary: string
  readonly minIntervalMinutes: number
  readonly maxDailyMessages: number
  readonly quietStart: string
  readonly quietEnd: string
  readonly silentBackgroundNotify: boolean
  readonly minMonitorIntervalMinutes: number
  readonly mindSweepHours: number
}

export const PROACTIVE_PRESETS: Readonly<Record<ProactivePace, ProactivePresetSpec>> = {
  minimal: {
    label: '极简免打扰',
    summary: '仅保留极少数重要提示，间隔 3 小时以上，每天最多 2 条',
    minIntervalMinutes: 180,
    maxDailyMessages: 2,
    quietStart: '21:30',
    quietEnd: '09:00',
    silentBackgroundNotify: true,
    minMonitorIntervalMinutes: 60,
    mindSweepHours: 8
  },
  gentle: {
    label: '温和低频',
    summary: '两次主动消息至少间隔 60 分钟，每天最多 4 条，22:00 后免打扰',
    minIntervalMinutes: 60,
    maxDailyMessages: 4,
    quietStart: '22:00',
    quietEnd: '08:30',
    silentBackgroundNotify: true,
    minMonitorIntervalMinutes: 20,
    mindSweepHours: 4
  },
  normal: {
    label: '常规频率',
    summary: '两次主动消息间隔 20 分钟以上，每天最多 8 条，22:30 后免打扰',
    minIntervalMinutes: 20,
    maxDailyMessages: 8,
    quietStart: '22:30',
    quietEnd: '08:00',
    silentBackgroundNotify: false,
    minMonitorIntervalMinutes: 10,
    mindSweepHours: 2
  }
}

export function presetProactiveSettings(pace: ProactivePace): ProactiveSettings {
  const spec = PROACTIVE_PRESETS[pace]
  return {
    pace,
    minIntervalMinutes: spec.minIntervalMinutes,
    maxDailyMessages: spec.maxDailyMessages,
    quietStart: spec.quietStart,
    quietEnd: spec.quietEnd,
    silentBackgroundNotify: spec.silentBackgroundNotify,
    scheduleReminderPresentation: 'automatic',
    deadlineReminderIntervalHours: DEFAULT_DEADLINE_REMINDER_INTERVAL_HOURS,
    deadlineReminderTime: DEFAULT_DEADLINE_REMINDER_TIME
  }
}

export const DEFAULT_PROACTIVE_SETTINGS: ProactiveSettings = presetProactiveSettings('gentle')

export function createProactiveState(): ProactiveState {
  return { sentToday: 0 }
}

function isValidPace(value: unknown): value is ProactivePace {
  return value === 'minimal' || value === 'gentle' || value === 'normal'
}

export function normalizeProactiveSettings(
  raw: Partial<ProactiveSettings> | undefined
): ProactiveSettings {
  const pace: ProactivePace = isValidPace(raw?.pace) ? raw.pace : DEFAULT_PROACTIVE_SETTINGS.pace
  const base = presetProactiveSettings(pace)

  const minRaw =
    typeof raw?.minIntervalMinutes === 'number' ? Math.round(raw.minIntervalMinutes) : base.minIntervalMinutes
  const minIntervalMinutes = Math.min(360, Math.max(10, Number.isFinite(minRaw) ? minRaw : base.minIntervalMinutes))

  const maxRaw =
    typeof raw?.maxDailyMessages === 'number' ? Math.round(raw.maxDailyMessages) : base.maxDailyMessages
  const maxDailyMessages = Math.min(20, Math.max(1, Number.isFinite(maxRaw) ? maxRaw : base.maxDailyMessages))

  return {
    pace,
    minIntervalMinutes,
    maxDailyMessages,
    quietStart: normalizeClock(raw?.quietStart, base.quietStart),
    quietEnd: normalizeClock(raw?.quietEnd, base.quietEnd),
    silentBackgroundNotify:
      typeof raw?.silentBackgroundNotify === 'boolean'
        ? raw.silentBackgroundNotify
        : base.silentBackgroundNotify,
    scheduleReminderPresentation:
      raw?.scheduleReminderPresentation === 'in_app' || raw?.scheduleReminderPresentation === 'system_notification'
        ? raw.scheduleReminderPresentation
        : base.scheduleReminderPresentation,
    deadlineReminderIntervalHours: normalizeDeadlineReminderIntervalHours(
      raw?.deadlineReminderIntervalHours,
      base.deadlineReminderIntervalHours
    ),
    deadlineReminderTime: normalizeClock(raw?.deadlineReminderTime, base.deadlineReminderTime)
  }
}

export function isInProactiveQuietHours(settings: ProactiveSettings, now: number): boolean {
  const start = atClock(now, settings.quietStart)
  const end = atClock(now, settings.quietEnd)
  if (start === end) return false
  if (start > end) {
    // Overnight window, e.g. 22:00 -> 08:30
    return now >= start || now < end
  }
  return now >= start && now < end
}

export function sentTodayOf(state: ProactiveState, now: number): number {
  return state.sentDate === dateKey(now) ? state.sentToday : 0
}

export type ProactiveGateDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: 'quiet_hours' | 'daily_cap' | 'cooldown' }

export function canDeliverProactive(
  settings: ProactiveSettings,
  state: ProactiveState,
  now: number
): ProactiveGateDecision {
  if (isInProactiveQuietHours(settings, now)) {
    return { allowed: false, reason: 'quiet_hours' }
  }
  if (sentTodayOf(state, now) >= settings.maxDailyMessages) {
    return { allowed: false, reason: 'daily_cap' }
  }
  if (
    state.lastSentAt !== undefined &&
    now >= state.lastSentAt &&
    now - state.lastSentAt < settings.minIntervalMinutes * MINUTE_MS
  ) {
    return { allowed: false, reason: 'cooldown' }
  }
  return { allowed: true }
}

export function recordProactiveDelivery(
  state: ProactiveState,
  channel: ProactiveChannel,
  now: number
): ProactiveState {
  const key = dateKey(now)
  const count = state.sentDate === key ? state.sentToday : 0
  return {
    sentDate: key,
    sentToday: count + 1,
    lastSentAt: now,
    lastChannel: channel
  }
}

export function effectiveMonitorIntervalMinutes(
  configuredIntervalMinutes: number,
  settings: ProactiveSettings
): number {
  const floor = PROACTIVE_PRESETS[settings.pace].minMonitorIntervalMinutes
  return Math.max(configuredIntervalMinutes, floor)
}

export function effectiveMindSweepMs(settings: ProactiveSettings): number {
  return PROACTIVE_PRESETS[settings.pace].mindSweepHours * HOUR_MS
}
