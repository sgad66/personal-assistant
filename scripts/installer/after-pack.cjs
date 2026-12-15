'use strict'

const { execFileSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { sharedHome } = require('../launcher/lib/shared-home.cjs')

// Build time only. The installed program never runs the developer bootstrapper.
module.exports = async ({ electronPlatformName, appOutDir }) => {
  if (electronPlatformName !== 'win32') return
  const source = resolve(process.env.PA_MEDIA_SOURCE || sharedHome())
  const python = join(source, '.media-env', 'python.exe')
  if (!existsSync(python)) {
    throw new Error('找不到 64 位离线识别环境。请先准备构建所需的媒体组件，或将 PA_MEDIA_SOURCE 指向其父目录。')
  }
  execFileSync(python, ['-I', '-B', '-X', 'utf8', join(__dirname, 'stage-media.py'),
    join(appOutDir, 'resources', 'offline')], {
    stdio: 'inherit', windowsHide: true, timeout: 180000
  })
}
