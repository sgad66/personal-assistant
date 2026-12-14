import { MessageChannelMain, type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc-contracts'
import { z } from 'zod'
import { communityCommand, recordRequest, recordReply, type RecordExchange } from '@shared/record-sync'

// The main window owns the home data. A one-shot port keeps replies private to this request.
export function recordBridge(getWindow: () => BrowserWindow | null): RecordExchange {
  const ask = <T>(request: unknown, schema: z.ZodType<T>): Promise<T> => new Promise((resolve, reject) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isLoadingMainFrame()) {
      reject(new Error('主窗口尚未就绪'))
      return
    }
    const { port1, port2 } = new MessageChannelMain()
    const timeout = setTimeout(() => {
      port1.close()
      reject(new Error('主窗口没有响应'))
    }, 8000)
    port1.once('message', event => {
      clearTimeout(timeout)
      port1.close()
      const result = schema.safeParse(event.data)
      if (result.success) resolve(result.data)
      else reject(new Error('无法读写桌面记录'))
    })
    try {
      port1.start()
      win.webContents.postMessage(IPC_CHANNELS.syncRecords, request, [port2])
    } catch (error) {
      clearTimeout(timeout)
      port1.close()
      port2.close()
      reject(error)
    }
  })
  const sync: RecordExchange = async request => ask(recordRequest.parse(request), recordReply)
  sync.community = async community => ask({ community: communityCommand.parse(community) }, z.record(z.unknown()))
  return sync
}
