// @ts-check
'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('paSplash', {
  openLog: (logFile) => {
    void ipcRenderer.invoke('splash:open-log', typeof logFile === 'string' ? logFile : '')
  },
  close: () => {
    void ipcRenderer.invoke('splash:close')
  }
})
