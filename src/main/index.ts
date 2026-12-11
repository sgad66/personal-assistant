import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, net, safeStorage, screen, shell, Tray } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { createAppContext } from './app-context'
import { registerIpcHandlers } from './ipc/handlers'
import { createSyncRuntime } from './sync/runtime'
import { DesktopMonitorService } from './monitor/monitor-service'
import type { ConciergeNotice } from './concierge/service'
import { MonitorScheduler } from './monitor/monitor-scheduler'
import { CampusNoticeMonitor } from './web/campus-notice-monitor'
import { AutoLaunchService } from './services/auto-launch-service'
import { Notifier } from './reminder/notifier'
import {
  IPC_CHANNELS,
  type AutoLaunchPatch,
  type ClipboardSnapshotDto,
  type ConnectorsView,
  type SubmitEnvelope
} from '@shared/ipc-contracts'
import { summarizeUfoReply } from '@shared/capture/ufo-scene'
import { computeImageResizeTarget } from '@shared/ai/local-ai'
import { buildSplashHtml, splashBackgroundColor } from '@shared/ui/splash-html'
import { destroyUfoOverlays, showDesktopUfoOverlay, showUfoCompletePopup } from './ufo-overlay'
import { PlainFileVault, type ICredentialVault } from './ai/credential-vault'
import { SafeStorageVault } from './ai/safe-storage-vault'
import { setHttpFetchImpl } from './providers/http-client'

let mainWindow: BrowserWindow | null = null
let splashWindow: BrowserWindow | null = null
let miniWindow: BrowserWindow | null = null
type MiniMode = 'widget' | 'orb'
const MINI_WIDGET_WIDTH = 320
const MINI_WIDGET_HEIGHT = 180
const MINI_ORB_SIZE = 72
const MINI_ORB_HOVER_WIDTH = 340
const MINI_ORB_HOVER_HEIGHT = 208
let miniMode: MiniMode = 'widget'
let miniOrbHovered = false
let miniOrbBounds: ReturnType<BrowserWindow['getBounds']> | null = null
let miniWidgetPos: { x: number; y: number } | null = null
let miniOrbSide: 'left' | 'right' = 'right'
let miniDragState: {
  startCursorX: number
  startCursorY: number
  startX: number
  startY: number
  width: number
  height: number
} | null = null
let currentUiStyle: 'pixel16' | 'classic' | 'nebula' = 'pixel16'
let currentTheme: 'light' | 'dark' = 'light'

function normalizeUiStyle(value: unknown): 'pixel16' | 'classic' | 'nebula' {
  return value === 'classic' || value === 'nebula' ? value : 'pixel16'
}
let tray: Tray | null = null
let isQuitting = false
let closeToTray = true
let splashStartedAt = 0
let ufoCaptureBusy = false

const progressFile = process.env.PA_PROGRESS_FILE?.trim() || ''
const externalSplash = process.env.PA_LAUNCHER_SPLASH === '1'
const isSilentStart = process.argv.includes('--silent') || process.env.PA_START_SILENT === '1'

const TRAY_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABjSURBVFhH7c6xCQAhFINh57lR3MqJrnMBy9viFtFeQUIUbf4HaR4kfCHHp95M6B+nAwDAFFDevy7dl4bNPgB0gDDmdAAA0AHOAdgKEMacDgAAOsA5AFsBwpjTmQJOBACA64AGPZAyNWzs46oAAAAASUVORK5CYII='
let context: ReturnType<typeof createAppContext> | null = null
let autoLaunchService: AutoLaunchService | null = null

function buildAppSplashHtml(): string {
  return buildSplashHtml({
    uiStyle: currentUiStyle,
    theme: currentTheme,
    percent: 25,
    stage: '正在启动 AI 日程助手',
    detail: '正在准备本机数据库与提醒调度…',
    stepIndex: 3,
    showSteps: true
  })
}

function buildMiniHtml(initialStyle: 'pixel16' | 'classic'): string {
  return `<!doctype html>
<html lang="zh-CN" data-ui-theme="${initialStyle}">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; height: 100vh; background: transparent; overflow: hidden;
    font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
    color: #f4efe4; -webkit-user-select: none;
  }
  .card {
    position: relative; display: flex; flex-direction: column; gap: 7px;
    height: 100%; padding: 15px 17px 14px; border-radius: 18px;
    background: #1b1915; border: 1px solid rgba(244, 239, 228, 0.14);
    box-shadow: 0 22px 55px rgba(0, 0, 0, 0.32);
    cursor: grab; overflow: hidden;
  }
  body.is-dragging .card,
  body.is-dragging .orb-ball,
  body.is-dragging .orb-head { cursor: grabbing !important; }
  .halo { position: absolute; right: -40px; top: -60px; width: 160px; height: 160px; border-radius: 50%; background: radial-gradient(circle, rgba(182, 74, 42, 0.35), transparent 68%); }
  .px-deco { display: none; }
  .px-cat { display: none; }
  .top { position: relative; display: flex; align-items: center; gap: 8px; }
  .mark { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px; background: #b64a2a; color: #fffaf3; font-family: Georgia, "Songti SC", serif; font-size: 15px; font-weight: 600; flex-shrink: 0; }
  .mark-px { display: none; }
  .brand-row { display: flex; align-items: center; gap: 5px; }
  .brand { font-size: 12px; font-weight: 600; letter-spacing: -0.01em; }
  .px-badge { display: none; }
  .meta { font-size: 9px; color: #a89f8f; }
  .status { display: flex; align-items: center; gap: 5px; margin-left: auto; font-size: 9px; color: #c8bfae; }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: #8fd3b4; box-shadow: 0 0 0 2px rgba(143, 211, 180, 0.2); }
  .clock { position: relative; margin-top: 3px; font-family: Georgia, "Times New Roman", serif; font-size: 31px; line-height: 1; letter-spacing: -0.04em; }
  .next { position: relative; max-width: 192px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; color: #d9d2c2; margin-top: auto; }
  .open {
    position: absolute; right: 14px; bottom: 13px;
    height: 26px; padding: 0 10px; border: 0; border-radius: 999px;
    background: #b64a2a; color: #fffaf3; font-size: 10px; font-weight: 600;
    cursor: pointer; -webkit-app-region: no-drag;
  }
  .open:hover { background: #d96a45; }
  .collapse {
    position: relative; width: 24px; height: 24px; flex-shrink: 0;
    border: 1px solid rgba(244, 239, 228, 0.2); border-radius: 7px;
    background: rgba(255, 255, 255, 0.05); color: #d9d2c2;
    font-size: 13px; line-height: 1; cursor: pointer; -webkit-app-region: no-drag;
  }
  .collapse:hover { background: rgba(217, 106, 69, 0.25); color: #fffaf3; }
  .orb-ui { display: none; }
  body.is-orb { padding: 0; }
  body.is-orb .card { display: none; }
  body.is-orb .orb-ui { display: block; width: 100%; height: 100%; }
  .orb-stage { position: relative; width: 100%; height: 100%; }
  .orb-ball {
    position: absolute; top: 6px; right: 6px; z-index: 2;
    width: 60px; height: 60px; padding: 0; display: grid; place-items: center;
    border: 2px solid #b64a2a; border-radius: 50%;
    background: #1b1915; color: #f2d6c4;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34), inset 0 0 0 3px rgba(255, 255, 255, 0.06);
    cursor: grab;
    transition: transform 120ms ease;
  }
  .orb-ball:hover { transform: translateY(-2px); }
  .orb-ball svg { width: 34px; height: 34px; pointer-events: none; }
  .orb-notice {
    position: absolute; right: -2px; bottom: -1px; min-width: 20px; height: 18px;
    padding: 0 4px; display: grid; place-items: center;
    border: 2px solid #1b1915; border-radius: 999px;
    background: #8fd3b4; color: #1b1915; font-size: 9px; font-weight: 700;
    pointer-events: none;
  }
  .orb-panel {
    position: absolute; left: 6px; top: 6px; right: 78px; height: 184px;
    display: none; padding: 11px 12px; flex-direction: column; gap: 5px;
    border: 1px solid rgba(244, 239, 228, 0.18); border-radius: 14px;
    background: #1b1915; color: #f4efe4;
    box-shadow: 0 16px 42px rgba(0, 0, 0, 0.34);
  }
  body.is-orb-left .orb-ball { left: 6px; right: auto; }
  body.is-orb-left .orb-panel { left: 78px; right: 6px; }
  body.is-orb-hover .orb-panel { display: flex; }
  .orb-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; cursor: grab; }
  .orb-title { font-size: 11px; font-weight: 700; }
  .orb-live { color: #8fd3b4; font-size: 8px; white-space: nowrap; }
  .orb-clock { font-family: Georgia, "Times New Roman", serif; font-size: 23px; line-height: 1; }
  .orb-row { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: center; gap: 6px; font-size: 10px; }
  .orb-row > span { color: #a89f8f; }
  .orb-row > strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .orb-goal-track { height: 3px; overflow: hidden; background: rgba(255, 255, 255, 0.1); }
  .orb-goal-fill { display: block; width: 0; height: 100%; background: #d96a45; transition: width 180ms ease; }
  .orb-actions { display: flex; gap: 6px; margin-top: auto; }
  .orb-actions button {
    flex: 1; height: 24px; border: 1px solid rgba(244, 239, 228, 0.16); border-radius: 7px;
    background: rgba(255, 255, 255, 0.07); color: #f4efe4;
    font-size: 9px; cursor: pointer; -webkit-app-region: no-drag;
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
    font-family: "DotGothic16", "Silkscreen", "Cascadia Mono", "Consolas", "Microsoft YaHei", monospace;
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
    font-family: "Press Start 2P", "Silkscreen", "Cascadia Mono", "Consolas", monospace;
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
  html[data-ui-theme="pixel16"] .orb-ball {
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
    font-family: "Press Start 2P", "Silkscreen", "Cascadia Mono", "Consolas", monospace;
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
      <svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="2" y="2" width="3" height="3" fill="#ffe2b5"/>
        <rect x="11" y="2" width="3" height="3" fill="#ffe2b5"/>
        <rect x="3" y="3" width="1" height="1" fill="#ff947d"/>
        <rect x="12" y="3" width="1" height="1" fill="#ff947d"/>
        <rect x="2" y="4" width="12" height="9" fill="#fff7e2"/>
        <rect x="3" y="13" width="10" height="1" fill="#f3ddaa"/>
        <rect x="5" y="7" width="2" height="2" fill="#1b1c36"/>
        <rect x="9" y="7" width="2" height="2" fill="#1b1c36"/>
        <rect x="3" y="9" width="2" height="1" fill="#ff8f8f"/>
        <rect x="11" y="9" width="2" height="1" fill="#ff8f8f"/>
        <rect x="7" y="10" width="2" height="1" fill="#1b1c36"/>
      </svg>
      <span class="orb-notice" id="orbCount">0</span>
    </button>
  </div>
  <script>
    (function () {
      var currentMode = 'widget';
      var hoverTimer = null;
      var loadVersion = 0;
      var dragging = false;
      var suppressOrbClickUntil = 0;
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
      window.__applyMiniTheme = function (style) {
        document.documentElement.dataset.uiTheme = style === 'classic' ? 'classic' : 'pixel16';
        applySky();
      };
      window.__setMiniMode = function (mode, hovered, side) {
        currentMode = mode === 'orb' ? 'orb' : 'widget';
        document.body.classList.toggle('is-orb', currentMode === 'orb');
        document.body.classList.toggle('is-orb-hover', currentMode === 'orb' && hovered === true);
        document.body.classList.toggle('is-orb-left', currentMode === 'orb' && side === 'left');
        if (currentMode === 'orb') load();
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
        if (currentMode !== 'orb' || dragging) return;
        if (hoverTimer) {
          clearTimeout(hoverTimer);
          hoverTimer = null;
        }
        if (hovered) {
          window.pa.desktop.setMiniOrbHover(true);
        } else {
          hoverTimer = setTimeout(function () {
            if (!dragging) window.pa.desktop.setMiniOrbHover(false);
          }, 100);
        }
      }

      function attachDrag(el, thresholdPx) {
        if (!el) return;
        el.addEventListener('pointerdown', function (ev) {
          if (ev.button !== 0) return;
          if (ev.target && ev.target.closest && ev.target.closest('button:not(#orbBall), a, input')) return;
          var startX = ev.screenX;
          var startY = ev.screenY;
          var moved = thresholdPx === 0;
          var pointerId = ev.pointerId;
          try { el.setPointerCapture(pointerId); } catch (e) {}
          if (moved) {
            dragging = true;
            document.body.classList.add('is-dragging');
            void window.pa.desktop.miniDrag('start');
          }
          function onMove(moveEv) {
            if (!moved) {
              var dx = moveEv.screenX - startX;
              var dy = moveEv.screenY - startY;
              if (dx * dx + dy * dy < thresholdPx * thresholdPx) return;
              moved = true;
              dragging = true;
              document.body.classList.add('is-dragging');
              if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
              void window.pa.desktop.miniDrag('start');
            }
            void window.pa.desktop.miniDrag('move');
          }
          function onUp() {
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onUp);
            try { el.releasePointerCapture(pointerId); } catch (e) {}
            if (moved) {
              suppressOrbClickUntil = Date.now() + 250;
              dragging = false;
              document.body.classList.remove('is-dragging');
              void window.pa.desktop.miniDrag('end');
            }
          }
          el.addEventListener('pointermove', onMove);
          el.addEventListener('pointerup', onUp);
          el.addEventListener('pointercancel', onUp);
        });
      }

      tick();
      setInterval(tick, 30000);

      attachDrag(document.querySelector('.card'), 4);
      attachDrag(byId('orbBall'), 5);
      attachDrag(document.querySelector('.orb-head'), 4);

      byId('open').addEventListener('click', function () {
        window.pa.desktop.showMain();
      });
      byId('orbOpen').addEventListener('click', function () {
        window.pa.desktop.showMain();
      });
      byId('collapse').addEventListener('click', function () {
        window.pa.desktop.showOrb();
      });
      byId('orbBall').addEventListener('click', function () {
        if (Date.now() < suppressOrbClickUntil) return;
        window.pa.desktop.showMini();
      });
      byId('orbExpand').addEventListener('click', function () {
        window.pa.desktop.showMini();
      });
      byId('orbStage').addEventListener('mouseenter', function () { requestOrbHover(true); });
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
const dataDir = customUserData || join(projectRoot, '.app-data')
const oldData = app.getPath('userData')
mkdirSync(dataDir, { recursive: true })
if (!customUserData) {
  for (const file of ['data.json', 'ai-config.json', 'ai-diagnostics.json', 'Local State']) {
    const source = join(oldData, file)
    const target = join(dataDir, file)
    if (existsSync(source) && !existsSync(target)) copyFileSync(source, target)
  }
}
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
        theme?: unknown
      }
      currentUiStyle = normalizeUiStyle(parsed.uiStyle)
      currentTheme = parsed.theme === 'dark' ? 'dark' : 'light'
      return
    } catch {
      // 忽略损坏的偏好文件
    }
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(payload), 'utf-8')
    try {
      renameSync(tmp, filePath)
    } catch {
      copyFileSync(tmp, filePath)
    }
  } catch {
    // 写入偏好失败不影响主流程
  }
}

function persistUiPrefs(): void {
  const payload = { uiStyle: currentUiStyle, theme: currentTheme, updatedAt: Date.now() }
  writeJsonAtomic(join(dataDir, 'ui-prefs.json'), payload)
  if (!app.isPackaged) {
    writeJsonAtomic(join(projectRoot, '.launcher', 'ui-theme.json'), payload)
  }
}

function reportStartupProgress(
  percent: number,
  stage: string,
  detail: string,
  status: 'running' | 'done' = 'running'
): void {
  const payload = {
    percent,
    stage,
    detail,
    stepIndex: 3,
    status,
    mainPid: process.pid,
    updatedAt: Date.now()
  }
  if (progressFile) {
    writeJsonAtomic(progressFile, payload)
  }
  if (splashWindow && !splashWindow.isDestroyed()) {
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
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg.startsWith('--progress-file=')) {
      const target = arg.slice('--progress-file='.length).trim()
      if (target.length > 0) return target
    }
    if (arg === '--progress-file' && argv[i + 1]) {
      const target = argv[i + 1]!.trim()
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

loadInitialUiPrefs()

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes('--silent')) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        showMainWindow()
      } else if (app.isReady()) {
        mainWindow = createWindow()
      }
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
    if (!splash.isDestroyed()) splash.show()
  })
  splash.on('closed', () => {
    if (splashWindow === splash) splashWindow = null
  })
  void splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildAppSplashHtml()))
}

function revealWindow(window: BrowserWindow): void {
  reportStartupProgress(100, '启动完成', '正在进入 AI 日程助手…', 'done')
  writeWakeAck(process.argv)
  if (!app.isPackaged) {
    writeJsonAtomic(join(projectRoot, '.launcher', 'state', 'launch-state.json'), {
      schemaVersion: 1,
      state: 'running',
      pid: process.pid,
      devServerPid: 0,
      startedAt: Date.now(),
      mode: process.env.ELECTRON_RENDERER_URL ? 'dev' : 'prod',
      port: 5173,
      fallbackUsed: false,
      launcherVersion: '1.0.0'
    })
  }
  const override = Number.parseInt(process.env.PA_SPLASH_MS ?? '', 10)
  const minimum = externalSplash ? 0 : Number.isFinite(override) && override > 0 ? override : 0
  const wait = Math.max(0, minimum - (Date.now() - splashStartedAt))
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
    window.webContents.once('did-finish-load', reveal)
    setTimeout(reveal, 3_000)
  }

  window.on('focus', () => {
    window.webContents.send(IPC_CHANNELS.desktopPresence, 'foreground')
  })
  window.on('blur', () => {
    window.webContents.send(IPC_CHANNELS.desktopPresence, 'background')
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return window
}

function clampToWorkArea(
  x: number,
  y: number,
  width: number,
  height: number,
  refPoint?: { x: number; y: number }
): { x: number; y: number } {
  const area = refPoint
    ? screen.getDisplayNearestPoint(refPoint).workArea
    : screen.getDisplayMatching({ x, y, width, height }).workArea
  const maxX = Math.max(area.x, area.x + area.width - width)
  const maxY = Math.max(area.y, area.y + area.height - height)
  return {
    x: Math.max(area.x, Math.min(x, maxX)),
    y: Math.max(area.y, Math.min(y, maxY))
  }
}

function syncMiniMode(target: BrowserWindow | null = miniWindow): void {
  if (!target || target.isDestroyed()) return
  void target.webContents
    .executeJavaScript(
      `window.__setMiniMode && window.__setMiniMode(${JSON.stringify(miniMode)}, ${JSON.stringify(miniOrbHovered)}, ${JSON.stringify(miniOrbSide)})`
    )
    .catch(() => undefined)
}

function applyMiniMode(mode: MiniMode, hovered = false): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  miniMode = mode
  miniOrbHovered = mode === 'orb' && hovered
  const area = screen.getDisplayMatching(win.getBounds()).workArea

  if (mode === 'widget') {
    const width = Math.min(MINI_WIDGET_WIDTH, Math.max(240, area.width - 16))
    const height = Math.min(MINI_WIDGET_HEIGHT, Math.max(160, area.height - 16))
    const rawPos = miniWidgetPos ?? {
      x: area.x + area.width - width - 16,
      y: area.y + area.height - height - 16
    }
    const clamped = clampToWorkArea(rawPos.x, rawPos.y, width, height)
    miniWidgetPos = clamped
    win.setBounds({
      width,
      height,
      x: clamped.x,
      y: clamped.y
    })
  } else {
    if (!miniOrbBounds) {
      const preferredY = area.y + Math.round((area.height - MINI_ORB_SIZE) * 0.4)
      const maxY = area.y + area.height - MINI_ORB_HOVER_HEIGHT - 8
      miniOrbBounds = {
        width: MINI_ORB_SIZE,
        height: MINI_ORB_SIZE,
        x: area.x + area.width - MINI_ORB_SIZE - 6,
        y: Math.max(area.y + 8, Math.min(preferredY, maxY))
      }
      miniOrbSide = 'right'
    }
    if (miniOrbHovered) {
      const base = miniOrbBounds
      const baseArea = screen.getDisplayMatching(base).workArea
      const width = Math.min(MINI_ORB_HOVER_WIDTH, Math.max(240, baseArea.width - 8))
      const height = Math.min(MINI_ORB_HOVER_HEIGHT, Math.max(184, baseArea.height - 8))
      const expandX =
        miniOrbSide === 'left'
          ? Math.min(base.x, baseArea.x + baseArea.width - width - 4)
          : Math.max(baseArea.x + 4, Math.min(base.x + base.width, baseArea.x + baseArea.width - 4) - width)
      win.setBounds({
        width,
        height,
        x: Math.max(baseArea.x + 4, expandX),
        y: Math.max(baseArea.y + 4, Math.min(base.y, baseArea.y + baseArea.height - height - 4))
      })
    } else {
      win.setBounds(miniOrbBounds)
    }
  }
  syncMiniMode(win)
}

function createMiniWindow(): BrowserWindow {
  miniMode = 'widget'
  miniOrbHovered = false
  const area = screen.getPrimaryDisplay().workArea
  const initialPos = clampToWorkArea(
    miniWidgetPos?.x ?? area.x + area.width - MINI_WIDGET_WIDTH - 16,
    miniWidgetPos?.y ?? area.y + area.height - MINI_WIDGET_HEIGHT - 16,
    MINI_WIDGET_WIDTH,
    MINI_WIDGET_HEIGHT
  )
  miniWidgetPos = initialPos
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
    hasShadow: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.setPosition(initialPos.x, initialPos.y)
  win.setAlwaysOnTop(true, 'floating')
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.webContents.on('did-finish-load', () => {
    syncMiniMode(win)
    void win.webContents
      .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
      .catch(() => undefined)
  })
  win.on('blur', () => {
    if (miniWindow === win && miniMode === 'orb' && miniOrbHovered && !miniDragState) applyMiniMode('orb', false)
  })
  win.on('closed', () => {
    if (miniWindow === win) {
      miniWindow = null
      miniDragState = null
      miniOrbHovered = false
    }
  })
  const overlayStyle: 'pixel16' | 'classic' = currentUiStyle === 'pixel16' ? 'pixel16' : 'classic'
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildMiniHtml(overlayStyle)))
  return win
}

function buildTrayMenu(): Menu {
  const captureLabel =
    currentUiStyle === 'pixel16'
      ? '🛸 UFO 捕获剪贴板 (Ctrl+Shift+V / Alt+V)'
      : '✦ 素笺摘录剪贴板 (Ctrl+Shift+V / Alt+V)'
  return Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => showMainWindow() },
    { label: captureLabel, click: () => { void triggerGlobalUfoCapture() } },
    {
      label: '打开思维暗房',
      click: () => {
        showMainWindow()
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.navigatePage, 'darkroom')
        }
      }
    },
    { label: '小窗模式', click: () => showMiniWindow() },
    { label: '侧边悬浮球', click: () => showOrbWindow() },
    { type: 'separator' },
    {
      label: '立即扫描桌面',
      click: () => {
        void context?.monitor?.scanNow({ force: true })
      }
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
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.hide()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function syncMiniTheme(): void {
  if (!miniWindow || miniWindow.isDestroyed()) return
  const style: 'pixel16' | 'classic' = currentUiStyle === 'pixel16' ? 'pixel16' : 'classic'
  void miniWindow.webContents
    .executeJavaScript(`window.__applyMiniTheme && window.__applyMiniTheme(${JSON.stringify(style)})`)
    .catch(() => undefined)
}

function showMiniWindow(): void {
  createTray()
  if (!miniWindow || miniWindow.isDestroyed()) {
    miniWindow = createMiniWindow()
  } else {
    applyMiniMode('widget')
    syncMiniTheme()
    void miniWindow.webContents
      .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
      .catch(() => undefined)
    miniWindow.show()
    miniWindow.focus()
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function showOrbWindow(): void {
  createTray()
  const exists = Boolean(miniWindow && !miniWindow.isDestroyed())
  if (!exists) miniWindow = createMiniWindow()
  applyMiniMode('orb')
  syncMiniTheme()
  if (miniWindow && !miniWindow.isDestroyed()) {
    void miniWindow.webContents
      .executeJavaScript('window.__reloadMiniSchedule && window.__reloadMiniSchedule()')
      .catch(() => undefined)
    if (exists) {
      miniWindow.show()
      miniWindow.focus()
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
}

function showMainWindow(): void {
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.hide()
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.moveTop()
  mainWindow.focus()
}

const MAX_CLIPBOARD_IMAGE_BYTES = 10 * 1024 * 1024
const IMAGE_MIME_BY_EXT: Readonly<Record<string, 'image/png' | 'image/jpeg' | 'image/webp'>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

function readSystemClipboard(): ClipboardSnapshotDto {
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
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const payload = readSystemClipboard()
  const style: 'pixel16' | 'classic' = currentUiStyle === 'pixel16' ? 'pixel16' : 'classic'
  const isClassic = style === 'classic'

  if (payload.kind === 'empty') {
    showUfoCompletePopup(
      display,
      {
        title: isClassic ? '剪贴板为空' : '🛸 剪贴板为空',
        sentExcerpt: '请先在微信或任意窗口选中文字并 Ctrl+C 复制',
        replyExcerpt: isClassic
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
    showUfoCompletePopup(
      display,
      {
        title: submitResult.ok
          ? isClassic
            ? '已摘录并投递'
            : '✓ UFO 已完成投递'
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
  setHttpFetchImpl((input, init) => net.fetch(input, init as Parameters<typeof net.fetch>[1]))
  const userDataDir = app.getPath('userData')
  let vault: ICredentialVault = new PlainFileVault()
  try {
    const safeVault = new SafeStorageVault()
    if (safeVault.isUsable) vault = safeVault
  } catch {
    vault = new PlainFileVault()
  }
  const modelsDir = app.isPackaged ? join(dataDir, 'models') : join(projectRoot, 'models')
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
  const baseContext = createAppContext({
    userDataDir,
    modelsDir,
    vault,
    secretBox,
    openExternalUrl: (url) => {
      void shell.openExternal(url)
    },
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
  const syncRuntime = createSyncRuntime(baseContext, userDataDir)
  let notifier: Notifier | null = null
  const monitor = new DesktopMonitorService({
    ctx: baseContext,
    userDataDir,
    proactive: baseContext.proactive,
    onNotice: (notice) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, notice)
      }
      notifier?.presentMonitor(notice.title, notice.body, 'agent')
    }
  })
  const monitorScheduler = new MonitorScheduler(monitor)
  context = { ...baseContext, sync: syncRuntime, monitor, monitorScheduler }
  baseContext.conversation.setScreenScanner((opts) => monitor.scanNow(opts))
  const ctx = context
  notifier = new Notifier(() => mainWindow, ctx.logger, {
    isSilentBackground: () => ctx.proactive.silentBackgroundNotify(),
    clock: ctx.clock
  })

  ctx.events.on('concierge-notice', (notice: ConciergeNotice) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.monitorNotice, { kind: 'detected', at: notice.message.createdAt, ...notice })
    }
    notifier?.presentConcierge(notice.title, notice.body, notice.urgent)
  })

  ctx.events.on('connectors-changed', (view: ConnectorsView) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.connectorsChanged, view)
    }
  })

  registerIpcHandlers(ctx)
  const campusNotices = new CampusNoticeMonitor(userDataDir, (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.campusNoticeChanged, state)
    }
  }, () => mainWindow)
  ipcMain.handle(IPC_CHANNELS.campusNoticeState, () => campusNotices.state())
  ipcMain.handle(IPC_CHANNELS.campusNoticeCheck, async () => {
    await campusNotices.check()
    if (campusNotices.state().status === 'login') await campusNotices.open()
  })
  ipcMain.handle(IPC_CHANNELS.campusNoticeLogin, () => campusNotices.open())
  ipcMain.handle(IPC_CHANNELS.campusNoticeOpen, (_event, url: unknown) => {
    if (typeof url === 'string') return campusNotices.open(url)
    return undefined
  })
  campusNotices.start()
  app.once('before-quit', () => campusNotices.stop())
  void syncRuntime.init()

  ipcMain.handle(IPC_CHANNELS.desktopHideToTray, () => {
    hideToTray()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetCloseToTray, (_event, enabled: unknown) => {
    closeToTray = enabled !== false
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMini, () => {
    showMiniWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowOrb, () => {
    showOrbWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetMiniOrbHover, (_event, hovered: unknown) => {
    if (miniMode === 'orb' && !miniDragState) applyMiniMode('orb', hovered === true)
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopMiniDrag, (_event, phase: unknown) => {
    const win = miniWindow
    if (!win || win.isDestroyed()) return undefined
    if (phase === 'start') {
      if (miniMode === 'orb' && miniOrbHovered) {
        applyMiniMode('orb', false)
      }
      const cursor = screen.getCursorScreenPoint()
      const bounds = win.getBounds()
      miniDragState = {
        startCursorX: cursor.x,
        startCursorY: cursor.y,
        startX: bounds.x,
        startY: bounds.y,
        width: bounds.width,
        height: bounds.height
      }
      return undefined
    }
    if (phase === 'move') {
      if (!miniDragState) return undefined
      const cursor = screen.getCursorScreenPoint()
      const nextX = miniDragState.startX + (cursor.x - miniDragState.startCursorX)
      const nextY = miniDragState.startY + (cursor.y - miniDragState.startCursorY)
      const clamped = clampToWorkArea(nextX, nextY, miniDragState.width, miniDragState.height, cursor)
      win.setBounds({
        x: clamped.x,
        y: clamped.y,
        width: miniDragState.width,
        height: miniDragState.height
      })
      return undefined
    }
    if (phase === 'end') {
      miniDragState = null
      const bounds = win.getBounds()
      if (miniMode === 'widget') {
        miniWidgetPos = { x: bounds.x, y: bounds.y }
      } else {
        miniOrbBounds = bounds
        const area = screen.getDisplayMatching(bounds).workArea
        const centerX = bounds.x + bounds.width / 2
        miniOrbSide = centerX < area.x + area.width / 2 ? 'left' : 'right'
        syncMiniMode(win)
      }
      return undefined
    }
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopShowMain, () => {
    showMainWindow()
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopSetUiStyle, (_event, style: unknown) => {
    currentUiStyle = normalizeUiStyle(style)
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
    showMainWindow()
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.navigatePage, 'agent')
    }
    return undefined
  })

  ipcMain.handle(IPC_CHANNELS.desktopReadClipboard, () => readSystemClipboard())

  try {
    globalShortcut.register('CommandOrControl+Shift+V', () => { void triggerGlobalUfoCapture() })
  } catch {
    // ignore shortcut conflict
  }
  try {
    globalShortcut.register('Alt+V', () => { void triggerGlobalUfoCapture() })
  } catch {
    // ignore shortcut conflict
  }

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

  ctx.events.on('goal-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.goalChanged, notice)
    }
  })

  ctx.events.on('memory-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.memoryChanged, notice)
    }
  })

  ctx.events.on('care-ran', (notice: { kind: 'morning' | 'evening' | 'weekly'; message?: { content?: string } }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.careRan, notice)
    }
    if (ctx.care.settings().notify === false) return
    const firstLine = notice.message?.content?.split('\n').find((line) => line.trim().length > 0) ?? ''
    notifier?.presentCare(
      notice.kind === 'morning' ? '今日计划' : notice.kind === 'evening' ? '晚间回顾' : '每周回顾',
      firstLine
    )
  })

  ctx.events.on('goal-run-finished', (result: { goal?: { title?: string }; summary?: string }) => {
    if (!ctx.proactive.tryConsume('goal', ctx.clock())) return
    const title = result.goal?.title ?? '目标'
    const summary = result.summary ?? '我完成了一次进度跟进，打开应用查看最新记录。'
    notifier?.presentGoal(title, summary)
  })

  ctx.events.on('conversation-changed', (notice: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.conversationChanged, notice)
    }
  })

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
    const allowPopup = ctx.proactive.tryConsume(channel, ctx.clock())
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
      notifier?.presentMind(notice.title, notice.body, 'darkroom')
    }
  })

  if (!isSilentStart && !externalSplash) {
    createSplashWindow()
  }
  reportStartupProgress(externalSplash ? 92 : 58, '初始化服务', '正在加载本地数据库与调度服务…')
  mainWindow = createWindow({ silent: isSilentStart })
  // 托盘图标在首次启动时也要立刻出现，而不是等第一次「关闭到托盘」才创建。
  createTray()
  if (isSilentStart) {
    monitor.setBackground(true)
  }
  reportStartupProgress(externalSplash ? 96 : 82, '加载界面', isSilentStart ? '正在后台初始化并驻留托盘…' : '正在渲染主界面…')
  let blurBgTimer: NodeJS.Timeout | null = null
  const clearBlurBgTimer = (): void => {
    if (blurBgTimer) {
      clearTimeout(blurBgTimer)
      blurBgTimer = null
    }
  }
  mainWindow.on('closed', () => {
    clearBlurBgTimer()
    mainWindow = null
  })
  mainWindow.on('close', (event) => {
    if (isQuitting || !closeToTray) return
    event.preventDefault()
    hideToTray()
  })
  mainWindow.on('hide', () => {
    clearBlurBgTimer()
    monitor.setBackground(true)
  })
  mainWindow.on('minimize', () => {
    clearBlurBgTimer()
    monitor.setBackground(true)
  })
  mainWindow.on('blur', () => {
    clearBlurBgTimer()
    blurBgTimer = setTimeout(() => {
      blurBgTimer = null
      monitor.setBackground(true)
    }, 3 * 60_000)
  })
  mainWindow.on('show', () => {
    clearBlurBgTimer()
    monitor.setBackground(false)
  })
  mainWindow.on('focus', () => {
    clearBlurBgTimer()
    monitor.setBackground(false)
  })
  mainWindow.on('restore', () => {
    clearBlurBgTimer()
    monitor.setBackground(false)
  })

  mainWindow.webContents.on('did-finish-load', () => {
    if (isSilentStart) {
      reportStartupProgress(100, '静默启动完成', '已驻留系统托盘', 'done')
    }
    const expired = ctx.scheduler.emitExpiredSummary()
    if (expired > 0 && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.expiredSummary, { startedEventCount: expired })
    }
    ctx.scheduler.start(15_000)
    ctx.goalScheduler.start(20_000)
    ctx.careScheduler.start(30_000)
    monitorScheduler.start(30_000)
    ctx.mindScheduler.start(60_000)
    // 已连接的邮件 / 飞书消息源在界面就绪后自动续跑，不需要每次手动点连接。
    ctx.connectors.start()
  })
}

app.whenReady()
  .then(() => {
    if (!gotLock) return
    Menu.setApplicationMenu(null)
    // 固定 AppUserModelID，首次运行时任务栏/托盘图标也能稳定归属到本应用。
    app.setAppUserModelId('com.personalassistant.app')
    return bootstrapApp()
  })
  .catch(() => {
    app.quit()
  })

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createWindow()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('before-quit', () => {
  isQuitting = true
  context?.connectors.stop()
  destroyUfoOverlays()
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
  if (tray && !tray.isDestroyed()) tray.destroy()
  if (!app.isPackaged) {
    try {
      const stateFile = join(projectRoot, '.launcher', 'state', 'launch-state.json')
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
