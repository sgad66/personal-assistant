// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const net = require('node:net')

function sharedHome() {
  if (process.env.PA_SHARED_DIR?.trim()) return path.resolve(process.env.PA_SHARED_DIR.trim())
  // Do not assume %USERPROFILE%\Desktop. The shell folder may be redirected.
  const desktop = process.platform === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); [Environment]::GetFolderPath('DesktopDirectory')"
      ], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
    : path.join(require('node:os').homedir(), 'Desktop')
  if (!desktop) throw new Error('无法定位桌面，请设置 PA_SHARED_DIR')
  return path.join(desktop, '个人助理共享')
}

function useSharedHome(root, home = sharedHome()) {
  home = path.resolve(home)
  const rel = path.relative(root, home)
  if (!rel || (!path.isAbsolute(rel) && !rel.startsWith('..' + path.sep) && rel !== '..')) {
    throw new Error('共享目录必须位于软件目录之外')
  }
  const cache = path.join(home, 'cache')
  Object.assign(process.env, {
    PA_SHARED_DIR: home,
    npm_config_cache: path.join(cache, 'npm'),
    electron_config_cache: path.join(cache, 'electron'),
    ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'),
    PIP_CACHE_DIR: path.join(cache, 'pip')
  })
  return home
}

// A named pipe goes away even on crash. Serialize changes across different checkouts.
function lockSetup(home) {
  const name = createHash('sha256').update(home.toLowerCase()).digest('hex')
  const server = net.createServer(socket => socket.destroy())
  return new Promise((resolve, reject) => {
    server.once('error', err => /** @type {NodeJS.ErrnoException} */ (err).code === 'EADDRINUSE' ? resolve(null) : reject(err))
    server.listen('\\\\.\\pipe\\personal-assistant-' + name, () => {
      server.unref()
      resolve(() => server.close())
    })
  })
}

function adoptDirectory(source, target) {
  const stat = fs.lstatSync(source, { throwIfNoEntry: false })
  if (!stat?.isDirectory() || stat.isSymbolicLink() || fs.existsSync(target)) return
  fs.mkdirSync(path.dirname(target), { recursive: true })
  try {
    fs.renameSync(source, target)
  } catch (err) {
    if (err.code !== 'EXDEV') throw err
    // Across volumes keep the source as a fallback until the copy can be checked.
    const stage = target + '.import-' + process.pid
    fs.cpSync(source, stage, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
    fs.renameSync(stage, target)
  }
}

function prepareSharedHome(root, home) {
  fs.mkdirSync(home, { recursive: true })
  const modules = path.join(root, 'node_modules')
  const target = path.join(home, 'npm', 'node_modules')
  adoptDirectory(modules, target)
  fs.mkdirSync(target, { recursive: true })
  const current = fs.lstatSync(modules, { throwIfNoEntry: false })
  if (current?.isSymbolicLink()) {
    if (path.relative(fs.readlinkSync(modules), target)) {
      throw new Error('node_modules 已链接到其他目录，请检查 PA_SHARED_DIR')
    }
  } else {
    // npm may have created a real folder before this checkout joined the shared store.
    // Never erase a pre-existing tree or run npm install against a junction.
    const backup = path.join(root, '.launcher', 'previous-node_modules-' + Date.now())
    if (current) {
      fs.mkdirSync(path.dirname(backup), { recursive: true })
      fs.renameSync(modules, backup)
    }
    try {
      fs.symlinkSync(target, modules, 'junction')
    } catch (err) {
      if (current) fs.renameSync(backup, modules)
      throw err
    }
  }
  for (const folder of ['.media-env', 'models']) {
    adoptDirectory(path.join(root, folder), path.join(home, folder))
  }
  adoptDirectory(path.join(root, '.app-data', 'models'), path.join(home, 'models'))
  const cache = path.join(home, 'cache', 'downloads')
  for (const file of ['python-3.11.9-embed-amd64.zip', 'get-pip.py']) {
    const source = path.join(root, '.launcher', 'tmp', file)
    const dest = path.join(cache, file)
    if (fs.existsSync(source) && !fs.existsSync(dest)) {
      fs.mkdirSync(cache, { recursive: true })
      fs.copyFileSync(source, dest, fs.constants.COPYFILE_EXCL)
    }
  }
}

module.exports = { sharedHome, useSharedHome, prepareSharedHome, lockSetup }
