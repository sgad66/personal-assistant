import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  PROACTIVE_PRESETS,
  canDeliverProactive,
  createProactiveState,
  effectiveMindSweepMs,
  effectiveMonitorIntervalMinutes,
  isInProactiveQuietHours,
  normalizeProactiveSettings,
  presetProactiveSettings,
  recordProactiveDelivery,
  sentTodayOf,
  type ProactiveChannel,
  type ProactiveGateDecision,
  type ProactiveSettings,
  type ProactiveState,
  type ProactiveView
} from '@shared/proactive/pacing'

interface PersistedProactiveFile {
  settings: ProactiveSettings
  state: ProactiveState
}

export interface ProactiveServiceOptions {
  readonly userDataDir: string
  readonly clock: () => number
}

export class ProactiveService {
  private readonly filePath: string
  private currentSettings: ProactiveSettings
  private state: ProactiveState

  constructor(private readonly options: ProactiveServiceOptions) {
    this.filePath = join(options.userDataDir, 'proactive-state.json')
    const loaded = this.load()
    this.currentSettings = loaded.settings
    this.state = loaded.state
  }

  private load(): PersistedProactiveFile {
    if (!existsSync(this.filePath)) {
      return {
        settings: normalizeProactiveSettings(undefined),
        state: createProactiveState()
      }
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<PersistedProactiveFile>
      const stateRaw = raw.state
      return {
        settings: normalizeProactiveSettings(raw.settings),
        state: {
          sentToday: typeof stateRaw?.sentToday === 'number' && stateRaw.sentToday >= 0 ? stateRaw.sentToday : 0,
          ...(typeof stateRaw?.sentDate === 'string' ? { sentDate: stateRaw.sentDate } : {}),
          ...(typeof stateRaw?.lastSentAt === 'number' ? { lastSentAt: stateRaw.lastSentAt } : {}),
          ...(stateRaw?.lastChannel ? { lastChannel: stateRaw.lastChannel } : {})
        }
      }
    } catch {
      return {
        settings: normalizeProactiveSettings(undefined),
        state: createProactiveState()
      }
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      writeFileSync(
        tmp,
        JSON.stringify({ settings: this.currentSettings, state: this.state }, null, 2),
        'utf-8'
      )
      renameSync(tmp, this.filePath)
    } catch {
      // Ignore write failures in constrained/temp test dirs
    }
  }

  settings(): ProactiveSettings {
    return this.currentSettings
  }

  view(now = this.options.clock()): ProactiveView {
    return {
      settings: this.currentSettings,
      sentToday: sentTodayOf(this.state, now),
      ...(this.state.lastSentAt !== undefined ? { lastSentAt: this.state.lastSentAt } : {}),
      effectiveMonitorIntervalMinutes: PROACTIVE_PRESETS[this.currentSettings.pace].minMonitorIntervalMinutes
    }
  }

  updateSettings(patch: Partial<ProactiveSettings>): ProactiveView {
    const base =
      patch.pace && patch.pace !== this.currentSettings.pace
        ? {
            ...presetProactiveSettings(patch.pace),
            scheduleReminderPresentation: this.currentSettings.scheduleReminderPresentation,
            deadlineReminderIntervalHours: this.currentSettings.deadlineReminderIntervalHours,
            deadlineReminderTime: this.currentSettings.deadlineReminderTime
          }
        : this.currentSettings
    this.currentSettings = normalizeProactiveSettings({ ...base, ...patch })
    this.persist()
    return this.view()
  }

  clearRecords(): void {
    this.state = createProactiveState()
    this.persist()
  }

  isQuietHours(now = this.options.clock()): boolean {
    return isInProactiveQuietHours(this.currentSettings, now)
  }

  canSend(now = this.options.clock()): ProactiveGateDecision {
    return canDeliverProactive(this.currentSettings, this.state, now)
  }

  tryConsume(channel: ProactiveChannel, now = this.options.clock()): boolean {
    const decision = this.canSend(now)
    if (!decision.allowed) return false
    this.state = recordProactiveDelivery(this.state, channel, now)
    this.persist()
    return true
  }

  recordDelivered(channel: ProactiveChannel, now = this.options.clock()): void {
    this.state = recordProactiveDelivery(this.state, channel, now)
    this.persist()
  }

  effectiveMonitorInterval(configuredMinutes: number): number {
    return effectiveMonitorIntervalMinutes(configuredMinutes, this.currentSettings)
  }

  effectiveMindSweepMs(): number {
    return effectiveMindSweepMs(this.currentSettings)
  }

  silentBackgroundNotify(): boolean {
    return this.currentSettings.silentBackgroundNotify
  }
}
