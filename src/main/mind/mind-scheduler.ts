import type { MindService } from './mind-service'
import type { ProactiveService } from '../proactive/proactive-service'

const POLL_INTERVAL_MS = 60_000
const DEFAULT_SWEEP_EVERY_MS = 4 * 60 * 60_000

export class MindScheduler {
  private timer: NodeJS.Timeout | null = null
  private busy = false
  private lastAutoSweepAt = 0

  constructor(
    private readonly mind: MindService,
    private readonly proactive?: ProactiveService
  ) {}

  start(intervalMs = POLL_INTERVAL_MS): void {
    const safeInterval = Math.max(15_000, Math.min(intervalMs, 120_000))
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => {
      void this.tick()
    }, safeInterval)
    if (typeof this.timer.unref === 'function') this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await this.mind.runDueKickoff()
      const now = Date.now()
      if (this.proactive?.isQuietHours(now)) return
      const sweepEveryMs = this.proactive?.effectiveMindSweepMs() ?? DEFAULT_SWEEP_EVERY_MS
      const current = this.mind.view()
      const needsSweep = current.settings.serendipityEnabled || current.settings.crystallizationEnabled
      if (needsSweep && current.fragments.length >= 2 && now - this.lastAutoSweepAt >= sweepEveryMs) {
        this.lastAutoSweepAt = now
        await this.mind.runCollisionSweep({ force: false })
      }
    } catch {
      // Keep cognitive background scheduler resilient
    } finally {
      this.busy = false
    }
  }
}
