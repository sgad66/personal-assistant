import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { FOCUS_MAX_MINUTES, FOCUS_TASK_LIMIT, FOCUS_TIMER_HASH, ongoingFocusItems, type FocusTimer } from '@shared/focus-timer'
import { getWeekStart, MINUTE_MS, startOfDay } from '@shared/time-kit'
import type { AppContext } from './app-context'
import { protectWindowNavigation } from './window-navigation'

const startSchema = z.union([
  z.object({
    task: z.string().trim().min(1).max(FOCUS_TASK_LIMIT),
    minutes: z.number().int().min(1).max(FOCUS_MAX_MINUTES),
    resumeId: z.string().uuid().optional(),
    remainingMs: z.number().int().positive().max(FOCUS_MAX_MINUTES * MINUTE_MS).optional(),
    step: z.string().trim().max(FOCUS_TASK_LIMIT).optional(),
    assignmentId: z.string().max(128).optional()
  }).refine(value => !value.remainingMs || value.remainingMs <= value.minutes * MINUTE_MS),
  z.object({ eventId: z.string().min(1).max(128) })
])

function completed({ task, durationMs }: FocusTimer): FocusTimer {
  return { phase: 'complete', task, durationMs }
}

export function registerFocusTimer(
  ctx: Pick<AppContext, 'clock' | 'scheduleService'>,
  mainWindow: () => BrowserWindow | null,
  onChange?: (timer: FocusTimer | null) => void
) {
  let timer: FocusTimer | null = null
  let floating: BrowserWindow | null = null
  let deadline: ReturnType<typeof setTimeout> | undefined

  function broadcast(): void {
    for (const win of [mainWindow(), floating]) {
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(IPC_CHANNELS.focusChanged, timer)
    }
  }

  function update(next: FocusTimer | null): void {
    clearTimeout(deadline)
    if (next && !next.session && timer?.session) next = { ...next, session: timer.session }
    timer = next
    if (next?.phase === 'running') {
      deadline = setTimeout(() => {
        if (timer === next) update(ctx.clock() >= next.endsAt ? completed(next) : next)
      }, Math.max(0, Math.min(next.endsAt - ctx.clock(), MINUTE_MS)))
    }
    onChange?.(timer)
    broadcast()
  }

  function showMain(): void {
    const win = mainWindow()
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  function closeFloat(): void {
    const win = floating
    floating = null
    if (win && !win.isDestroyed()) win.destroy()
  }

  function restore(): void {
    showMain()
    closeFloat()
  }

  function float(): void {
    const owner = mainWindow()
    if (!owner || owner.isDestroyed() || !timer || floating) return
    const area = screen.getDisplayMatching(owner.getBounds()).workArea
    const width = Math.min(310, area.width)
    const height = Math.min(154, area.height)
    const win = new BrowserWindow({
      width,
      height,
      x: area.x + Math.max(0, area.width - width - 16),
      y: area.y + Math.min(16, area.height - height),
      title: '专注计时',
      backgroundColor: '#222630',
      show: false,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })
    floating = win
    const devUrl = process.env.ELECTRON_RENDERER_URL
    const rendererPath = join(__dirname, '../renderer/index.html')
    protectWindowNavigation(win.webContents, devUrl || pathToFileURL(rendererPath).href)
    win.once('ready-to-show', () => {
      if (floating !== win || owner.isDestroyed()) return
      owner.hide()
      win.showInactive()
    })
    win.once('closed', () => {
      if (floating !== win) return
      floating = null
      showMain()
    })
    win.webContents.once('render-process-gone', () => { if (floating === win) restore() })
    const loading = devUrl
      ? win.loadURL(new URL(FOCUS_TIMER_HASH, devUrl).href)
      : win.loadFile(rendererPath, { hash: FOCUS_TIMER_HASH.slice(1) })
    void loading.catch(() => { if (floating === win) restore() })
  }

  function reset(reveal = false): void {
    if (reveal && floating) restore()
    else closeFloat()
    clearTimeout(deadline)
    timer = null
    onChange?.(null)
  }

  function checkExpiry(): void {
    if (timer?.phase === 'running' && timer.endsAt <= ctx.clock()) {
      update(completed(timer))
    }
  }

  ipcMain.handle(IPC_CHANNELS.focusRead, ({ sender }) => {
    if (sender !== mainWindow()?.webContents && sender !== floating?.webContents) return null
    checkExpiry()
    return timer
  })

  ipcMain.handle(IPC_CHANNELS.focusStart, ({ sender }, request: unknown) => {
    if (sender !== mainWindow()?.webContents) return
    if (timer) throw new Error('请先结束当前专注。')
    const parsed = startSchema.safeParse(request)
    if (!parsed.success) throw new Error('请填写专注事项和有效时长。')
    const now = ctx.clock()
    const input = parsed.data
    if ('eventId' in input) {
      const week = ctx.scheduleService.getWeek(getWeekStart(now))
      if (!week.ok) throw new Error('读取日程失败，请重试。')
      const items = week.data.days.find((day) => day.date === startOfDay(now))?.items ?? []
      const item = ongoingFocusItems(items, now).find((event) => event.eventId === input.eventId)
      if (!item) throw new Error('这个日程当前没有进行，请重新选择。')
      update({ phase: 'running', task: item.title, endsAt: item.endAt,
        durationMs: item.endAt - now, session: { id: randomUUID() } })
    } else {
      const durationMs = input.remainingMs ?? input.minutes * MINUTE_MS
      update({ phase: 'running', task: input.task, endsAt: now + durationMs,
        durationMs, session: { id: input.resumeId ?? randomUUID(), step: input.step, assignmentId: input.assignmentId } })
    }
  })

  ipcMain.handle(IPC_CHANNELS.focusAction, ({ sender }, action: unknown) => {
    const fromMain = sender === mainWindow()?.webContents
    if (!fromMain && sender !== floating?.webContents) return
    checkExpiry()
    if (!timer) return
    const now = ctx.clock()
    if (action === 'record') {
      restore()
      if (timer.phase !== 'running') {
        update({ ...timer, reviewRequest: (timer.reviewRequest ?? 0) + 1 })
        return
      }
    }
    if ((action === 'pause' || action === 'record') && timer.phase === 'running') {
      const remainingMs = timer.endsAt - now
      update(remainingMs > 0
        ? { phase: 'paused', task: timer.task, durationMs: timer.durationMs, remainingMs, reviewRequest: action === 'record' ? 1 : undefined }
        : completed(timer))
    } else if (action === 'resume' && timer.phase === 'paused') {
      update({ phase: 'running', task: timer.task, durationMs: timer.durationMs, endsAt: now + timer.remainingMs })
    } else if (action === 'float' && fromMain) {
      float()
    } else if (action === 'restore') {
      restore()
    } else if (action === 'end') {
      update(null)
      if (floating) restore()
    }
  })

  return { reset, closeFloat }
}
