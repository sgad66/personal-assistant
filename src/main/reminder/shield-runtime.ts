import { ipcMain, type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import type { ScheduleEvent } from '@shared/domain/types'
import type { ShieldDigest } from '@shared/shield'
import type { AppContext } from '../app-context'
import { ScheduleRepository } from '../storage/schedule-repository'
import { Shield } from './shield'

export function registerShield(
  ctx: AppContext, userDataDir: string, window: () => BrowserWindow | null,
  deliver: (digest: ShieldDigest) => void
): { shield: Shield; stop: () => void } {
  const repo = new ScheduleRepository(ctx.store)
  let revision = -1
  let events: ScheduleEvent[] = []
  const shield = new Shield({
    userDataDir,
    clock: ctx.clock,
    events: () => {
      if (revision !== ctx.store.revision) {
        const result = repo.activeEvents()
        if (!result.ok) return []
        events = result.data
        revision = ctx.store.revision
      }
      return events
    },
    commit: moves => ctx.scheduleService.rescheduleBatch(moves).ok,
    changed: view => {
      const win = window()
      if (win && !win.isDestroyed()) win.webContents.send(IPC_CHANNELS.shieldChanged, view)
    },
    deliver
  })
  ipcMain.handle(IPC_CHANNELS.shieldRead, ({ sender }) => {
    if (sender !== window()?.webContents) throw new Error('仅支持主窗口。')
    return shield.refresh()
  })
  ipcMain.handle(IPC_CHANNELS.shieldAction, ({ sender }, action: unknown) => {
    if (sender !== window()?.webContents) throw new Error('仅支持主窗口。')
    return shield.act(action)
  })
  const refresh = (): void => { shield.refresh() }
  // A local reset emits schedule-changed before clearing the other modules.
  ctx.events.on('schedule-changed', () => queueMicrotask(refresh))
  ctx.events.on('shield-activity', () => shield.recordActivity())
  ctx.events.on('local-records-reset', () => shield.clearRecords())
  const timer = setInterval(refresh, 15_000)
  timer.unref()
  return { shield, stop: () => clearInterval(timer) }
}
