import { BrowserWindow, type Display, type Point } from 'electron'
import { join } from 'node:path'
import type { ClipboardSnapshotDto } from '@shared/ipc-contracts'
import { computeUfoScene } from '@shared/capture/ufo-scene'
import { captureBackdrop, type LensBounds } from './blackhole-backdrop'
import { NEBULA_DONE_HTML, NEBULA_OVERLAY_DURATION_MS, NEBULA_OVERLAY_HTML } from './blackhole-overlay-html'
import { CLASSIC_OVERLAY_HTML } from './classic-overlay-html'
import { UFO_OVERLAY_HTML } from './pixel-overlay-html'

export type OverlayUiStyle = 'pixel16' | 'classic' | 'nebula'

export interface UfoPopupOptions {
  readonly title: string
  readonly sentExcerpt: string
  readonly replyExcerpt: string
  readonly isError?: boolean
  readonly autoCloseMs?: number
}

let activeOverlayWindow: BrowserWindow | null = null
let activePopupWindow: BrowserWindow | null = null
let popupTimer: ReturnType<typeof setTimeout> | null = null

const UFO_DONE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: "Microsoft YaHei UI", "Segoe UI", sans-serif;
  }
  .card {
    position: relative;
    height: calc(100% - 8px);
    margin: 4px;
    padding: 12px 14px 14px;
    background: #172032;
    color: #f4f7ff;
    border: 3px solid #22f3e8;
    box-shadow: 5px 5px 0 #090d16;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    animation: popIn 220ms cubic-bezier(0.2, 1.25, 0.4, 1) forwards;
  }
  .card.is-error { border-color: #fb923c; }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 800;
    color: #7df9ff;
  }
  .card.is-error .title { color: #fdba74; }
  .close {
    width: 24px;
    height: 24px;
    border: 2px solid #475569;
    background: #0f172a;
    color: #cbd5e1;
    font-weight: 700;
    cursor: pointer;
  }
  .close:hover { background: #334155; }
  .sent {
    font-size: 11.5px;
    color: #94a3b8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reply {
    font-size: 12.5px;
    line-height: 1.38;
    color: #f1f5f9;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .hint {
    font-size: 11px;
    color: #94a3b8;
  }
  .btn {
    padding: 5px 11px;
    border: 2px solid #0b242a;
    background: #22f3e8;
    color: #092228;
    font-size: 11.5px;
    font-weight: 800;
    cursor: pointer;
    box-shadow: 2px 2px 0 #090d16;
  }
  .btn:hover { background: #7df9ff; }
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    background: #22f3e8;
    transform-origin: left center;
    animation: shrink var(--close-ms, 7500ms) linear forwards;
  }
  .card.is-error .bar { background: #fb923c; }
  @keyframes popIn {
    from { opacity: 0; transform: translateY(14px) scale(0.94); }
    to { opacity: 1; transform: none; }
  }
  @keyframes shrink {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
</style>
</head>
<body>
  <div class="card" id="card">
    <div class="head">
      <div class="title">
        <svg width="24" height="12" viewBox="0 0 32 16" shape-rendering="crispEdges" aria-hidden="true">
          <rect x="9" y="2" width="14" height="3" fill="#AEF8F2" />
          <rect x="3" y="6" width="26" height="4" fill="#334155" />
          <rect x="7" y="7" width="3" height="2" fill="#22F3E8" />
          <rect x="15" y="7" width="2" height="2" fill="#FDE047" />
          <rect x="22" y="7" width="3" height="2" fill="#FF7E5F" />
        </svg>
        <span id="title">已完成</span>
      </div>
      <button type="button" class="close" id="closeBtn" aria-label="关闭">×</button>
    </div>
    <div class="sent" id="sent"></div>
    <div class="reply" id="reply"></div>
    <div class="foot">
      <span class="hint">已自动写入 AI 助手对话并执行</span>
      <button type="button" class="btn" id="openBtn">查看对话</button>
    </div>
    <div class="bar" id="bar"></div>
  </div>
  <script>
    window.__setPopup = function (opts) {
      var card = document.getElementById('card');
      if (opts.isError) card.classList.add('is-error');
      document.getElementById('title').textContent = opts.title || '已完成';
      document.getElementById('sent').textContent = opts.sentExcerpt || '';
      document.getElementById('reply').textContent = opts.replyExcerpt || '';
      var bar = document.getElementById('bar');
      bar.style.setProperty('--close-ms', (opts.autoCloseMs || 7500) + 'ms');
      document.getElementById('closeBtn').addEventListener('click', function () {
        window.close();
      });
      document.getElementById('openBtn').addEventListener('click', function () {
        if (window.pa && window.pa.desktop && window.pa.desktop.openAgent) {
          void window.pa.desktop.openAgent();
        }
        window.close();
      });
    };
  </script>
</body>
</html>`

const CLASSIC_DONE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif;
  }
  .card {
    position: relative;
    height: calc(100% - 12px);
    margin: 6px;
    padding: 13px 16px 14px;
    background: #FAF9F6;
    color: #191816;
    border: 1px solid rgba(25, 24, 22, 0.12);
    border-radius: 16px;
    box-shadow: 0 12px 28px rgba(20, 18, 16, 0.14);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    animation: popIn 220ms cubic-bezier(0.22, 0.8, 0.3, 1) forwards;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 650;
    color: #191816;
  }
  .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: rgba(224, 109, 83, 0.12);
    color: #E06D53;
    flex: none;
  }
  .card.is-error .mark {
    background: rgba(201, 138, 46, 0.14);
    color: #C98A2E;
  }
  .close {
    width: 24px;
    height: 24px;
    border: 1px solid rgba(25, 24, 22, 0.10);
    border-radius: 999px;
    background: #FFFFFF;
    color: #847F77;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    display: grid;
    place-items: center;
  }
  .close:hover {
    color: #191816;
    background: #F4F2ED;
  }
  .sent {
    font-size: 11.5px;
    color: #847F77;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reply {
    font-size: 12.5px;
    line-height: 1.42;
    color: #4A4742;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .hint {
    font-size: 11px;
    color: #847F77;
  }
  .btn {
    padding: 5px 13px;
    border: 0;
    border-radius: 999px;
    background: #191816;
    color: #FAF9F6;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn:hover { opacity: 0.88; }
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: #E06D53;
    transform-origin: left center;
    animation: shrink var(--close-ms, 7500ms) linear forwards;
  }
  .card.is-error .bar { background: #C98A2E; }
  @keyframes popIn {
    from { opacity: 0; transform: translateY(10px) scale(0.97); }
    to { opacity: 1; transform: none; }
  }
  @keyframes shrink {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
</style>
</head>
<body>
  <div class="card" id="card">
    <div class="head">
      <div class="title">
        <span class="mark" aria-hidden="true">
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
            <path d="M8 1.5L9.7 6.3L14.5 8L9.7 9.7L8 14.5L6.3 9.7L1.5 8L6.3 6.3L8 1.5Z" fill="currentColor"/>
          </svg>
        </span>
        <span id="title">已摘录并投递</span>
      </div>
      <button type="button" class="close" id="closeBtn" aria-label="关闭">×</button>
    </div>
    <div class="sent" id="sent"></div>
    <div class="reply" id="reply"></div>
    <div class="foot">
      <span class="hint">已写入 AI 助手对话并整理</span>
      <button type="button" class="btn" id="openBtn">查看对话</button>
    </div>
    <div class="bar" id="bar"></div>
  </div>
  <script>
    window.__setPopup = function (opts) {
      var card = document.getElementById('card');
      if (opts.isError) card.classList.add('is-error');
      document.getElementById('title').textContent = opts.title || '已摘录并投递';
      document.getElementById('sent').textContent = opts.sentExcerpt || '';
      document.getElementById('reply').textContent = opts.replyExcerpt || '';
      var bar = document.getElementById('bar');
      bar.style.setProperty('--close-ms', (opts.autoCloseMs || 7500) + 'ms');
      document.getElementById('closeBtn').addEventListener('click', function () {
        window.close();
      });
      document.getElementById('openBtn').addEventListener('click', function () {
        if (window.pa && window.pa.desktop && window.pa.desktop.openAgent) {
          void window.pa.desktop.openAgent();
        }
        window.close();
      });
    };
  </script>
</body>
</html>`

export function showDesktopUfoOverlay(
  display: Display,
  cursor: Point,
  payload: ClipboardSnapshotDto,
  uiStyle: OverlayUiStyle = 'pixel16'
): Promise<void> {
  if (activeOverlayWindow && !activeOverlayWindow.isDestroyed()) {
    try {
      activeOverlayWindow.destroy()
    } catch {
      // ignore destroy error
    }
    activeOverlayWindow = null
  }

  const isClassic = uiStyle === 'classic'
  const isNebula = uiStyle === 'nebula'
  const scene = computeUfoScene(display.bounds, cursor, payload)
  const win = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  activeOverlayWindow = win
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  // Windows may initially constrain the transparent window to the work area.
  if (isNebula) win.setBounds(display.bounds)

  return new Promise((resolve) => {
    let settled = false
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null

    const finish = (): void => {
      if (settled) return
      settled = true
      if (cleanupTimer) {
        clearTimeout(cleanupTimer)
        cleanupTimer = null
      }
      if (activeOverlayWindow === win) activeOverlayWindow = null
      if (!win.isDestroyed()) {
        try {
          win.destroy()
        } catch {
          // ignore
        }
      }
      resolve()
    }

    win.on('closed', finish)
    win.webContents.once('did-finish-load', async () => {
      if (win.isDestroyed()) {
        finish()
        return
      }
      let initData = JSON.stringify({
        scene,
        imageDataUrl: payload.kind === 'image' ? (payload.imageDataUrl ?? null) : null
      })
      if (isNebula) {
        const lens: LensBounds | null = await win.webContents
          .executeJavaScript(`window.__prepareBlackHole(${initData})`).catch(() => null)
        if (!lens || win.isDestroyed()) return finish()
        initData = JSON.stringify(await captureBackdrop(display, lens))
        if (win.isDestroyed()) return
      }
      win.showInactive()
      const entryFn = isNebula ? '__startBlackHole' : isClassic ? '__startClassicExtract' : '__startUfo'
      void win.webContents.executeJavaScript(`window.${entryFn}(${initData})`).catch(() => undefined)
      if (cleanupTimer) clearTimeout(cleanupTimer)
      cleanupTimer = setTimeout(finish, isNebula ? NEBULA_OVERLAY_DURATION_MS : isClassic ? 2450 : 3800)
    })

    // Safety fallback in case load fails
    cleanupTimer = setTimeout(finish, 5000)
    const overlayHtml = isNebula ? NEBULA_OVERLAY_HTML : isClassic ? CLASSIC_OVERLAY_HTML : UFO_OVERLAY_HTML
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(overlayHtml))
  })
}

export function showUfoCompletePopup(
  display: Display,
  options: UfoPopupOptions,
  uiStyle: OverlayUiStyle = 'pixel16'
): void {
  if (popupTimer) {
    clearTimeout(popupTimer)
    popupTimer = null
  }
  if (activePopupWindow && !activePopupWindow.isDestroyed()) {
    try {
      activePopupWindow.destroy()
    } catch {
      // ignore
    }
    activePopupWindow = null
  }

  const isClassic = uiStyle === 'classic'
  const autoCloseMs = options.autoCloseMs ?? 7500
  const width = 376
  const height = 152
  const x = display.workArea.x + display.workArea.width - width - 16
  const y = display.workArea.y + display.workArea.height - height - 16

  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  activePopupWindow = win
  win.setAlwaysOnTop(true, 'screen-saver')

  win.on('closed', () => {
    if (activePopupWindow === win) activePopupWindow = null
    if (popupTimer) {
      clearTimeout(popupTimer)
      popupTimer = null
    }
  })

  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return
    win.showInactive()
    const payload = JSON.stringify({
      title: options.title,
      sentExcerpt: options.sentExcerpt,
      replyExcerpt: options.replyExcerpt,
      isError: Boolean(options.isError),
      autoCloseMs
    })
    void win.webContents.executeJavaScript(`window.__setPopup(${payload})`).catch(() => undefined)
    popupTimer = setTimeout(() => {
      if (!win.isDestroyed()) {
        try {
          win.close()
        } catch {
          // ignore
        }
      }
    }, autoCloseMs)
  })

  const doneHtml = uiStyle === 'nebula' ? NEBULA_DONE_HTML : isClassic ? CLASSIC_DONE_HTML : UFO_DONE_HTML
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doneHtml))
}

export function destroyUfoOverlays(): void {
  if (popupTimer) {
    clearTimeout(popupTimer)
    popupTimer = null
  }
  if (activeOverlayWindow && !activeOverlayWindow.isDestroyed()) {
    try {
      activeOverlayWindow.destroy()
    } catch {
      // ignore
    }
    activeOverlayWindow = null
  }
  if (activePopupWindow && !activePopupWindow.isDestroyed()) {
    try {
      activePopupWindow.destroy()
    } catch {
      // ignore
    }
    activePopupWindow = null
  }
}
