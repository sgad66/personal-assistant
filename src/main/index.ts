import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, net, safeStorage, screen, shell, Tray, type Point, type Rectangle } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'
import { copyMissing, importProfile } from './shared-storage'
import { protectWindowNavigation } from './window-navigation'
import { createAppContext } from './app-context'
import { registerIpcHandlers } from './ipc/handlers'
import { registerFocusTimer } from './focus-timer'
import { createSyncRuntime } from './sync/runtime'
import { registerSocial } from './social/runtime'
import { GatherService } from './gather/service'
import { skinSchema, type OrbSkin } from '@shared/forum'
import { assistantCalendar } from './social/dispatcher'
import { DesktopMonitorService } from './monitor/monitor-service'
import { LocalWebsiteBrowser } from './connectors/website-browser'
import { WebsiteVault, websiteDirectory } from './connectors/website-vault'
import type { ConciergeNotice } from './concierge/service'
import { MonitorScheduler } from './monitor/monitor-scheduler'
import { AutoLaunchService } from './services/auto-launch-service'
import { Notifier } from './reminder/notifier'
import { registerShield } from './reminder/shield-runtime'
import {
  IPC_CHANNELS,
  type AutoLaunchPatch,
  type ClipboardSnapshotDto,
  type ConnectorsView,
  type GoalChangeNotice,
  type SubmitEnvelope
} from '@shared/ipc-contracts'
import { summarizeUfoReply } from '@shared/capture/ufo-scene'
import { computeImageResizeTarget } from '@shared/ai/local-ai'
import { buildSplashHtml, splashBackgroundColor } from '@shared/ui/splash-html'
import { normalizeFontPreset, type FontPreset } from '@shared/ui/font-presets'
import fontPresetCss from '@shared/ui/font-presets.css?raw'
import { destroyUfoOverlays, showDesktopUfoOverlay, showUfoCompletePopup } from './ufo-overlay'
import { PlainFileVault, type ICredentialVault } from './ai/credential-vault'
import { SafeStorageVault } from './ai/safe-storage-vault'
import { setHttpFetchImpl } from './providers/http-client'

let mainWindow: BrowserWindow | null = null
let websiteBrowser: LocalWebsiteBrowser | undefined
let wakeOnStartup = false
let splashWindow: BrowserWindow | null = null
let miniWindow: BrowserWindow | null = null
type MiniMode = 'widget' | 'orb'
const MINI_WIDGET_WIDTH = 320
const MINI_WIDGET_HEIGHT = 180
const MINI_ORB_SIZE = 72
const MINI_ORB_HOVER_WIDTH = 340
const MINI_ORB_HOVER_HEIGHT = 208
const MINI_ORB_SLIDE_MS = 180
const MINI_FRAME_MS = 16
const MINI_DRAG_THRESHOLD = 4
const MINI_ORB_IDLE_MS = 800
const MINI_ORB_LEAVE_MS = 90
const MINI_NATIVE_DRAG = process.platform === 'win32'
const MINI_ORB_SHAPE = process.platform === 'win32' || process.platform === 'linux'
let miniMode: MiniMode = 'widget'
let miniReady = false
let miniWantsVisible = false
let miniOrbHovered = false
let miniOrbTucked = false
let miniOrbBounds: Rectangle | null = null
let miniWidgetPos: Rectangle | null = null
let miniOrbSide: 'left' | 'right' = 'right'
let miniOrbUp = false
// The orb's logical bounds always describe the ball, even with the panel open.
let miniOrbOffset: Point = { x: 0, y: 0 }
let miniFixedSize: Pick<Rectangle, 'width' | 'height'> | null = null
let miniMouseDown: Point | null = null
let miniMouseUp: Point | null = null
let miniDragState: {
  cursorStart: Point
  offsetX: number
  offsetY: number
  bounds: Rectangle
  moved: boolean
} | null = null
const miniTimers: {
  motion?: NodeJS.Timeout
  move?: NodeJS.Immediate
  leave?: NodeJS.Timeout
  hoverCheck?: NodeJS.Timeout
  idle?: NodeJS.Timeout
  clip?: NodeJS.Timeout
} = {}
let currentUiStyle: 'pixel16' | 'classic' | 'nebula' = 'pixel16'
let currentFontPreset: FontPreset = 'theme'
let orbSkin: OrbSkin = 'follow'
let currentTheme: 'light' | 'dark' = 'light'
let tray: Tray | null = null
let isQuitting = false
let closeToTray = true
let splashStartedAt = 0
let startupPercent = 8
let startupStage = '正在准备运行环境'
let startupDetail = '正在检查本机运行环境…'
let startupStepIndex = 0
let startupHydrated = false
let ufoCaptureBusy = false
let focusMode = false
let focusTimer: ReturnType<typeof registerFocusTimer> | undefined
const DESKTOP_SCAN_SHORTCUT = 'Ctrl+Shift+S'
const CAPTURE_SHORTCUTS = ['CommandOrControl+Shift+V', 'Alt+V']
let desktopScanShortcutRegistered = false

const progressFile = process.env.PA_PROGRESS_FILE?.trim() || ''
const externalSplash = process.env.PA_LAUNCHER_SPLASH === '1'
const isSilentStart = process.argv.includes('--silent') || process.env.PA_START_SILENT === '1'

const TRAY_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABjSURBVFhH7c6xCQAhFINh57lR3MqJrnMBy9viFtFeQUIUbf4HaR4kfCHHp95M6B+nAwDAFFDevy7dl4bNPgB0gDDmdAAA0AHOAdgKEMacDgAAOsA5AFsBwpjTmQJOBACA64AGPZAyNWzs46oAAAAASUVORK5CYII='
let context: ReturnType<typeof createAppContext> | null = null
let autoLaunchService: AutoLaunchService | null = null
let closeSocial: (() => void) | undefined

function buildAppSplashHtml(): string {
  return buildSplashHtml({
    uiStyle: currentUiStyle,
    theme: currentTheme,
    percent: 0,
    stage: startupStage,
    detail: startupDetail,
    stepIndex: startupStepIndex,
    showSteps: true
  })
}

function buildMiniHtml(initialStyle: 'pixel16' | 'classic' | 'nebula', fontPreset: FontPreset): string {
  return `<!doctype html>
<html lang="zh-CN" data-ui-theme="${initialStyle}" data-font-preset="${fontPreset}">
<head>
<meta charset="utf-8" />
<style>
  ${fontPresetCss}
  * { box-sizing: border-box; }
  button { font-family: var(--interface-font, revert); }
  body {
    margin: 0; height: 100vh; background: transparent; overflow: hidden;
    font-family: var(--interface-font, "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif);
    color: #f4efe4; -webkit-user-select: none;
  }
  .card {
    position: relative; display: flex; flex-direction: column; gap: 7px;
    height: 100%; padding: 15px 17px 14px; border-radius: 18px;
    background: #1b1915; border: 1px solid rgba(244, 239, 228, 0.14);
    box-shadow: 0 22px 55px rgba(0, 0, 0, 0.32);
    cursor: grab; overflow: hidden; touch-action: none;
    -webkit-app-region: ${MINI_NATIVE_DRAG ? 'drag' : 'no-drag'};
  }
  .card button { -webkit-app-region: no-drag; }
  body.is-dragging .card,
  body.is-dragging .orb-ball { cursor: grabbing !important; }
  .halo { position: absolute; right: -40px; top: -60px; width: 160px; height: 160px; border-radius: 50%; background: radial-gradient(circle, rgba(182, 74, 42, 0.35), transparent 68%); }
  .px-deco { display: none; }
  .px-cat { display: none; }
  .top { position: relative; display: flex; align-items: center; gap: 8px; }
  .mark { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px; background: #b64a2a; color: #fffaf3; font-family: var(--interface-font, Georgia, "Songti SC", serif); font-size: 15px; font-weight: 600; flex-shrink: 0; }
  .mark-px { display: none; }
  .brand-row { display: flex; align-items: center; gap: 5px; }
  .brand { font-size: 12px; font-weight: 600; letter-spacing: -0.01em; }
  .px-badge { display: none; }
  .meta { font-size: 9px; color: #a89f8f; }
  .status { display: flex; align-items: center; gap: 5px; margin-left: auto; font-size: 9px; color: #c8bfae; }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: #8fd3b4; box-shadow: 0 0 0 2px rgba(143, 211, 180, 0.2); }
  .clock { position: relative; margin-top: 3px; font-family: var(--interface-font, Georgia, "Times New Roman", serif); font-size: 31px; line-height: 1; letter-spacing: -0.04em; }
  .next { position: relative; max-width: 192px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; color: #d9d2c2; margin-top: auto; }
  .open {
    position: absolute; right: 14px; bottom: 13px;
    height: 26px; padding: 0 10px; border: 0; border-radius: 999px;
    background: #b64a2a; color: #fffaf3; font-size: 10px; font-weight: 600;
    cursor: pointer;
  }
  .open:hover { background: #d96a45; }
  .collapse {
    position: relative; width: 24px; height: 24px; flex-shrink: 0;
    border: 1px solid rgba(244, 239, 228, 0.2); border-radius: 7px;
    background: rgba(255, 255, 255, 0.05); color: #d9d2c2;
    font-size: 13px; line-height: 1; cursor: pointer;
  }
  .collapse:hover { background: rgba(217, 106, 69, 0.25); color: #fffaf3; }
  .orb-ui { display: none; position: relative; }
  body.is-orb { padding: 0; }
  body.is-orb .card { display: none; }
  body.is-orb .orb-ui { display: block; width: 100%; height: 100%; }
  .orb-ball {
    position: absolute; top: 0; right: 0; z-index: 2;
    width: ${MINI_ORB_SIZE}px; height: ${MINI_ORB_SIZE}px; padding: 0;
    display: grid; place-items: center; border: 0; background: none;
    cursor: grab; touch-action: none;
    -webkit-app-region: ${MINI_NATIVE_DRAG ? 'drag' : 'no-drag'};
  }
  .orb-visual {
    position: relative; display: grid; place-items: center; width: 60px; height: 60px;
    border: 2px solid #b64a2a; border-radius: 50%;
    background: #1b1915; color: #f2d6c4;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.34), inset 0 0 0 3px rgba(255, 255, 255, 0.06);
    pointer-events: none;
    transform: translateX(var(--orb-shift, 0px));
    transition: transform ${MINI_ORB_SLIDE_MS}ms cubic-bezier(0.2, 0.75, 0.25, 1);
  }
  body.is-orb-tucked { --orb-shift: ${MINI_ORB_SIZE / 2}px; }
  body.is-orb-tucked.is-orb-left { --orb-shift: -${MINI_ORB_SIZE / 2}px; }
  body.is-dragging .orb-visual { transition: none; }
  .orb-face { width: 34px; height: 34px; }
  .orb-eye {
    transform-box: fill-box; transform-origin: center;
    animation: orb-blink 16s infinite ease-in-out;
  }
  @keyframes orb-blink {
    0%, 20.6%, 21.9%, 46.3%, 47.6%, 70%, 71.3%, 72%, 73.3%, 97.7%, 99%, 100% { transform: scaleY(1); }
    21.2%, 46.9%, 70.6%, 72.6%, 98.3% { transform: scaleY(0.15); }
  }
  .orb-flash-clip {
    position: absolute; inset: 0; z-index: 4; overflow: hidden; border-radius: inherit;
  }
  .orb-flash {
    position: absolute; inset: 0; opacity: 0;
    background: linear-gradient(115deg, transparent 32%, rgba(255, 248, 220, 0.65) 50%, transparent 68%);
  }
  .orb-orbit { display: none; }
  .orb-notice {
    position: absolute; right: -2px; bottom: -1px; min-width: 20px; height: 18px;
    padding: 0 4px; display: grid; place-items: center;
    border: 2px solid #1b1915; border-radius: 999px;
    background: #8fd3b4; color: #1b1915; font-size: 9px; font-weight: 700;
    z-index: 5; pointer-events: none;
  }
  .orb-panel {
    position: absolute; left: 6px; top: 6px; right: 78px; height: min(184px, calc(100% - 12px));
    display: none; padding: 11px 12px; flex-direction: column; gap: 5px;
    border: 1px solid rgba(244, 239, 228, 0.18); border-radius: 14px;
    background: #1b1915; color: #f4efe4;
    box-shadow: 0 3px 6px rgba(0, 0, 0, 0.34);
  }
  body.is-orb-left .orb-ball { left: 0; right: auto; }
  body.is-orb-up .orb-ball { top: auto; bottom: 0; }
  body.is-orb-left .orb-panel { left: 78px; right: 6px; }
  /* Never paint a cut-off panel during a native mode/size change. */
  @media (min-width: 280px) and (min-height: 196px) {
    body.is-orb-hover .orb-panel { display: flex; }
  }
  .orb-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .orb-title { font-size: 11px; font-weight: 700; }
  .orb-live { color: #8fd3b4; font-size: 8px; white-space: nowrap; }
  .orb-clock { font-family: var(--interface-font, Georgia, "Times New Roman", serif); font-size: 23px; line-height: 1; }
  .orb-row { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: center; gap: 6px; font-size: 10px; }
  .orb-row > span { color: #a89f8f; }
  .orb-row > strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .orb-goal-track { height: 3px; overflow: hidden; background: rgba(255, 255, 255, 0.1); }
  .orb-goal-fill { display: block; width: 0; height: 100%; background: #d96a45; transition: width 180ms ease; }
  .orb-actions { display: flex; gap: 6px; margin-top: auto; }
  .orb-actions button {
    flex: 1; height: 24px; border: 1px solid rgba(244, 239, 228, 0.16); border-radius: 7px;
    background: rgba(255, 255, 255, 0.07); color: #f4efe4;
    font-size: 9px; cursor: pointer;
  }
  .orb-actions button:last-child { border-color: #b64a2a; background: #b64a2a; }
  .orb-actions button:hover { filter: brightness(1.12); }
  .orb-tip { color: #8f8678; font-size: 8px; text-align: center; }

  /* ==================== 16-Bit Pixel RPG Mini Widget ==================== */
  html[data-ui-theme="pixel16"] {
    --px-bg: #111836;
    --px-bg-alt: #1A244D;
    --px-border: #070B1A;
    --px-hi: #3D5299;
    --px-sh: #060914;
    --px-text: #E8F4FF;
    --px-sub: #95B2E0;
    --px-accent: #38BDF8;
    --px-accent-text: #070B1A;
    --px-dot: #4ADE80;
    --px-gold: #FACC15;
    --px-scan: rgba(0, 0, 0, 0.14);
  }
  html[data-ui-theme="pixel16"][data-sky-mode="day"] {
    --px-bg: #FFF9EB;
    --px-bg-alt: #F4E8CE;
    --px-border: #2C223B;
    --px-hi: #FFFFFF;
    --px-sh: #C7B28E;
    --px-text: #221A2E;
    --px-sub: #5E4E6E;
    --px-accent: #FF6B35;
    --px-accent-text: #FFFFFF;
    --px-dot: #2EC4B6;
    --px-gold: #FFB703;
    --px-scan: rgba(44, 34, 59, 0.045);
  }
  html[data-ui-theme="pixel16"][data-sky-mode="dusk"] {
    --px-bg: #2E1F3D;
    --px-bg-alt: #3E2A52;
    --px-border: #170D21;
    --px-hi: #6D4C85;
    --px-sh: #1A0F26;
    --px-text: #FFF3E2;
    --px-sub: #E3C2B0;
    --px-accent: #FF7B47;
    --px-accent-text: #1A0F26;
    --px-dot: #FFCA3A;
    --px-gold: #FFCA3A;
    --px-scan: rgba(0, 0, 0, 0.12);
  }
  html[data-ui-theme="pixel16"] body {
    padding: 3px;
    font-family: var(--interface-font, "DotGothic16", "Silkscreen", "Cascadia Mono", "Consolas", "Microsoft YaHei", monospace);
    color: var(--px-text);
    image-rendering: pixelated;
  }
  html[data-ui-theme="pixel16"] .card {
    padding: 12px 14px 12px;
    border-radius: 0;
    background: var(--px-bg);
    border: 3px solid var(--px-border);
    box-shadow:
      inset 3px 3px 0 0 var(--px-hi),
      inset -3px -3px 0 0 var(--px-sh),
      4px 4px 0 0 rgba(0, 0, 0, 0.45);
  }
  html[data-ui-theme="pixel16"] .card::after {
    content: "";
    position: absolute;
    inset: 3px;
    pointer-events: none;
    background: repeating-linear-gradient(
      0deg,
      transparent 0px,
      transparent 2px,
      var(--px-scan) 2px,
      var(--px-scan) 4px
    );
  }
  html[data-ui-theme="pixel16"] .halo { display: none; }
  html[data-ui-theme="pixel16"] .px-deco {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  html[data-ui-theme="pixel16"] .px-star {
    position: absolute;
    width: 3px;
    height: 3px;
    background: var(--px-gold);
    opacity: 0.75;
    animation: pxTwinkle 1.8s steps(2, end) infinite;
  }
  html[data-ui-theme="pixel16"] .px-star.s1 { right: 16px; top: 48px; animation-delay: 0s; }
  html[data-ui-theme="pixel16"] .px-star.s2 { right: 54px; top: 64px; width: 2px; height: 2px; background: var(--px-accent); animation-delay: 0.6s; }
  html[data-ui-theme="pixel16"] .px-star.s3 { right: 28px; top: 76px; width: 2px; height: 2px; animation-delay: 1.1s; }
  html[data-ui-theme="pixel16"] .px-cat {
    display: block;
    position: absolute;
    right: 22px;
    bottom: 46px;
    width: 28px;
    height: 22px;
    pointer-events: none;
    animation: pxBob 1.6s steps(2, end) infinite;
  }
  html[data-ui-theme="pixel16"] .mark {
    width: 28px;
    height: 28px;
    border-radius: 0;
    background: var(--px-bg-alt);
    color: var(--px-accent);
    border: 2px solid var(--px-border);
    box-shadow: inset 2px 2px 0 var(--px-hi), 2px 2px 0 rgba(0, 0, 0, 0.35);
  }
  html[data-ui-theme="pixel16"] .mark-classic { display: none; }
  html[data-ui-theme="pixel16"] .mark-px { display: block; }
  html[data-ui-theme="pixel16"] .brand {
    font-size: 12px;
    font-weight: 700;
    color: var(--px-text);
    letter-spacing: 0.02em;
  }
  html[data-ui-theme="pixel16"] .px-badge {
    display: inline-block;
    padding: 1px 4px;
    font-size: 8px;
    font-weight: 700;
    background: var(--px-border);
    color: var(--px-gold);
    border: 1px solid var(--px-hi);
    line-height: 1.1;
  }
  html[data-ui-theme="pixel16"] .meta {
    font-size: 10px;
    color: var(--px-sub);
  }
  html[data-ui-theme="pixel16"] .status {
    padding: 3px 7px;
    background: var(--px-bg-alt);
    border: 2px solid var(--px-border);
    box-shadow: 2px 2px 0 rgba(0, 0, 0, 0.32);
    color: var(--px-text);
    font-size: 10px;
    font-weight: 700;
  }
  html[data-ui-theme="pixel16"] .dot {
    width: 6px;
    height: 6px;
    border-radius: 0;
    background: var(--px-dot);
    border: 1px solid var(--px-border);
    box-shadow: none;
    animation: pxTwinkle 1.4s steps(2, end) infinite;
  }
  html[data-ui-theme="pixel16"] .clock {
    margin-top: 2px;
    font-family: var(--interface-font, "Press Start 2P", "Silkscreen", "Cascadia Mono", "Consolas", monospace);
    font-size: 28px;
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: 0.06em;
    color: var(--px-text);
    text-shadow: 2px 2px 0 var(--px-sh);
  }
  html[data-ui-theme="pixel16"][data-sky-mode="day"] .clock {
    text-shadow: 2px 2px 0 rgba(44, 34, 59, 0.22);
  }
  html[data-ui-theme="pixel16"] .next {
    max-width: 176px;
    padding: 3px 7px;
    background: var(--px-bg-alt);
    border: 2px solid var(--px-border);
    color: var(--px-text);
    font-size: 10.5px;
    font-weight: 600;
  }
  html[data-ui-theme="pixel16"] .open {
    right: 12px;
    bottom: 11px;
    height: 28px;
    padding: 0 11px;
    border-radius: 0;
    border: 2px solid var(--px-border);
    background: var(--px-accent);
    color: var(--px-accent-text);
    font-family: inherit;
    font-size: 11px;
    font-weight: 700;
    box-shadow:
      inset 2px 2px 0 rgba(255, 255, 255, 0.28),
      inset -2px -2px 0 rgba(0, 0, 0, 0.22),
      2px 2px 0 rgba(0, 0, 0, 0.42);
    transition: transform 60ms steps(1);
  }
  html[data-ui-theme="pixel16"] .open:hover {
    filter: brightness(1.08);
  }
  html[data-ui-theme="pixel16"] .open:active {
    transform: translate(2px, 2px);
    box-shadow: none;
  }
  html[data-ui-theme="pixel16"] .collapse {
    width: 24px; height: 24px; border-radius: 0;
    border: 2px solid var(--px-border); background: var(--px-bg-alt); color: var(--px-accent);
    box-shadow: 2px 2px 0 rgba(0, 0, 0, 0.32); font-family: inherit; font-weight: 700;
  }
  html[data-ui-theme="pixel16"] .collapse:hover { background: var(--px-accent); color: var(--px-accent-text); }
  html[data-ui-theme="pixel16"] body.is-orb { padding: 0; }
  html[data-ui-theme="pixel16"] .orb-visual {
    border: 3px solid var(--px-border); background: var(--px-bg); color: var(--px-accent);
    box-shadow: inset 3px 3px 0 var(--px-hi), inset -3px -3px 0 var(--px-sh), 4px 4px 0 rgba(0, 0, 0, 0.42);
  }
  html[data-ui-theme="pixel16"] .orb-notice {
    border: 2px solid var(--px-border); border-radius: 0; background: var(--px-dot); color: var(--px-accent-text);
  }
  html[data-ui-theme="pixel16"] .orb-panel {
    border-radius: 0; border: 3px solid var(--px-border); background: var(--px-bg); color: var(--px-text);
    box-shadow: inset 2px 2px 0 var(--px-hi), inset -2px -2px 0 var(--px-sh), 4px 4px 0 rgba(0, 0, 0, 0.42);
  }
  html[data-ui-theme="pixel16"] .orb-live { color: var(--px-dot); }
  html[data-ui-theme="pixel16"] .orb-clock {
    font-family: var(--interface-font, "Press Start 2P", "Silkscreen", "Cascadia Mono", "Consolas", monospace);
    font-size: 20px; font-weight: 800; letter-spacing: 0.05em; text-shadow: 2px 2px 0 var(--px-sh);
  }
  html[data-ui-theme="pixel16"] .orb-row > span { color: var(--px-sub); }
  html[data-ui-theme="pixel16"] .orb-goal-track { background: var(--px-bg-alt); border: 1px solid var(--px-border); }
  html[data-ui-theme="pixel16"] .orb-goal-fill { background: var(--px-accent); }
  html[data-ui-theme="pixel16"] .orb-actions button {
    border: 2px solid var(--px-border); border-radius: 0; background: var(--px-bg-alt); color: var(--px-text);
    font-family: inherit; font-weight: 700; box-shadow: 2px 2px 0 rgba(0, 0, 0, 0.3);
  }
  html[data-ui-theme="pixel16"] .orb-actions button:last-child { background: var(--px-accent); color: var(--px-accent-text); }
  html[data-ui-theme="pixel16"] .orb-tip { color: var(--px-sub); }
  @keyframes pxTwinkle {
    0%, 100% { opacity: 0.9; }
    50% { opacity: 0.35; }
  }
  @keyframes pxBob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-2px); }
  }

  /* ==================== Nebula Space Mini Widget ==================== */
  html[data-ui-theme="nebula"] body { color: #eef4ff; }
  html[data-ui-theme="nebula"] .card {
    gap: 5px;
    padding: 13px 16px 12px;
    border-radius: 18px;
    border: 1px solid rgba(168, 196, 255, 0.16);
    color: #eef4ff;
    background:
      radial-gradient(1.4px 1.4px at 12% 22%, rgba(255, 255, 255, 0.85), transparent 100%),
      radial-gradient(1.2px 1.2px at 27% 64%, rgba(200, 220, 255, 0.7), transparent 100%),
      radial-gradient(1px 1px at 41% 18%, rgba(255, 255, 255, 0.55), transparent 100%),
      radial-gradient(1.3px 1.3px at 55% 82%, rgba(210, 230, 255, 0.6), transparent 100%),
      radial-gradient(1px 1px at 72% 30%, rgba(255, 255, 255, 0.5), transparent 100%),
      radial-gradient(1.6px 1.6px at 88% 12%, rgba(255, 255, 255, 0.65), transparent 100%),
      radial-gradient(120% 95% at 86% 74%, rgba(126, 164, 222, 0.3), transparent 60%),
      radial-gradient(90% 130% at 102% -8%, rgba(96, 130, 205, 0.26), transparent 62%),
      linear-gradient(154deg, #08101f 0%, #0b1730 46%, #12213f 100%);
    box-shadow:
      0 20px 48px rgba(2, 6, 16, 0.55),
      0 0 0 1px rgba(6, 10, 22, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.07),
      0 0 34px rgba(96, 146, 240, 0.08);
  }
  html[data-ui-theme="nebula"] .halo {
    display: block;
    right: -96px;
    top: -64px;
    width: 220px;
    height: 220px;
    opacity: 0.55;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 26%, #bdd6f0 0%, #83a3c6 14%, #4d6987 32%, #2a3d56 52%, #152137 72%, #070e1a 92%);
    box-shadow: inset -26px -20px 48px rgba(0, 0, 0, 0.7), 0 0 44px rgba(120, 165, 235, 0.1);
  }
  html[data-ui-theme="nebula"] .halo::after {
    content: '';
    position: absolute;
    left: -22px;
    top: 94px;
    width: 264px;
    height: 58px;
    border-radius: 50%;
    border: 2px solid rgba(246, 208, 143, 0.55);
    border-top-color: rgba(246, 208, 143, 0.12);
    transform: rotate(-16deg);
    box-shadow: 0 0 16px rgba(246, 208, 143, 0.18);
  }
  html[data-ui-theme="nebula"] .top { gap: 9px; }
  html[data-ui-theme="nebula"] .mark {
    position: relative;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    border: 1px solid rgba(160, 190, 255, 0.25);
    background: linear-gradient(160deg, #233a5f, #0e1a31);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35), inset 0 0 12px rgba(120, 170, 240, 0.25);
  }
  html[data-ui-theme="nebula"] .mark-classic,
  html[data-ui-theme="nebula"] .mark-px { display: none; }
  html[data-ui-theme="nebula"] .mark::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 15px;
    height: 15px;
    margin: -8px 0 0 -8px;
    border-radius: 50%;
    background: radial-gradient(circle at 34% 30%, #dcecff, #93b6dd 30%, #52779f 55%, #243a58 80%, #0d1930 100%);
    box-shadow: inset -3px -2px 5px rgba(0, 0, 0, 0.55);
  }
  html[data-ui-theme="nebula"] .mark::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 25px;
    height: 8px;
    margin: -4px 0 0 -12.5px;
    border-radius: 50%;
    border: 1.5px solid rgba(246, 208, 143, 0.85);
    border-top-color: rgba(246, 208, 143, 0.12);
    transform: rotate(-18deg);
  }
  html[data-ui-theme="nebula"] .brand { font-size: 12.5px; font-weight: 650; letter-spacing: 0.01em; color: #eef4ff; }
  html[data-ui-theme="nebula"] .meta { font-size: 9px; color: #8ea3c2; }
  html[data-ui-theme="nebula"] .status {
    margin-left: auto;
    padding: 4px 8px;
    border-radius: 999px;
    border: 1px solid rgba(160, 190, 255, 0.18);
    background: rgba(15, 26, 46, 0.78);
    color: #d5e3f7;
    font-size: 9px;
    gap: 5px;
    white-space: nowrap;
  }
  html[data-ui-theme="nebula"] .dot {
    width: 6px;
    height: 6px;
    background: #5ce0b0;
    box-shadow: 0 0 8px rgba(92, 224, 176, 0.9), 0 0 0 2px rgba(92, 224, 176, 0.14);
  }
  html[data-ui-theme="nebula"] .collapse {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid rgba(160, 190, 255, 0.22);
    background: rgba(20, 33, 56, 0.7);
    color: #cfe0f5;
    font-size: 11px;
  }
  html[data-ui-theme="nebula"] .collapse:hover { background: rgba(56, 82, 122, 0.6); color: #ffffff; }
  html[data-ui-theme="nebula"] .clock {
    position: relative;
    margin-top: 4px;
    font-family: var(--interface-font, "Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif);
    font-size: 44px;
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1;
    color: #f4f8ff;
    text-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
  }
  html[data-ui-theme="nebula"] #date {
    position: relative;
    margin-top: 3px;
    font-size: 10px;
    color: #8ea3c2;
  }
  html[data-ui-theme="nebula"] .next {
    position: relative;
    margin-top: auto;
    padding-right: 96px;
    font-size: 10.5px;
    color: #b9c9e0;
  }
  html[data-ui-theme="nebula"] .open {
    right: 14px;
    bottom: 12px;
    height: 27px;
    padding: 0 13px;
    border-radius: 999px;
    border: 1px solid rgba(255, 235, 200, 0.6);
    background: linear-gradient(180deg, #f9dda6, #efc277);
    color: #241a0b;
    font-size: 10px;
    font-weight: 700;
    box-shadow: 0 6px 18px rgba(244, 205, 139, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  }
  html[data-ui-theme="nebula"] .open:hover { filter: brightness(1.06); }

  html[data-ui-theme="nebula"] .orb-visual {
    width: 64px;
    height: 64px;
    border: 1px solid rgba(175, 205, 255, 0.28);
    border-radius: 50%;
    background: radial-gradient(circle at 50% 38%, rgba(58, 84, 126, 0.92) 0%, rgba(20, 32, 56, 0.97) 58%, rgba(7, 12, 24, 1) 100%);
    box-shadow:
      0 0 0 1px rgba(8, 13, 24, 0.9),
      0 1px 3px rgba(0, 0, 0, 0.55),
      inset 0 0 20px rgba(120, 165, 235, 0.22),
      0 0 4px rgba(96, 146, 240, 0.22);
  }
  html[data-ui-theme="nebula"] .orb-face { display: none; }
  html[data-ui-theme="nebula"] .orb-orbit {
    display: block; position: absolute; inset: 3px;
    transform: rotate(-18deg) scaleY(0.8);
  }
  .orb-orbit-spin {
    position: absolute; inset: 0; animation: orb-orbit 8s infinite linear;
  }
  .orb-orbit-spin::before, .orb-orbit-spin::after {
    content: ''; position: absolute; border-radius: 50%;
    animation: orb-starlight 4s infinite ease-in-out alternate;
  }
  .orb-orbit-spin::before {
    top: 0; left: 50%; width: 5px; height: 5px; background: #f4cd8b;
    box-shadow: 0 0 6px #f4cd8b;
  }
  .orb-orbit-spin::after {
    bottom: 3px; right: 19%; width: 3px; height: 3px; background: #a9d2ff;
    box-shadow: 0 0 5px #8fc2ff; animation-direction: alternate-reverse;
  }
  @keyframes orb-orbit { to { transform: rotate(1turn); } }
  @keyframes orb-starlight { from { opacity: 0.45; transform: scale(0.8); } to { opacity: 1; transform: scale(1); } }
  @media (prefers-reduced-motion: reduce) {
    .orb-eye, .orb-orbit-spin, .orb-orbit-spin::before, .orb-orbit-spin::after { animation: none; }
    .orb-visual { transition: none; }
  }
  html[data-ui-theme="nebula"] .orb-visual::before {
    content: '';
    position: absolute;
    z-index: 1;
    left: 50%;
    top: 50%;
    width: 36px;
    height: 36px;
    margin: -18px 0 0 -18px;
    border-radius: 50%;
    background: radial-gradient(circle at 34% 30%, #dcecff 0%, #a9c8e8 20%, #6d92bc 42%, #35516f 64%, #122036 88%);
    box-shadow: inset -7px -6px 13px rgba(0, 0, 0, 0.55), 0 0 14px rgba(140, 180, 240, 0.3);
  }
  html[data-ui-theme="nebula"] .orb-visual::after {
    content: '';
    position: absolute;
    z-index: 2;
    left: 50%;
    top: 50%;
    width: 54px;
    height: 16px;
    margin: -8px 0 0 -27px;
    border-radius: 50%;
    border: 2px solid rgba(246, 208, 143, 0.85);
    border-top-color: rgba(246, 208, 143, 0.12);
    transform: rotate(-18deg);
    filter: drop-shadow(0 0 4px rgba(246, 208, 143, 0.35));
  }
  html[data-ui-theme="nebula"] .orb-notice {
    right: -1px;
    bottom: -1px;
    min-width: 15px;
    height: 15px;
    padding: 0 2px;
    border: 2px solid #0a1222;
    border-radius: 999px;
    background: #5ce0b0;
    color: #06251c;
    font-size: 7.5px;
    line-height: 1;
    box-shadow: 0 0 10px rgba(92, 224, 176, 0.7);
  }
  html[data-ui-theme="nebula"] .orb-panel {
    border: 1px solid rgba(168, 196, 255, 0.2);
    border-radius: 16px;
    color: #eaf2ff;
    background: linear-gradient(160deg, rgba(18, 30, 52, 0.97), rgba(8, 14, 27, 0.99));
    box-shadow: 0 3px 6px rgba(2, 7, 18, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }
  html[data-ui-theme="nebula"] .orb-title { color: #eef4ff; }
  html[data-ui-theme="nebula"] .orb-live { color: #5ce0b0; }
  html[data-ui-theme="nebula"] .orb-clock {
    font-family: var(--interface-font, "Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif);
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #f4f8ff;
  }
  html[data-ui-theme="nebula"] .orb-row > span { color: #8ea3c2; }
  html[data-ui-theme="nebula"] .orb-goal-track { border-radius: 999px; background: rgba(255, 255, 255, 0.08); }
  html[data-ui-theme="nebula"] .orb-goal-fill { border-radius: 999px; background: linear-gradient(90deg, #8fc2ff, #f4cd8b); }
  html[data-ui-theme="nebula"] .orb-actions button {
    border-radius: 999px;
    border: 1px solid rgba(168, 196, 255, 0.22);
    background: rgba(255, 255, 255, 0.06);
    color: #dfeaf9;
  }
  html[data-ui-theme="nebula"] .orb-actions button:last-child {
    border-color: rgba(255, 235, 200, 0.5);
    background: linear-gradient(180deg, #f9dda6, #efc277);
    color: #241a0b;
    font-weight: 700;
  }
  html[data-ui-theme="nebula"] .orb-tip { color: #7f93b2; }
</style>
</head>
<body>
  <div class="card">
    <div class="halo"></div>
    <div class="px-deco" aria-hidden="true">
      <span class="px-star s1"></span>
      <span class="px-star s2"></span>
      <span class="px-star s3"></span>
    </div>
    <svg class="px-cat" viewBox="0 0 14 11" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="2" y="1" width="2" height="2" fill="#FFB703" />
      <rect x="10" y="1" width="2" height="2" fill="#FFB703" />
      <rect x="3" y="2" width="1" height="1" fill="#FF8FA3" />
      <rect x="10" y="2" width="1" height="1" fill="#FF8FA3" />
      <rect x="2" y="3" width="10" height="6" fill="#FFF7E6" />
      <rect x="3" y="2" width="8" height="1" fill="#FFF7E6" />
      <rect x="3" y="9" width="8" height="1" fill="#E4DACB" />
      <rect x="4" y="5" width="2" height="2" fill="#170D21" />
      <rect x="8" y="5" width="2" height="2" fill="#170D21" />
      <rect x="4" y="5" width="1" height="1" fill="#FFFFFF" />
      <rect x="8" y="5" width="1" height="1" fill="#FFFFFF" />
      <rect x="3" y="7" width="1" height="1" fill="#FF8FA3" />
      <rect x="10" y="7" width="1" height="1" fill="#FF8FA3" />
      <rect x="6" y="7" width="2" height="1" fill="#170D21" />
    </svg>
    <div class="top">
      <div class="mark">
        <span class="mark-classic">日</span>
        <svg class="mark-px" viewBox="0 0 12 12" width="16" height="16" shape-rendering="crispEdges" fill="none">
          <rect x="3" y="1" width="6" height="1" fill="currentColor" />
          <rect x="3" y="10" width="6" height="1" fill="currentColor" />
          <rect x="1" y="3" width="1" height="6" fill="currentColor" />
          <rect x="10" y="3" width="1" height="6" fill="currentColor" />
          <rect x="2" y="2" width="1" height="1" fill="currentColor" />
          <rect x="9" y="2" width="1" height="1" fill="currentColor" />
          <rect x="2" y="9" width="1" height="1" fill="currentColor" />
          <rect x="9" y="9" width="1" height="1" fill="currentColor" />
          <rect x="5" y="3" width="1" height="4" fill="#FF6B35" />
          <rect x="6" y="6" width="3" height="1" fill="#FF6B35" />
        </svg>
      </div>
      <div>
        <div class="brand-row"><div class="brand">AI 日程助手</div><span class="px-badge">16-BIT</span></div>
        <div class="meta">桌面悬浮 · 可拖动</div>
      </div>
      <div class="status"><span class="dot"></span><span id="count">今天</span></div>
      <button class="collapse" id="collapse" type="button" title="缩成侧边悬浮球" aria-label="缩成侧边悬浮球">»</button>
    </div>
    <div class="clock" id="clock">--:--</div>
    <div class="meta" id="date"></div>
    <div class="next" id="next">正在读取日程…</div>
    <button class="open" id="open">打开主窗口</button>
  </div>
  <div class="orb-ui" id="orbStage">
    <div class="orb-panel" aria-label="今日概览">
      <div class="orb-head"><span class="orb-title">AI 日程助手</span><span class="orb-live">● 在线</span></div>
      <div class="orb-clock" id="orbClock">--:--</div>
      <div class="orb-row"><span>待办</span><strong id="orbTodo">正在读取…</strong></div>
      <div class="orb-row"><span>下一项</span><strong id="orbNext">正在读取…</strong></div>
      <div class="orb-row"><span>目标</span><strong id="orbGoal">正在读取…</strong></div>
      <div class="orb-goal-track" aria-hidden="true"><i class="orb-goal-fill" id="orbGoalFill"></i></div>
      <div class="orb-actions">
        <button type="button" id="orbExpand">展开小窗</button>
        <button type="button" id="orbOpen">打开主窗口</button>
      </div>
      <div class="orb-tip">按住拖动 · 点击小球展开小窗</div>
    </div>
    <button class="orb-ball" id="orbBall" type="button" title="拖动或点击展开小窗" aria-label="展开小窗">
      <span class="orb-visual">
        <svg class="orb-face" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="3" height="3" fill="#ffe2b5"/>
          <rect x="11" y="2" width="3" height="3" fill="#ffe2b5"/>
          <rect x="3" y="3" width="1" height="1" fill="#ff947d"/>
          <rect x="12" y="3" width="1" height="1" fill="#ff947d"/>
          <rect x="2" y="4" width="12" height="9" fill="#fff7e2"/>
          <rect x="3" y="13" width="10" height="1" fill="#f3ddaa"/>
          <rect class="orb-eye" x="5" y="7" width="2" height="2" fill="#1b1c36"/>
          <rect class="orb-eye" x="9" y="7" width="2" height="2" fill="#1b1c36"/>
          <rect x="3" y="9" width="2" height="1" fill="#ff8f8f"/>
          <rect x="11" y="9" width="2" height="1" fill="#ff8f8f"/>
          <rect x="7" y="10" width="2" height="1" fill="#1b1c36"/>
        </svg>
        <span class="orb-orbit" aria-hidden="true"><span class="orb-orbit-spin"></span></span>
        <span class="orb-flash-clip" aria-hidden="true"><span class="orb-flash" id="orbFlash"></span></span>
        <span class="orb-notice" id="orbCount">0</span>
      </span>
    </button>
  </div>
  <script>
    (function () {
      var currentMode = 'widget';
      var activeDrag = null;
      var clockTimer = null;
      var hoverLoadTimer = null;
      var loadVersion = 0;
      var flash = null;
      var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      function byId(id) { return document.getElementById(id); }
      function two(value) { return String(value).padStart(2, '0'); }
      function skyModeOfHour(hour) {
        if (hour >= 7.2 && hour < 15.6) return 'day';
        if ((hour >= 5.2 && hour < 7.2) || (hour >= 15.6 && hour < 18.6)) return 'dusk';
        return 'night';
      }
      function applySky() {
        var now = new Date();
        var hour = now.getHours() + now.getMinutes() / 60;
        document.documentElement.dataset.skyMode = skyModeOfHour(hour);
      }
      window.__applyMiniTheme = function (style, fontPreset) {
        document.documentElement.dataset.uiTheme =
          style === 'classic' ? 'classic' : style === 'nebula' ? 'nebula' : 'pixel16';
        document.documentElement.dataset.fontPreset = fontPreset;
        applySky();
      };
      window.__setMiniMode = function (mode, hovered, side, up, tucked) {
        if (mode !== currentMode) clearPointerDrag();
        var wasHovered = document.body.classList.contains('is-orb-hover');
        currentMode = mode === 'orb' ? 'orb' : 'widget';
        document.body.classList.toggle('is-orb', currentMode === 'orb');
        document.body.classList.toggle('is-orb-hover', currentMode === 'orb' && hovered === true);
        document.body.classList.toggle('is-orb-left', currentMode === 'orb' && side === 'left');
        document.body.classList.toggle('is-orb-up', currentMode === 'orb' && up === true);
        document.body.classList.toggle('is-orb-tucked', currentMode === 'orb' && tucked === true);
        if (!hovered) clearTimeout(hoverLoadTimer);
        else if (!wasHovered) hoverLoadTimer = setTimeout(load, 150);
      };
      function tick() {
        var now = new Date();
        var timeText = two(now.getHours()) + ':' + two(now.getMinutes());
        byId('clock').textContent = timeText;
        byId('orbClock').textContent = timeText;
        var weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
        byId('date').textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekday;
        applySky();
      }
      function requestOrbHover(hovered) {
        if (currentMode === 'orb' && !activeDrag) void window.pa.desktop.setMiniOrbHover(hovered);
      }

      function clearPointerDrag() {
        if (!activeDrag) return;
        var drag = activeDrag;
        activeDrag = null;
        document.body.classList.remove('is-dragging');
        if (drag.element.hasPointerCapture(drag.pointerId)) drag.element.releasePointerCapture(drag.pointerId);
      }

      function concludePointerDrag(phase) {
        if (!activeDrag) return;
        clearPointerDrag();
        void window.pa.desktop.miniDrag(phase);
      }

      function attachDrag(el) {
        el.addEventListener('pointerdown', function (ev) {
          if (activeDrag || !ev.isPrimary || ev.button !== 0) return;
          if (el.id !== 'orbBall' && ev.target.closest('button, a, input')) return;
          try { el.setPointerCapture(ev.pointerId); } catch (_) { return; }
          activeDrag = { element: el, pointerId: ev.pointerId };
          document.body.classList.add('is-dragging');
          void window.pa.desktop.miniDrag('start');
        });
        el.addEventListener('pointerup', function (ev) {
          if (activeDrag && activeDrag.pointerId === ev.pointerId) concludePointerDrag('end');
        });
        function cancel(ev) {
          if (activeDrag && activeDrag.pointerId === ev.pointerId) concludePointerDrag('cancel');
        }
        el.addEventListener('pointercancel', cancel);
        el.addEventListener('lostpointercapture', cancel);
      }

      function stopClock() {
        clearInterval(clockTimer);
        clockTimer = null;
      }
      function updateClock() {
        stopClock();
        if (document.hidden) return;
        tick();
        clockTimer = setInterval(tick, 30000);
      }
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          clearTimeout(hoverLoadTimer);
          concludePointerDrag('cancel');
        }
        updateClock();
      });
      window.addEventListener('pagehide', function () {
        concludePointerDrag('cancel');
        stopClock();
      });
      window.addEventListener('blur', function () { concludePointerDrag('cancel'); });
      updateClock();

      if (!${MINI_NATIVE_DRAG}) {
        attachDrag(document.querySelector('.card'));
        attachDrag(byId('orbBall'));
      }

      byId('open').addEventListener('click', function () {
        window.pa.desktop.showMain();
      });
      byId('orbOpen').addEventListener('click', function () {
        window.pa.desktop.showMain();
      });
      byId('collapse').addEventListener('click', function () {
        window.pa.desktop.showOrb();
      });
      byId('orbBall').addEventListener('click', function (ev) {
        if (ev.detail === 0) void window.pa.desktop.showMini();
      });
      byId('orbBall').addEventListener('mouseenter', function () {
        if (activeDrag || reducedMotion.matches) return;
        if (flash) flash.cancel();
        flash = byId('orbFlash').animate([
          { transform: 'translateX(-85%)', opacity: 0 },
          { opacity: 0.55, offset: 0.4 },
          { transform: 'translateX(85%)', opacity: 0 }
        ], { duration: 500, easing: 'ease-out' });
      });
      byId('orbExpand').addEventListener('click', function () {
        window.pa.desktop.showMini();
      });
      byId('orbStage').addEventListener('mouseenter', function () { requestOrbHover(true); });
      byId('orbBall').addEventListener('mousemove', function () {
        if (!document.body.classList.contains('is-orb-hover')) requestOrbHover(true);
      });
      byId('orbStage').addEventListener('mouseleave', function () { requestOrbHover(false); });

      async function load() {
        var version = ++loadVersion;
        try {
          var home = await window.pa.app.bootstrap({ contractVersion: window.paContractVersion });
          var results = await Promise.all([
            window.pa.schedule.week({ weekStart: home.currentWeekStart }),
            window.pa.goal.list().catch(function () { return []; })
          ]);
          if (version !== loadVersion) return;
          var week = results[0];
          var goals = results[1];
          var today = week.days.filter(function (day) { return day.isToday; })[0];
          var items = today ? today.items : [];
          var now = Date.now();
          var remaining = items.filter(function (item) {
            return item.timeLabel === 'all_day_pending' || item.endAt > now;
          });
          var current = items.filter(function (item) {
            return item.timeLabel === 'timed' && item.startAt <= now && item.endAt > now;
          }).sort(function (a, b) { return a.startAt - b.startAt; })[0];
          var next = current || items.filter(function (item) {
            return item.timeLabel === 'timed' && item.startAt > now;
          }).sort(function (a, b) { return a.startAt - b.startAt; })[0];
          var nextText = items.length > 0 ? '今天的安排已经结束' : '今天还没有安排';
          if (next) {
            var start = new Date(next.startAt);
            nextText = current ? '进行中 · ' + next.title : two(start.getHours()) + ':' + two(start.getMinutes()) + ' ' + next.title;
          }
          var todoText = remaining.length > 0
            ? '今天还有 ' + remaining.length + ' 项'
            : items.length > 0 ? '今日安排已完成' : '今天暂无待办';
          var activeGoal = goals.filter(function (goal) { return goal.status === 'active'; })
            .sort(function (a, b) { return a.nextRunAt - b.nextRunAt; })[0];
          var goalText = activeGoal
            ? activeGoal.title + ' · ' + activeGoal.progress + '%'
            : goals.length > 0 ? '暂无进行中的目标' : '还没有设置目标';
          var goalProgress = activeGoal ? Math.max(0, Math.min(100, activeGoal.progress)) : 0;

          byId('count').textContent = '今天 ' + items.length + ' 项';
          byId('next').textContent = nextText;
          byId('orbCount').textContent = String(remaining.length);
          byId('orbTodo').textContent = todoText;
          byId('orbNext').textContent = nextText;
          byId('orbNext').title = nextText;
          byId('orbGoal').textContent = goalText;
          byId('orbGoal').title = goalText;
          byId('orbGoalFill').style.width = goalProgress + '%';
        } catch (error) {
          if (version !== loadVersion) return;
          byId('next').textContent = '打开主窗口查看日程';
          byId('orbTodo').textContent = '暂时无法读取';
          byId('orbNext').textContent = '打开主窗口查看';
          byId('orbGoal').textContent = '暂时无法读取';
          byId('orbGoalFill').style.width = '0%';
        }
      }
      window.__reloadMiniSchedule = load;
      load();
    })();
  </script>
</body>
</html>`
}

const customUserData = process.env.PA_USER_DATA?.trim()
const projectRoot = app.isPackaged ? dirname(process.execPath) : app.getAppPath()
const sharedDir = process.env.PA_SHARED_DIR?.trim() || join(app.getPath('desktop'), '个人助理共享')
if (process.versions.electron) process.env.PA_SHARED_DIR = sharedDir
const dataDir = customUserData || join(sharedDir, 'data')
const oldData = app.getPath('userData')
mkdirSync(dataDir, { recursive: true })
app.setPath('userData', dataDir)
app.setPath('sessionData', dataDir)

function loadInitialUiPrefs(): void {
  const candidates = [
    join(dataDir, 'ui-prefs.json'),
    join(projectRoot, '.launcher', 'ui-theme.json')
  ]
  for (const file of candidates) {
    try {
      if (!existsSync(file)) continue
      const parsed = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, '')) as {
        uiStyle?: unknown
        fontPreset?: unknown
        theme?: unknown
        orbSkin?: unknown
        closeToTray?: unknown
      }
      currentUiStyle = parsed.uiStyle === 'classic' ? 'classic' : parsed.uiStyle === 'nebula' ? 'nebula' : 'pixel16'
      currentFontPreset = normalizeFontPreset(parsed.fontPreset)
      currentTheme = parsed.theme === 'dark' ? 'dark' : 'light'
      orbSkin = skinSchema.catch('follow').parse(parsed.orbSkin)
      if (typeof parsed.closeToTray === 'boolean') closeToTray = parsed.closeToTray
      return
    } catch {
      // 忽略损坏的偏好文件
    }
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): boolean {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(payload), 'utf-8')
    try {
      renameSync(tmp, filePath)
    } catch {
      copyFileSync(tmp, filePath)
    }
    return true
  } catch {
    return false
  }
}

function persistUiPrefs(): boolean {
  const payload = { uiStyle: currentUiStyle, theme: currentTheme, updatedAt: Date.now() }
  const saved = writeJsonAtomic(join(dataDir, 'ui-prefs.json'), { ...payload, orbSkin, closeToTray, fontPreset: currentFontPreset })
  if (!app.isPackaged && !customUserData) {
    writeJsonAtomic(join(projectRoot, '.launcher', 'ui-theme.json'), payload)
  }
  return saved
}

function hydrateStartupProgress(): void {
  if (startupHydrated) return
  startupHydrated = true
  if (!progressFile) return
  try {
    const parsed = JSON.parse(readFileSync(progressFile, 'utf-8')) as {
      percent?: number
      stage?: string
      detail?: string
      stepIndex?: number
      status?: string
    }
    if (!parsed || parsed.status !== 'running') return
    if (typeof parsed.percent === 'number') {
      startupPercent = Math.max(startupPercent, Math.max(0, Math.min(100, Math.round(parsed.percent))))
    }
    if (typeof parsed.stage === 'string' && parsed.stage) startupStage = parsed.stage
    if (typeof parsed.detail === 'string' && parsed.detail) startupDetail = parsed.detail
    if (typeof parsed.stepIndex === 'number') {
      startupStepIndex = Math.max(0, Math.min(3, Math.floor(parsed.stepIndex)))
    }
  } catch {
    // 进度文件可能正被启动器重写，读不到就按默认值继续。
  }
}

function reportStartupProgress(
  percent: number,
  stage: string,
  detail: string,
  status: 'running' | 'done' = 'running',
  stepIndex = 3
): void {
  hydrateStartupProgress()
  const nextPercent = Math.max(0, Math.min(100, Math.round(percent)))
  if (status === 'done' || nextPercent >= startupPercent) {
    startupPercent = status === 'done' ? 100 : nextPercent
    startupStage = stage
    startupDetail = detail
    startupStepIndex = Math.max(0, Math.min(3, Math.floor(stepIndex)))
  }
  const payload = {
    percent: startupPercent,
    stage,
    detail,
    stepIndex: startupStepIndex,
    status,
    mainPid: process.pid,
    updatedAt: Date.now()
  }
  if (progressFile) {
    writeJsonAtomic(progressFile, payload)
  }
  if (splashWindow && !splashWindow.isDestroyed() && splashWindow.isVisible()) {
    void splashWindow.webContents
      .executeJavaScript(`window.__setSplashProgress && window.__setSplashProgress(${JSON.stringify(payload)})`)
      .catch(() => undefined)
  }
}

function extractWakeAckPath(argv: readonly string[]): string | undefined {
  for (const arg of argv) {
    if (arg.startsWith('--wake-ack=')) {
      const target = arg.slice('--wake-ack='.length).trim()
      if (target.length > 0) return target
    }
  }
  return undefined
}

function extractProgressPath(argv: readonly string[]): string | undefined {
  for (const arg of argv) {
    if (arg.startsWith('--progress-file=')) {
      const target = arg.slice('--progress-file='.length).trim()
      if (target.length > 0) return target
    }
  }
  return undefined
}

function writeWakeAck(argv: readonly string[]): void {
  const ackPath = extractWakeAckPath(argv)
  if (ackPath) {
    writeJsonAtomic(ackPath, { ok: true, mainPid: process.pid, wokenAt: Date.now() })
  }
  const remoteProgress = extractProgressPath(argv)
  if (remoteProgress) {
    writeJsonAtomic(remoteProgress, {
      percent: 100,
      stage: '已唤起窗口',
      detail: '正在切换到 AI 日程助手…',
      stepIndex: 3,
      status: 'done',
      mainPid: process.pid,
      updatedAt: Date.now()
    })
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  if (!customUserData) {
    const legacy = join(projectRoot, '.app-data')
    importProfile(dataDir, [legacy, oldData, join(app.getPath('appData'), 'personal-assistant')])
    for (const base of [legacy, projectRoot, ...(app.isPackaged ? [process.resourcesPath] : [])]) {
      const models = join(base, 'models')
      if (existsSync(models) && !existsSync(join(sharedDir, 'models'))) copyMissing(models, join(sharedDir, 'models'))
    }
  }
  if (app.isPackaged && process.platform === 'win32' && !process.argv.includes('--skip-media')) {
    const installer = join(process.resourcesPath, 'scripts', 'launcher', 'bootstrap-media.ps1')
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installer],
      { windowsHide: true, timeout: 1800000, env: { ...process.env, PA_SHARED_DIR: sharedDir } },
      error => { if (error) console.warn('离线识别组件尚未就绪') })
  }
  loadInitialUiPrefs()
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes('--silent')) {
      showMainWindow()
    }
    writeWakeAck(argv)
  })
}

function createSplashWindow(): void {
  splashStartedAt = Date.now()
  const splash = new BrowserWindow({
    width: 460,
    height: 320,
    frame: false,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    skipTaskbar: false,
    alwaysOnTop: false,
    title: 'PA_SPLASH_LOADER',
    backgroundColor: splashBackgroundColor(currentUiStyle, currentTheme),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  splashWindow = splash
  splash.once('ready-to-show', () => {
    if (splash.isDestroyed()) return
    splashStartedAt = Date.now()
    splash.show()
    const latest = { percent: startupPercent, stage: startupStage, detail: startupDetail, stepIndex: startupStepIndex }
    void splash.webContents.executeJavaScript(`window.__setSplashProgress(${JSON.stringify(latest)})`).catch(() => undefined)
  })
  splash.on('closed', () => {
    if (splashWindow === splash) splashWindow = null
  })
  void splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildAppSplashHtml()))
}

function revealWindow(window: BrowserWindow): void {
  reportStartupProgress(100, '启动完成', '正在进入 AI 日程助手…', 'done')
  writeWakeAck(process.argv)
  const override = Number.parseInt(process.env.PA_SPLASH_MS ?? '', 10)
  const minimum = externalSplash ? 0 : Number.isFinite(override) && override > 0 ? override : 0
  const visible = splashWindow && !splashWindow.isDestroyed() && splashWindow.isVisible()
  const wait = Math.max(visible ? 120 : 0, Math.max(minimum, visible ? 420 : 0) - (Date.now() - splashStartedAt))
  setTimeout(() => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
      splashWindow = null
    }
    if (!window.isDestroyed()) {
      window.show()
      window.focus()
    }
  }, wait)
}

function createWindow(options?: { readonly silent?: boolean }): BrowserWindow {
  const silent = options?.silent === true
  const { workAreaSize } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const window = new BrowserWindow({
    width: Math.min(1180, workAreaSize.width),
    height: Math.min(820, workAreaSize.height),
    minWidth: Math.min(400, workAreaSize.width),
    minHeight: Math.min(420, workAreaSize.height),
    show: false,
    title: process.env.PA_WINDOW_TITLE?.trim() || 'AI 日程助手',
    backgroundColor: splashBackgroundColor(currentUiStyle, currentTheme),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  if (!silent) {
    let revealed = false
    const reveal = (): void => {
      if (revealed) return
      revealed = true
      revealWindow(window)
    }
    window.once('ready-to-show', reveal)
    setTimeout(reveal, 8_000)
  }

  const devUrl = process.env.ELECTRON_RENDERER_URL
  const rendererPath = join(__dirname, '../renderer/index.html')
  protectWindowNavigation(window.webContents, devUrl || pathToFileURL(rendererPath).href)
  attachMainWindowListeners(window, silent)
  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(rendererPath)
  }

  return window
}

function setMiniBounds(win: BrowserWindow | null, bounds: Rectangle): boolean {
  if (!win || win.isDestroyed()) return false
  const values = [bounds.x, bounds.y, bounds.width, bounds.height]
  if (!values.every(Number.isFinite)) return false
  const [x, y, width, height] = values.map(Math.round)
  if (![x, y, width, height].every(value => value >= -0x80000000 && value <= 0x7fffffff)) return false
  if (width <= 0 || height <= 0) return false
  win.setBounds({ x, y, width, height })
  // At fractional DPI, Electron's setPosition reads back a rounded-up size
  // and reapplies it on each move. Keep the original DIP size across displays.
  miniFixedSize = screen.getAllDisplays().some(display => !Number.isInteger(display.scaleFactor))
    ? { width, height }
    : null
  return true
}

function clampToWorkArea(bounds: Rectangle, area: Rectangle): Rectangle {
  const { width, height } = bounds
  return {
    ...bounds,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
  }
}

function dockMiniOrb(bounds: Rectangle, area: Rectangle): Rectangle {
  miniOrbSide = bounds.x + bounds.width / 2 < area.x + area.width / 2 ? 'left' : 'right'
  return {
    ...clampToWorkArea(bounds, area),
    x: miniOrbSide === 'left' ? area.x : area.x + Math.max(0, area.width - bounds.width)
  }
}

function clearMiniOrbTimers(): void {
  clearInterval(miniTimers.hoverCheck)
  miniTimers.hoverCheck = undefined
  clearTimeout(miniTimers.leave)
  clearTimeout(miniTimers.idle)
  clearTimeout(miniTimers.clip)
  miniTimers.leave = miniTimers.idle = miniTimers.clip = undefined
}

function stopMiniMotion(): void {
  if (miniTimers.move) clearImmediate(miniTimers.move)
  miniTimers.move = undefined
  clearInterval(miniTimers.motion)
  miniTimers.motion = undefined
  miniDragState = null
}

function resetMiniInteraction(): void {
  stopMiniMotion()
  clearMiniOrbTimers()
  miniMouseDown = miniMouseUp = null
  miniOrbHovered = miniOrbTucked = miniOrbUp = false
}

function syncMiniMode(target: BrowserWindow | null = miniWindow): void {
  if (!target || target.isDestroyed()) return
  const args = [miniMode, miniOrbHovered, miniOrbSide, miniOrbUp, miniOrbTucked]
  void target.webContents
    .executeJavaScript(`window.__setMiniMode && window.__setMiniMode(...${JSON.stringify(args)})`)
    .catch(() => undefined)
}

function containsCursor(bounds: Rectangle, { x, y } = screen.getCursorScreenPoint()): boolean {
  return x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height
}

function canUpdateMiniOrb(win: BrowserWindow): boolean {
  return win === miniWindow && !win.isDestroyed() && win.isVisible() && miniMode === 'orb' && !miniTimers.motion && !miniDragState
}

// Keep the transparent surface at its expanded size on Windows/Linux. Changing
// its shape clips both paint and input without resizing the compositor surface.
function placeMiniOrb(win: BrowserWindow, base: Rectangle): void {
  const area = screen.getDisplayMatching(base).workArea
  const down = area.y + area.height - base.y
  const up = base.y + base.height - area.y
  miniOrbUp = down < MINI_ORB_HOVER_HEIGHT && up > down
  const width = Math.max(base.width, Math.min(MINI_ORB_HOVER_WIDTH, area.width))
  const height = Math.max(base.height, Math.min(MINI_ORB_HOVER_HEIGHT, miniOrbUp ? up : down))
  miniOrbOffset = {
    x: miniOrbSide === 'left' ? 0 : width - base.width,
    y: miniOrbUp ? height - base.height : 0
  }
  setMiniBounds(win, { x: base.x - miniOrbOffset.x, y: base.y - miniOrbOffset.y, width, height })
}

function updateMiniOrbRegion(win: BrowserWindow, base: Rectangle): void {
  if (miniOrbHovered) {
    if (MINI_ORB_SHAPE) win.setShape([])
    else placeMiniOrb(win, base)
    return
  }
  // Only the visible half should intercept clicks. Keep the full logical bounds for drags.
  const width = miniOrbTucked ? base.width / 2 : base.width
  const inset = miniOrbSide === 'left' ? 0 : base.width - width
  if (MINI_ORB_SHAPE) {
    win.setShape([{ x: miniOrbOffset.x + inset, y: miniOrbOffset.y, width, height: base.height }])
  } else {
    miniOrbOffset = { x: 0, y: 0 }
    setMiniBounds(win, { ...base, x: base.x + inset, width })
  }
}

function setMiniOrbHover(win: BrowserWindow, hovered: boolean): void {
  const base = miniOrbBounds
  if (!base || !canUpdateMiniOrb(win)) return
  if (!hovered && (miniOrbTucked || miniTimers.idle)) return
  if (hovered && miniOrbHovered) {
    clearTimeout(miniTimers.leave)
    miniTimers.leave = undefined
    return
  }
  clearMiniOrbTimers()
  if (hovered) {
    miniOrbTucked = false
    miniOrbHovered = true
    updateMiniOrbRegion(win, base)
    syncMiniMode(win)
    // Caption regions don't dispatch DOM mouseleave. Watch only the open panel.
    if (MINI_NATIVE_DRAG) {
      miniTimers.hoverCheck = setInterval(() => {
        if (!canUpdateMiniOrb(win)) return
        const cursor = screen.getCursorScreenPoint()
        if (containsCursor(base, cursor)) return
        // The empty strip above or below the ball isn't part of the preview.
        const overPanel = miniOrbSide === 'left' ? cursor.x >= base.x + base.width : cursor.x < base.x
        if (!overPanel || !containsCursor(win.getBounds(), cursor)) setMiniOrbHover(win, false)
      }, MINI_ORB_LEAVE_MS)
    }
    return
  }
  if (miniOrbHovered) {
    miniOrbHovered = false
    updateMiniOrbRegion(win, base)
    syncMiniMode(win)
  }
  miniTimers.idle = setTimeout(() => {
    miniTimers.idle = undefined
    if (!canUpdateMiniOrb(win)) return
    if (containsCursor(base)) return setMiniOrbHover(win, true)
    miniOrbTucked = true
    syncMiniMode(win)
    // Wait for the slide before shrinking the hit region. Re-entry cancels both timers.
    miniTimers.clip = setTimeout(() => {
      miniTimers.clip = undefined
      if (!canUpdateMiniOrb(win) || !miniOrbTucked) return
      if (containsCursor(base)) return setMiniOrbHover(win, true)
      updateMiniOrbRegion(win, base)
    }, MINI_ORB_SLIDE_MS)
  }, MINI_ORB_IDLE_MS)
}

function requestMiniOrbHover(win: BrowserWindow, hovered: boolean): void {
  if (!miniOrbBounds || !canUpdateMiniOrb(win)) return
  if (MINI_NATIVE_DRAG && !hovered) return
  if (hovered) {
    // The old widget's last local pointer position can fire an enter on mode change.
    if (miniOrbHovered || containsCursor(miniOrbBounds)) setMiniOrbHover(win, true)
    return
  }
  // Ignore transient leave events while the hit region changes under the pointer.
  clearTimeout(miniTimers.leave)
  miniTimers.leave = setTimeout(() => {
    miniTimers.leave = undefined
    if (miniOrbBounds && !containsCursor(miniOrbBounds)) setMiniOrbHover(win, false)
  }, MINI_ORB_LEAVE_MS)
}

function settleMiniOrbHover(win: BrowserWindow): void {
  if (miniOrbBounds && canUpdateMiniOrb(win)) setMiniOrbHover(win, containsCursor(miniOrbBounds))
}

function applyMiniMode(mode: MiniMode): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  resetMiniInteraction()
  miniMode = mode
  const area = screen.getDisplayMatching(win.getBounds()).workArea
  if (mode === 'widget') {
    if (MINI_ORB_SHAPE) win.setShape([])
    const width = Math.min(MINI_WIDGET_WIDTH, Math.max(240, area.width - 16))
    const height = Math.min(MINI_WIDGET_HEIGHT, Math.max(160, area.height - 16))
    const bounds = {
      x: area.x + area.width - width - 16,
      y: area.y + area.height - height - 16,
      ...miniWidgetPos,
      width, height
    }
    const clamped = clampToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea)
    miniWidgetPos = clamped
    setMiniBounds(win, clamped)
  } else {
    const bounds = miniOrbBounds ?? {
      width: MINI_ORB_SIZE, height: MINI_ORB_SIZE,
      x: area.x + area.width - MINI_ORB_SIZE,
      y: area.y + Math.round((area.height - MINI_ORB_SIZE) * 0.4)
    }
    miniOrbBounds = dockMiniOrb(bounds, screen.getDisplayMatching(bounds).workArea)
    if (MINI_ORB_SHAPE) placeMiniOrb(win, miniOrbBounds)
    updateMiniOrbRegion(win, miniOrbBounds)
  }
  syncMiniMode(win)
  settleMiniOrbHover(win)
}

function startMiniDrag(win: BrowserWindow): void {
  const cursorStart = miniMouseDown ?? screen.getCursorScreenPoint()
  const bounds = miniMode === 'orb' ? miniOrbBounds : miniWidgetPos
  if (!bounds || ![cursorStart.x, cursorStart.y].every(Number.isFinite)) return
  stopMiniMotion()
  clearMiniOrbTimers()
  if (miniMode === 'orb' && (miniOrbHovered || miniOrbTucked)) {
    miniOrbHovered = miniOrbTucked = false
    updateMiniOrbRegion(win, bounds)
    syncMiniMode(win)
  }
  miniDragState = {
    cursorStart,
    offsetX: cursorStart.x - bounds.x,
    offsetY: cursorStart.y - bounds.y,
    bounds,
    moved: false
  }
  // The pointer can already have moved by the time the renderer confirms capture.
  if (miniMouseDown && !miniMouseUp) queueMiniMove(win)
}

function queueMiniMove(win: BrowserWindow): void {
  if (!miniDragState || miniTimers.move || miniMouseUp) return
  // Coalesce a burst of native input into one move using the latest cursor.
  miniTimers.move = setImmediate(() => {
    miniTimers.move = undefined
    if (!miniMouseUp) moveMiniWindowToCursor(win)
  })
}

function moveMiniWindow(win: BrowserWindow, next: Rectangle): void {
  const x = miniMode === 'orb' ? next.x - miniOrbOffset.x : next.x
  const y = miniMode === 'orb' ? next.y - miniOrbOffset.y : next.y
  if (miniFixedSize) win.setBounds({ x, y, ...miniFixedSize })
  else win.setPosition(x, y)
  if (miniMode === 'orb') miniOrbBounds = next
  else miniWidgetPos = next
}

function moveMiniWindowToCursor(win: BrowserWindow, cursor?: Point): void {
  const state = miniDragState
  if (!state || win !== miniWindow || win.isDestroyed() || !win.isVisible()) {
    stopMiniMotion()
    return
  }
  const { x, y } = cursor ?? screen.getCursorScreenPoint()
  if (![x, y].every(Number.isFinite)) return
  if (!state.moved && Math.hypot(x - state.cursorStart.x, y - state.cursorStart.y) <= MINI_DRAG_THRESHOLD) return
  state.moved = true
  const next = { ...state.bounds, x: Math.round(x - state.offsetX), y: Math.round(y - state.offsetY) }
  if (next.x === state.bounds.x && next.y === state.bounds.y) return
  moveMiniWindow(win, next)
  state.bounds = next
}

function finishMiniDrag(win: BrowserWindow, cancelled: boolean): void {
  if (!miniDragState) return
  const cursor = miniMouseUp ?? screen.getCursorScreenPoint()
  miniMouseDown = miniMouseUp = null
  if (!cancelled) moveMiniWindowToCursor(win, cursor)
  const state = miniDragState
  stopMiniMotion()
  if (!state?.moved) {
    if (!cancelled && state && miniMode === 'orb') showMiniWindow()
    else settleMiniOrbHover(win)
    return
  }
  const { bounds } = state
  const area = !cancelled && [cursor.x, cursor.y].every(Number.isFinite)
    ? screen.getDisplayNearestPoint(cursor).workArea
    : screen.getDisplayMatching(bounds).workArea
  const safe = clampToWorkArea(bounds, area)
  if (miniMode === 'widget') {
    if (safe.x !== bounds.x || safe.y !== bounds.y) moveMiniWindow(win, safe)
  } else {
    animateMiniOrbDock(win, safe, dockMiniOrb(safe, area))
  }
}

function animateMiniOrbDock(win: BrowserWindow, start: Rectangle, end: Rectangle): void {
  if (start.x !== miniOrbBounds?.x || start.y !== miniOrbBounds.y) moveMiniWindow(win, start)
  const finish = (): void => {
    stopMiniMotion()
    miniOrbBounds = end
    if (MINI_ORB_SHAPE) placeMiniOrb(win, end)
    updateMiniOrbRegion(win, end)
    syncMiniMode(win)
    settleMiniOrbHover(win)
  }
  if (start.x === end.x) return finish()
  const startedAt = performance.now()
  miniTimers.motion = setInterval(() => {
    if (win !== miniWindow || win.isDestroyed() || !win.isVisible() || miniMode !== 'orb') {
      stopMiniMotion()
      return
    }
    const progress = Math.min(1, (performance.now() - startedAt) / MINI_ORB_SLIDE_MS)
    const x = Math.round(start.x + (end.x - start.x) * (1 - (1 - progress) ** 3))
    if (x !== miniOrbBounds?.x) moveMiniWindow(win, { ...start, x })
    if (progress === 1) finish()
  }, MINI_FRAME_MS)
}

function installNativeOrbDrag(win: BrowserWindow): void {
  // Windows routes draggable regions to the non-client area, bypassing DOM input.
  const WM_NCMOUSEMOVE = 0x00a0
  const WM_NCLBUTTONDOWN = 0x00a1
  const WM_CAPTURECHANGED = 0x0215
  const WM_EXITSIZEMOVE = 0x0232
  const HTCAPTION = 2
  win.hookWindowMessage(WM_NCMOUSEMOVE, () => {
    if (!miniOrbHovered && canUpdateMiniOrb(win)) requestMiniOrbHover(win, true)
  })
  win.hookWindowMessage(WM_NCLBUTTONDOWN, hit => {
    if (hit.readInt32LE() !== HTCAPTION || miniMode !== 'orb' || win !== miniWindow) return
    startMiniDrag(win)
  })
  win.on('will-move', () => {
    if (miniMode === 'orb' && miniDragState) miniDragState.moved = true
  })
  function release(): void {
    const drag = miniDragState
    if (!drag || miniMode !== 'orb') return
    // A click releases capture without a move. Let the native move loop unwind
    // before reading the final position or switching back to the widget.
    setImmediate(() => {
      if (drag !== miniDragState || win !== miniWindow || win.isDestroyed()) return
      const { x, y } = win.getBounds()
      const bounds = { ...drag.bounds, x: x + miniOrbOffset.x, y: y + miniOrbOffset.y }
      const cursor = screen.getCursorScreenPoint()
      stopMiniMotion()
      if (!drag.moved && Math.hypot(cursor.x - drag.cursorStart.x, cursor.y - drag.cursorStart.y) <= MINI_DRAG_THRESHOLD) {
        showMiniWindow()
        return
      }
      miniOrbBounds = bounds
      const area = screen.getDisplayNearestPoint(cursor).workArea
      const safe = clampToWorkArea(bounds, area)
      animateMiniOrbDock(win, safe, dockMiniOrb(safe, area))
    })
  }
  win.hookWindowMessage(WM_CAPTURECHANGED, release)
  win.hookWindowMessage(WM_EXITSIZEMOVE, release)
  win.on('moved', release)
}

function createMiniWindow(): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const initialBounds = clampToWorkArea({
    x: area.x + area.width - MINI_WIDGET_WIDTH - 16,
    y: area.y + area.height - MINI_WIDGET_HEIGHT - 16,
    width: MINI_WIDGET_WIDTH, height: MINI_WIDGET_HEIGHT
  }, area)
  const win = new BrowserWindow({
    width: MINI_WIDGET_WIDTH,
    height: MINI_WIDGET_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  setMiniBounds(win, initialBounds)
  win.setAlwaysOnTop(true, 'floating')
  // A Windows caption drag is handled directly by the OS. Remember its final
  // location only on release, keeping the requested size across DPI rounding.
  if (MINI_NATIVE_DRAG) {
    installNativeOrbDrag(win)
    let movingWidget = false
    win.on('will-move', () => { movingWidget = miniMode === 'widget' })
    win.on('moved', () => {
      if (!movingWidget) return
      movingWidget = false
      if (win !== miniWindow || miniMode !== 'widget' || !miniWidgetPos || !win.isVisible()) return
      const { x, y } = win.getBounds()
      const bounds = { ...miniWidgetPos, x, y }
      miniWidgetPos = clampToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea)
      if (x !== miniWidgetPos.x || y !== miniWidgetPos.y) setMiniBounds(win, miniWidgetPos)
    })
  }
  win.webContents.on('input-event', (_event, input) => {
    if (MINI_NATIVE_DRAG) return
    if (input.type === 'mouseDown') {
      miniMouseDown = screen.getCursorScreenPoint()
      miniMouseUp = null
    } else if (input.type === 'mouseMove' || input.type === 'touchMove') {
      queueMiniMove(win)
    } else if (input.type === 'mouseUp') {
      miniMouseUp = screen.getCursorScreenPoint()
    }
  })
  win.once('ready-to-show', () => {
    if (miniWindow !== win || win.isDestroyed()) return
    miniReady = true
    if (miniWantsVisible) win.show()
  })
  win.webContents.on('did-finish-load', () => {
    if (miniWindow !== win || win.isDestroyed()) return
    syncMiniTheme()
    syncMiniMode(win)
    void win.webContents
      .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
      .catch(() => undefined)
  })
  win.on('show', () => settleMiniOrbHover(win))
  win.on('hide', resetMiniInteraction)
  win.webContents.on('render-process-gone', () => {
    if (miniWindow === win) hideMiniWindow()
  })
  win.on('closed', () => {
    if (miniWindow === win) {
      resetMiniInteraction()
      miniWindow = null
      miniReady = false
      miniWantsVisible = false
    }
  })
  protectWindowNavigation(win.webContents)
  void win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(buildMiniHtml(currentUiStyle, currentFontPreset))
  )
  return win
}

function triggerDesktopScan(): void {
  if (focusMode) return
  void context?.monitor?.scanNow({ force: true })
}

function registerDesktopShortcuts(): void {
  try {
    desktopScanShortcutRegistered = globalShortcut.register(DESKTOP_SCAN_SHORTCUT, triggerDesktopScan)
  } catch {
    desktopScanShortcutRegistered = false
  }
  for (const key of CAPTURE_SHORTCUTS) {
    try {
      globalShortcut.register(key, () => { void triggerGlobalUfoCapture() })
    } catch {
      // The shortcut may already belong to another application.
    }
  }
}

function setFocusMode(enabled: boolean): void {
  if (focusMode === enabled || isQuitting) return
  focusMode = enabled
  if (enabled) {
    // Release the desktop shortcuts while the focus workspace is open.
    for (const key of [DESKTOP_SCAN_SHORTCUT, ...CAPTURE_SHORTCUTS]) globalShortcut.unregister(key)
    context?.monitorScheduler?.stop()
    hideMiniWindow()
    destroyUfoOverlays()
  } else {
    registerDesktopShortcuts()
    context?.monitorScheduler?.start()
  }
  refreshTrayMenu()
}

function buildTrayMenu(): Menu {
  if (focusMode) {
    return Menu.buildFromTemplate([
      { label: '返回专注模式', click: () => showMainWindow() },
      { type: 'separator' },
      { label: '退出应用', click: () => app.quit() }
    ])
  }
  const captureLabel =
    currentUiStyle === 'classic'
      ? '✦ 素笺摘录剪贴板 (Ctrl+Shift+V / Alt+V)'
      : currentUiStyle === 'nebula'
        ? '◉ 黑洞吞入剪贴板 (Ctrl+Shift+V / Alt+V)'
        : '🛸 UFO 捕获剪贴板 (Ctrl+Shift+V / Alt+V)'
  return Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => showMainWindow() },
    { label: captureLabel, click: () => { void triggerGlobalUfoCapture() } },
    { label: '小窗模式', click: () => showMiniWindow() },
    { label: '侧边悬浮球', click: () => showOrbWindow() },
    { type: 'separator' },
    {
      label: desktopScanShortcutRegistered
        ? `立即扫描桌面 (${DESKTOP_SCAN_SHORTCUT})`
        : `立即扫描桌面（${DESKTOP_SCAN_SHORTCUT} 不可用）`,
      click: triggerDesktopScan
    },
    {
      label: '发起一次询问',
      click: () => {
        void context?.monitor?.runCheckinNow()
      }
    },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])
}

function refreshTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(buildTrayMenu())
}

function createTray(): void {
  if (tray) return
  const icon = nativeImage.createFromDataURL(TRAY_ICON)
  tray = new Tray(icon)
  tray.setToolTip('AI 日程助手')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', () => showMainWindow())
}

function hideToTray(): void {
  createTray()
  hideMiniWindow()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function hideMiniWindow(): void {
  miniWantsVisible = false
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.hide()
}

function syncMiniTheme(): void {
  if (!miniWindow || miniWindow.isDestroyed()) return
  const style = miniMode === 'orb' && orbSkin !== 'follow' ? orbSkin : currentUiStyle
  void miniWindow.webContents
    .executeJavaScript(`window.__applyMiniTheme && window.__applyMiniTheme(${JSON.stringify(style)}, ${JSON.stringify(currentFontPreset)})`)
    .catch(() => undefined)
}

function showMiniWindow(): void {
  showDesktopMini('widget')
}

function showOrbWindow(): void {
  showDesktopMini('orb')
}

function showDesktopMini(mode: MiniMode): void {
  if (focusMode) return
  createTray()
  miniWantsVisible = true
  if (!miniWindow || miniWindow.isDestroyed()) miniWindow = createMiniWindow()
  const win = miniWindow
  applyMiniMode(mode)
  syncMiniTheme()
  void win.webContents
    .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
    .catch(() => undefined)
  if (miniReady) {
    if (!win.isVisible()) win.show()
    win.focus()
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function showMainWindow(page?: 'agent' | 'home'): void {
  if (isQuitting) return
  if (!context) {
    wakeOnStartup = true
    return
  }
  hideMiniWindow()
  focusTimer?.closeFloat()
  const existing = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  const win = existing ?? createWindow({ silent: true })
  mainWindow = win
  if (page) {
    const navigate = (): void => win.webContents.send(IPC_CHANNELS.navigatePage, page)
    if (existing) navigate()
    else win.webContents.once('did-finish-load', navigate)
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.moveTop()
  win.focus()
}

const MAX_CLIPBOARD_IMAGE_BYTES = 10 * 1024 * 1024
const IMAGE_MIME_BY_EXT: Readonly<Record<string, 'image/png' | 'image/jpeg' | 'image/webp'>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

function readSystemClipboard(): ClipboardSnapshotDto {
  if (websiteBrowser?.visible) return { kind: 'empty' }
  try {
    const img = clipboard.readImage()
    if (!img.isEmpty()) {
      const png = img.toPNG()
      if (png.byteLength > 0 && png.byteLength <= MAX_CLIPBOARD_IMAGE_BYTES) {
        const imageBase64 = png.toString('base64')
        return {
          kind: 'image',
          imageBase64,
          imageDataUrl: `data:image/png;base64,${imageBase64}`,
          imageMimeType: 'image/png',
          fileName: 'clipboard.png'
        }
      }
    }
  } catch {
    // ignore native image read failures
  }

  try {
    const fileBuf = clipboard.readBuffer('FileNameW')
    if (fileBuf.length >= 2) {
      const decoded = fileBuf.toString('utf16le')
      const nullIdx = decoded.indexOf('\0')
      const filePath = (nullIdx >= 0 ? decoded.slice(0, nullIdx) : decoded).trim()
      if (filePath && existsSync(filePath)) {
        const mime = IMAGE_MIME_BY_EXT[extname(filePath).toLowerCase()]
        if (mime && statSync(filePath).size <= MAX_CLIPBOARD_IMAGE_BYTES) {
          const bytes = readFileSync(filePath)
          const imageBase64 = bytes.toString('base64')
          return {
            kind: 'image',
            imageBase64,
            imageDataUrl: `data:${mime};base64,${imageBase64}`,
            imageMimeType: mime,
            fileName: basename(filePath) || 'clipboard.png'
          }
        }
      }
    }
  } catch {
    // ignore FileNameW read failures
  }

  const text = clipboard.readText().trim()
  if (text.length > 0) {
    return { kind: 'text', text }
  }
  return { kind: 'empty' }
}

async function triggerGlobalUfoCapture(): Promise<void> {
  if (focusMode || websiteBrowser?.visible) return
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const payload = readSystemClipboard()
  const style = currentUiStyle
  const isClassic = style === 'classic'
  const isNebula = style === 'nebula'

  if (payload.kind === 'empty') {
    showUfoCompletePopup(
      display,
      {
        title: isClassic || isNebula ? '剪贴板为空' : '🛸 剪贴板为空',
        sentExcerpt: '请先在微信或任意窗口选中文字并 Ctrl+C 复制',
        replyExcerpt: isNebula
          ? '复制后按 Ctrl+Shift+V 或 Alt+V，黑洞会在文字旁张开并把内容吸入对话'
          : isClassic
            ? '复制后按 Ctrl+Shift+V 或 Alt+V，素笺摘录会提取内容并送入对话'
            : '复制后按 Ctrl+Shift+V 或 Alt+V，UFO 会从底栏飞出扫描并自动发送',
        isError: true,
        autoCloseMs: 4500
      },
      style
    )
    return
  }

  const ctx = context
  if (ufoCaptureBusy || !ctx) return
  ufoCaptureBusy = true

  try {
    const animPromise = showDesktopUfoOverlay(display, cursor, payload, style)
    const submitPromise = (async (): Promise<{ ok: boolean; replyText: string }> => {
      try {
        const clientMessageId = `ufo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        let envelope: SubmitEnvelope
        if (payload.kind === 'image' && payload.imageBase64) {
          const bytes = Buffer.from(payload.imageBase64, 'base64')
          const mime = payload.imageMimeType ?? 'image/png'
          const tempFilePath = ctx.tempFiles.stageBytes(payload.fileName || 'clipboard.png', bytes, 'image')
          envelope = {
            clientMessageId,
            modality: 'image',
            parts: [{ kind: 'image', tempFilePath, byteSize: bytes.byteLength, mimeType: mime }]
          }
        } else {
          envelope = {
            clientMessageId,
            modality: 'text',
            parts: [{ kind: 'text', text: payload.text ?? '' }]
          }
        }

        const result = await ctx.conversation.submit(envelope)
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.conversationChanged, { revision: Date.now() })
        }
        if (!result.ok) {
          return { ok: false, replyText: '参数校验未通过，未发送成功' }
        }
        const assistant = result.data.assistantMessage
        return {
          ok: assistant.status !== 'failed',
          replyText: assistant.content || '已存入 AI 助手对话。'
        }
      } catch (err) {
        return {
          ok: false,
          replyText: err instanceof Error && err.message ? err.message : '发送过程中发生异常'
        }
      }
    })()

    const [, submitResult] = await Promise.all([animPromise, submitPromise])
    if (focusMode) return
    showUfoCompletePopup(
      display,
      {
        title: submitResult.ok
          ? isNebula
            ? '已被黑洞吞入并投递'
            : isClassic
              ? '已摘录并投递'
              : '✓ UFO 已完成投递'
          : isNebula
            ? '黑洞投递遇到问题'
            : isClassic
              ? '摘录投递遇到问题'
              : '⚠ UFO 投递遇到问题',
        sentExcerpt:
          payload.kind === 'image'
            ? '已发送：剪贴板截图（自动写入 AI 助手对话框）'
            : `已发送：${summarizeUfoReply(payload.text ?? '', 34)}`,
        replyExcerpt: summarizeUfoReply(submitResult.replyText, 78),
        isError: !submitResult.ok,
        autoCloseMs: 7500
      },
      style
    )
  } finally {
    ufoCaptureBusy = false
  }
}

function bootstrapApp(): void {
  const launchSilently = isSilentStart && !wakeOnStartup
  reportStartupProgress(8, '准备运行环境', '正在检查本机运行环境…', 'running', 0)
  if (!launchSilently && !externalSplash) createSplashWindow()
  setHttpFetchImpl((input, init) => net.fetch(input, init as Parameters<typeof net.fetch>[1]))
  const userDataDir = app.getPath('userData')
  let vault: ICredentialVault = new PlainFileVault()
  try {
    const safeVault = new SafeStorageVault()
    if (safeVault.isUsable) vault = safeVault
  } catch {
    vault = new PlainFileVault()
  }
  reportStartupProgress(16, '准备运行环境', '正在解锁本地凭据与模型目录…', 'running', 0)
  const modelsDir = join(sharedDir, 'models')
  const secretBox = {
    seal: (plain: string): string => {
      try {
        if (safeStorage.isEncryptionAvailable()) return 'sys:' + safeStorage.encryptString(plain).toString('base64')
      } catch {
        // 系统加密不可用时退回 base64 包装
      }
      return 'b64:' + Buffer.from(plain, 'utf-8').toString('base64')
    },
    open: (sealed: string): string | undefined => {
      try {
        if (sealed.startsWith('sys:')) return safeStorage.decryptString(Buffer.from(sealed.slice(4), 'base64'))
        if (sealed.startsWith('b64:')) return Buffer.from(sealed.slice(4), 'base64').toString('utf-8')
      } catch {
        return undefined
      }
      return undefined
    }
  }
  reportStartupProgress(28, '加载本地依赖', '正在读取本地数据库与日程…', 'running', 1)
  const websiteVault = new WebsiteVault(websiteDirectory(userDataDir, projectRoot), safeStorage)
  websiteBrowser = new LocalWebsiteBrowser(websiteVault)
  const baseContext = createAppContext({
    githubFetch: (url, init) => net.fetch(url, init as Parameters<typeof net.fetch>[1]),
    website: { browser: websiteBrowser, vault: websiteVault },
    userDataDir,
    modelsDir,
    vault,
    secretBox,
    openExternalUrl: (url) => shell.openExternal(url),
    openFileInFolder: (filePath) => {
      shell.showItemInFolder(filePath)
    },
    resizeImage: (filePath, maxEdgePx) => {
      try {
        const image = nativeImage.createFromPath(filePath)
        if (image.isEmpty()) return null
        const size = image.getSize()
        const target = computeImageResizeTarget(size.width, size.height, maxEdgePx)
        const processed = target.resized
          ? image.resize({ width: target.width, height: target.height, quality: 'good' })
          : image
        return { bytes: processed.toJPEG(85), mimeType: 'image/jpeg' }
      } catch {
        return null
      }
    }
  })
  const bootSnapshot = baseContext.store.snapshot()
  reportStartupProgress(
    46,
    '加载本地依赖',
    `已恢复 ${bootSnapshot.events.length} 条日程、${bootSnapshot.messages.length} 条对话与 ${bootSnapshot.goals.length} 个目标`,
    'running',
    1
  )
  const syncRuntime = createSyncRuntime(baseContext, userDataDir)
  let notifier: Notifier | null = null
  const { shield, stop: stopShield } = registerShield(baseContext, userDataDir, () => mainWindow, digest => {
    if (!baseContext.proactive.isQuietHours()) notifier?.presentDigest(digest)
  })
  app.once('before-quit', stopShield)
  const monitor = new DesktopMonitorService({
    captureScreen: websiteBrowser.captureScreen.bind(websiteBrowser),
    ctx: baseContext,
    userDataDir,
    proactive: baseContext.proactive,
    onNotice: (notice) => {
      const silent = shield.collect('monitor')
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, silent ? { ...notice, silent } : notice)
      }
      if (!silent) notifier?.presentMonitor(notice.title, notice.body, 'agent')
    }
  })
  const monitorScheduler = new MonitorScheduler(monitor)
  context = { ...baseContext, sync: syncRuntime, monitor, monitorScheduler }
  baseContext.conversation.setScreenScanner((opts) => monitor.scanNow(opts))
  const ctx = context
  notifier = new Notifier(() => mainWindow, ctx.logger, {
    isSilentBackground: () => ctx.proactive.silentBackgroundNotify(),
    isFocusMode: () => focusMode,
    allowUrgentInFocus: () => shield.enabled,
    reminderPresentation: () => ctx.proactive.settings().scheduleReminderPresentation,
    showMainWindow,
    clock: ctx.clock
  })

  ctx.events.on('concierge-notice', (notice: ConciergeNotice) => {
    const silent = shield.collect('concierge', notice.urgent)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, { kind: 'detected', at: notice.message.createdAt, ...notice, silent })
    }
    if (!silent) notifier?.presentConcierge(notice.title, notice.body, notice.urgent)
  })

  ctx.events.on('connectors-changed', (view: ConnectorsView) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.connectorsChanged, view)
    }
  })

  ctx.events.on('station-update', (channel: 'desktop' | 'app', message: string) => {
    if (channel === 'desktop') notifier?.presentStation(message)
    else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.stationPopup, message)
  })

  reportStartupProgress(58, '装配本地服务', '正在启动提醒、监听与消息接入…', 'running', 2)
  registerIpcHandlers(ctx, () => mainWindow?.webContents)
  focusTimer = registerFocusTimer(ctx, () => mainWindow, timer => {
    if (!isQuitting) shield.focusChanged(timer)
  })
  closeSocial = registerSocial(userDataDir, {
    calendar: assistantCalendar(ctx.scheduleService, ctx.store),
    onMessage(message) {
      if (message.type === 'focus_status') return
      const urgent = message.type === 'chat' && message.payload.urgent === true
      if (shield.collect('friends', urgent)) return
      const body = message.type === 'schedule_invite' ? '有一条日程邀请待确认' : '收到一条好友消息'
      notifier?.presentFriend(body + '，请前往「好友」查看。', urgent)
    }
  }, () => mainWindow?.webContents)
  const gather = new GatherService(ctx)
  ipcMain.handle(IPC_CHANNELS.gatherAction, (event, action: unknown) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('请在主窗口管理邀请。')
    return gather.dispatch(action)
  })
  ctx.events.on('local-records-reset', () => gather.close())
  app.once('before-quit', () => gather.close())
  void syncRuntime.init()
  reportStartupProgress(68, '装配本地服务', '本地服务已就绪，正在准备主窗口…', 'running', 2)

  ipcMain.handle(IPC_CHANNELS.desktopHideToTray, () => {
    hideToTray()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetCloseToTray, (_event, enabled: unknown) => {
    const next = enabled !== false
    if (closeToTray !== next) {
      closeToTray = next
      persistUiPrefs()
    }
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetFocusMode, (event, enabled: unknown) => {
    if (mainWindow && event.sender === mainWindow.webContents && typeof enabled === 'boolean') {
      setFocusMode(enabled)
    }
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMini, () => {
    showMiniWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowOrb, () => {
    showOrbWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetMiniOrbHover, (event, hovered: unknown) => {
    const win = miniWindow
    if (win && !win.isDestroyed() && event.sender === win.webContents) requestMiniOrbHover(win, hovered === true)
  })

  ipcMain.handle(IPC_CHANNELS.desktopMiniDrag, (event, phase: unknown) => {
    const win = miniWindow
    if (!win || win.isDestroyed() || !win.isVisible() || event.sender !== win.webContents) return
    if (phase === 'start') startMiniDrag(win)
    if (phase === 'end' || phase === 'cancel') finishMiniDrag(win, phase === 'cancel')
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMain, () => {
    showMainWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopOrbSkin, (_event, style: unknown) => {
    if (style === undefined) return orbSkin
    const previous = orbSkin
    orbSkin = skinSchema.parse(style)
    if (!persistUiPrefs()) {
      orbSkin = previous
      throw new Error('悬浮球皮肤保存失败')
    }
    syncMiniTheme()
    return orbSkin
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetUiStyle, (_event, style: unknown, fontPreset?: unknown) => {
    currentUiStyle = style === 'classic' ? 'classic' : style === 'nebula' ? 'nebula' : 'pixel16'
    if (fontPreset !== undefined) currentFontPreset = normalizeFontPreset(fontPreset)
    persistUiPrefs()
    syncMiniTheme()
    refreshTrayMenu()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetTheme, (_event, nextTheme: unknown) => {
    currentTheme = nextTheme === 'dark' ? 'dark' : 'light'
    persistUiPrefs()
    return undefined
  })

  autoLaunchService = new AutoLaunchService({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    projectRoot,
    userDataDir: dataDir,
    setLoginItemSettings: (settings) => {
      app.setLoginItemSettings({
        openAtLogin: settings.openAtLogin,
        path: settings.path,
        args: settings.args
      })
    }
  })

  ipcMain.handle(IPC_CHANNELS.desktopGetAutoLaunch, () => autoLaunchService!.getSettings())

  ipcMain.handle(IPC_CHANNELS.desktopSetAutoLaunch, (_event, patch: unknown) => {
    const raw = (patch && typeof patch === 'object' ? patch : {}) as AutoLaunchPatch
    return autoLaunchService!.updateSettings(raw)
  })

  ipcMain.handle(IPC_CHANNELS.desktopOpenAgent, () => {
    showMainWindow('agent')
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopReadClipboard, () => readSystemClipboard())

  registerDesktopShortcuts()

  ctx.events.on('ai-config-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.aiConfigChanged, notice)
    }
  })

  ctx.events.on('local-ai-changed', (view: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.localAiChanged, view)
    }
  })

  ctx.events.on('schedule-changed', (notice: { revision: number; affectedWeekStarts: number[] }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.scheduleChanged, notice)
    }
  })

  ctx.events.on('reminder-poll', () => {
    ctx.scheduler.pollNow()
  })

  ctx.events.on('reminder-presented', (payload) => {
    notifier?.present(payload)
  })

  ctx.events.on('goal-changed', (notice: GoalChangeNotice) => {
    const silent = notice.reason === 'run' && notice.message && shield.collect('goal')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.goalChanged, silent ? { ...notice, silent } : notice)
    }
  })

  ctx.events.on('memory-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.memoryChanged, notice)
    }
  })

  ctx.events.on('care-ran', (notice: { kind: 'morning' | 'evening' | 'weekly'; message?: { content?: string } }) => {
    const silent = ctx.care.settings().notify === false || shield.collect('care')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.careRan, silent ? { ...notice, silent } : notice)
    }
    if (silent) return
    const firstLine = notice.message?.content?.split('\n').find((line) => line.trim().length > 0) ?? ''
    notifier?.presentCare(
      notice.kind === 'morning' ? '今日计划' : notice.kind === 'evening' ? '晚间回顾' : '每周回顾',
      firstLine
    )
  })

  ctx.events.on('goal-run-finished', (result: { goal?: { title?: string }; summary?: string }) => {
    if (focusMode || shield.refresh().active || !ctx.proactive.tryConsume('goal', ctx.clock())) return
    const title = result.goal?.title ?? '目标'
    const summary = result.summary ?? '我完成了一次进度跟进，打开应用查看最新记录。'
    notifier?.presentGoal(title, summary)
  })

  ctx.events.on('conversation-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.conversationChanged, notice)
    }
  })

  const unbindSyncChanged = syncRuntime.onStateChanged((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.syncChanged, state)
    }
  })
  app.once('before-quit', unbindSyncChanged)

  ctx.events.on('local-records-reset', () => {
    if (miniWindow && !miniWindow.isDestroyed()) {
      void miniWindow.webContents
        .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
        .catch(() => undefined)
    }
  })

  ctx.events.on('mind-event', (notice: { kind: 'serendipity' | 'crystal' | 'kickoff' | 'rescue'; title: string; body: string }) => {
    if (notice.kind === 'rescue') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.mindEvent, notice)
      }
      return
    }
    const channel =
      notice.kind === 'kickoff'
        ? 'mind_kickoff'
        : notice.kind === 'crystal'
          ? 'mind_crystal'
          : 'mind_spark'
    const allowPopup = !shield.collect('mind') && !focusMode && ctx.proactive.tryConsume(channel, ctx.clock())
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(
        IPC_CHANNELS.mindEvent,
        allowPopup ? notice : { ...notice, silent: true }
      )
    }
    if (!allowPopup) return
    if (notice.kind === 'kickoff') {
      notifier?.presentMind(notice.title, notice.body, 'home')
    } else if (notice.kind === 'serendipity' || notice.kind === 'crystal') {
      notifier?.presentMind(notice.title, notice.body, 'home')
    }
  })

  reportStartupProgress(
    externalSplash ? 88 : 74,
    '等待主窗口就绪',
    '正在加载本地日程与 AI 对话模块…',
    'running',
    3
  )
  mainWindow = createWindow({ silent: launchSilently })
  // 托盘图标在首次启动时也要立刻出现，而不是等第一次「关闭到托盘」才创建。
  createTray()
  if (launchSilently) monitor.setBackground(true)
  reportStartupProgress(
    externalSplash ? 94 : 86,
    '加载界面',
    launchSilently ? '正在后台初始化并驻留托盘…' : '正在渲染主界面…',
    'running',
    3
  )
}

function attachMainWindowListeners(win: BrowserWindow, silent: boolean): void {
  win.webContents.on('input-event', (_event, input) => {
    if (input.type === 'mouseDown' || input.type === 'keyDown' || input.type === 'rawKeyDown') {
      context?.events.emit('shield-activity')
    }
  })
  let blurBgTimer: NodeJS.Timeout | undefined
  const clearBlurBgTimer = (): void => {
    clearTimeout(blurBgTimer)
    blurBgTimer = undefined
  }
  const background = (): void => {
    clearBlurBgTimer()
    context?.monitor?.setBackground(true)
  }
  const foreground = (): void => {
    clearBlurBgTimer()
    context?.monitor?.setBackground(false)
  }
  // A session belongs to one renderer document. Hiding to tray keeps it intact.
  const resetFocusMode = (): void => {
    if (mainWindow !== win) return
    focusTimer?.reset(true)
    setFocusMode(false)
  }
  win.webContents.on('did-navigate', resetFocusMode)
  win.webContents.on('render-process-gone', resetFocusMode)
  win.on('closed', () => {
    clearBlurBgTimer()
    if (mainWindow === win) {
      mainWindow = null
      focusTimer?.reset()
      context?.monitor?.setBackground(true)
      setFocusMode(false)
      if (!isQuitting && !closeToTray && process.platform !== 'darwin') {
        app.quit()
      }
    }
  })
  win.on('close', (event) => {
    if (isQuitting || !closeToTray) return
    event.preventDefault()
    hideToTray()
  })
  win.on('hide', background)
  win.on('minimize', background)
  win.on('show', foreground)
  win.on('focus', () => {
    foreground()
    win.webContents.send(IPC_CHANNELS.desktopPresence, 'foreground')
  })
  win.on('restore', foreground)
  win.on('blur', () => {
    win.webContents.send(IPC_CHANNELS.desktopPresence, 'background')
    clearBlurBgTimer()
    blurBgTimer = setTimeout(background, 3 * 60_000)
  })

  win.webContents.once('did-finish-load', () => {
    const ctx = context
    if (!ctx || win.isDestroyed()) return
    if (silent && !win.isVisible()) reportStartupProgress(100, '静默启动完成', '已驻留系统托盘', 'done')
    if (!silent) reportStartupProgress(96, '恢复提醒与订阅', '正在启动提醒、目标与消息接入…', 'running', 3)
    const expired = ctx.scheduler.emitExpiredSummary()
    if (expired > 0) win.webContents.send(IPC_CHANNELS.expiredSummary, { startedEventCount: expired })
    ctx.scheduler.start(15_000)
    ctx.goalScheduler.start(20_000)
    ctx.careScheduler.start(30_000)
    if (!focusMode) ctx.monitorScheduler?.start()
    ctx.mindScheduler.start(60_000)
    ctx.connectors.start()
  })
}

if (gotLock) {
  app.whenReady()
    .then(() => {
      Menu.setApplicationMenu(null)
      app.setAppUserModelId('com.personalassistant.app')
      bootstrapApp()
    })
    .catch(() => app.quit())

  app.on('activate', () => showMainWindow())
  app.on('window-all-closed', () => {
    if (!isQuitting && process.platform !== 'darwin' && (!closeToTray || !tray || tray.isDestroyed())) {
      app.quit()
    }
  })
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('before-quit', () => {
  isQuitting = true
  focusTimer?.reset()
  closeSocial?.()
  context?.connectors.stop()
  destroyUfoOverlays()
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
  if (tray && !tray.isDestroyed()) tray.destroy()
  if (!app.isPackaged) {
    try {
      const stateFile = join(sharedDir, '.launcher', 'state', 'launch-state.json')
      if (existsSync(stateFile)) {
        const parsed = JSON.parse(readFileSync(stateFile, 'utf-8')) as { pid?: number }
        if (parsed.pid === process.pid) unlinkSync(stateFile)
      }
    } catch {
      // 忽略状态文件清理异常
    }
  }
  if (context) {
    context.localAi.shutdown()
    void context.sync?.close()
    context.monitorScheduler?.stop()
    context.mindScheduler.stop()
    context.scheduler.stop()
    context.goalScheduler.stop()
    context.careScheduler.stop()
    context.tempFiles.releaseAll()
    context.store.close()
  }
})
