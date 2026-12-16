import { randomUUID } from 'node:crypto'
import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type StorageAction, type StorageResult } from '@shared/ipc-contracts'
import { profileBytes, type ProfileLocation } from '../storage/profile-location'

export function registerStorage(profile: ProfileLocation, mainWindow: () => BrowserWindow | null): void {
  let proposal: { directory: string; token: string } | undefined
  let busy = false
  ipcMain.handle(IPC_CHANNELS.storage, async (event, action: StorageAction): Promise<StorageResult> => {
    const win = mainWindow()
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      return { ok: false, message: '请在主窗口管理存储。' }
    }
    const session = win.webContents.session
    const canRestart = app.isPackaged || (!process.env.ELECTRON_RENDERER_URL && !process.env.PA_LAUNCHER_SPLASH)
    const exclusive = action?.type !== 'info'
    if (exclusive && busy) return { ok: false, message: '正在处理上一项操作，请稍后重试。' }
    if (exclusive) busy = true
    try {
      switch (action?.type) {
        case 'info': break
        case 'open':
          if (await shell.openPath(profile.current.directory)) throw new Error('无法打开资料文件夹。')
          break
        case 'choose': {
          proposal = undefined
          if (profile.fixed || profile.current.pending) throw new Error('当前无法更改位置。')
          const result = await dialog.showOpenDialog(win, {
            title: '选择存放位置，将在其中新建「时屿资料」文件夹',
            buttonLabel: '选择此位置',
            properties: ['openDirectory', 'createDirectory']
          })
          if (!result.canceled && result.filePaths[0]) {
            proposal = { directory: profile.destination(result.filePaths[0]), token: randomUUID() }
          }
          break
        }
        case 'schedule': {
          // Only accept the last OS picker selection, never a renderer-supplied path.
          if (!proposal || action.token !== proposal.token || profile.current.pending) {
            throw new Error('位置选择已失效，请重新选择。')
          }
          const target = proposal.directory
          proposal = undefined
          await profile.schedule(target)
          break
        }
        case 'cancel':
          proposal = undefined
          profile.cancel()
          break
        case 'restart':
          if (!profile.current.pending || !canRestart) throw new Error('请完整退出应用后再启动。')
          app.relaunch({ args: process.argv.slice(1).filter(arg => arg !== '--silent') })
          app.quit()
          break
        case 'clearCache':
          // HTTP cache only. Never clearStorageData: its buckets contain user records.
          await session.clearCache()
          break
        default: throw new Error('无法识别的存储操作。')
      }
      const { directory, pending, previous, failure } = profile.current
      const [bytes, cacheBytes] = await Promise.all([
        profileBytes(directory).catch(() => null),
        session.getCacheSize().catch(() => null)
      ])
      return {
        ok: true,
        info: { directory, bytes, cacheBytes, fixed: profile.fixed, canRestart, pending, previous, failure },
        proposal: action.type === 'choose' ? proposal : undefined
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error && !('code' in error)
        ? error.message : '操作失败，请检查文件夹权限和可用空间。' }
    } finally {
      if (exclusive) busy = false
    }
  })
}
