import type { DesktopMonitorService } from './monitor-service'

const POLL_INTERVAL_MS = 30_000
const PRUNE_EVERY_MS = 10 * 60_000

export class MonitorScheduler {
  private timer: NodeJS.Timeout | null = null
  private busy = false
  private lastPruneAt = 0

  constructor(private readonly monitor: DesktopMonitorService) {}

  start(intervalMs = POLL_INTERVAL_MS): void {
    const safeInterval = Math.max(10_000, Math.min(intervalMs, 60_000))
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
    this.monitor.pollConcierge()
    if (this.busy) return
    this.busy = true
    try {
      const now = Date.now()
      if (now - this.lastPruneAt >= PRUNE_EVERY_MS) {
        this.lastPruneAt = now
        this.monitor.pruneScreenshots()
      }
      await this.monitor.runDueCheckin()
      await this.monitor.scanIfDue()
    } catch {
      // Keep background monitor scheduler resilient
    } finally {
      this.busy = false
    }
  }
}
