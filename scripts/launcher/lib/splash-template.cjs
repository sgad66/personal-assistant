// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { LAUNCHER_DIR } = require('./messages.cjs')

/**
 * @typedef {'pixel16' | 'classic' | 'nebula'} SplashThemeStyle
 * @typedef {'light' | 'dark'} SplashColorTheme
 * @typedef {'day' | 'dusk' | 'night'} SplashSkyMode
 */

/**
 * @typedef {object} UiPrefs
 * @property {SplashThemeStyle} uiStyle
 * @property {SplashColorTheme} theme
 */

/**
 * @typedef {object} SplashInitialState
 * @property {SplashThemeStyle} uiStyle
 * @property {SplashColorTheme} theme
 * @property {SplashSkyMode} [skyMode]
 * @property {number} [percent]
 * @property {string} [stage]
 * @property {string} [detail]
 * @property {number} [stepIndex]
 * @property {boolean} [showSteps]
 */

/**
 * @typedef {object} ProgressPayload
 * @property {number} [percent]
 * @property {string} [stage]
 * @property {string} [detail]
 * @property {number} [stepIndex]
 * @property {'running' | 'done' | 'error'} [status]
 * @property {string} [errorCode]
 * @property {string} [errorReason]
 * @property {string} [errorSuggestion]
 * @property {string} [logFile]
 * @property {number} [launcherPid]
 * @property {number} [mainPid]
 * @property {number} [updatedAt]
 */

const STEP_LABELS = ['环境', '依赖', '构建', '启动']

/**
 * @param {string} root
 * @returns {UiPrefs}
 */
function readUiPrefs(root) {
  const candidates = [
    path.join(root, '.app-data', 'ui-prefs.json'),
    path.join(root, LAUNCHER_DIR, 'ui-theme.json')
  ]
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''))
      if (parsed && typeof parsed === 'object') {
        const uiStyle =
          parsed.uiStyle === 'nebula' ? 'nebula' : parsed.uiStyle === 'classic' ? 'classic' : 'pixel16'
        const theme = parsed.theme === 'dark' ? 'dark' : 'light'
        return { uiStyle, theme }
      }
    } catch {
      // 忽略损坏的偏好文件，继续尝试下一个来源
    }
  }
  return { uiStyle: 'pixel16', theme: 'light' }
}

/**
 * @param {SplashColorTheme} theme
 * @param {number} [hour]
 * @returns {SplashSkyMode}
 */
function resolveSkyMode(theme, hour = new Date().getHours()) {
  if (theme === 'dark') return 'night'
  if (hour >= 6 && hour < 17) return 'day'
  if (hour >= 17 && hour < 20) return 'dusk'
  return 'night'
}

/**
 * @param {SplashThemeStyle} uiStyle
 * @param {SplashColorTheme} theme
 * @param {SplashSkyMode} [skyMode]
 * @returns {string}
 */
function splashBackgroundColor(uiStyle, theme, skyMode = resolveSkyMode(theme)) {
  if (uiStyle === 'nebula') return '#060918'
  if (uiStyle === 'classic') {
    return theme === 'dark' ? '#1b1915' : '#f6f2e9'
  }
  if (skyMode === 'day') return '#223354'
  if (skyMode === 'dusk') return '#312349'
  return '#121833'
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * @param {SplashInitialState} options
 * @returns {string}
 */
function buildSplashHtml(options) {
  /** @type {SplashThemeStyle} */
  const uiStyle =
    options && options.uiStyle === 'nebula' ? 'nebula' : options && options.uiStyle === 'classic' ? 'classic' : 'pixel16'
  /** @type {SplashColorTheme} */
  const theme = options && options.theme === 'dark' ? 'dark' : 'light'
  /** @type {SplashSkyMode} */
  const skyMode = (options && options.skyMode) || resolveSkyMode(theme)
  const percent = Math.max(0, Math.min(100, Math.round((options && options.percent) ?? 8)))
  const stage = escapeHtml((options && options.stage) || '正在准备环境')
  const detail = escapeHtml((options && options.detail) || '后台检查与初始化进行中，请稍候…')
  const stepIndex = Math.max(0, Math.min(3, Math.floor((options && options.stepIndex) ?? 0)))
  const showSteps = !(options && options.showSteps === false)

  const stepItemsHtml = STEP_LABELS.map((label, index) => {
    const cls = index < stepIndex ? 'is-done' : index === stepIndex ? 'is-active' : ''
    return `<span class="step-pill ${cls}" data-step="${index}"><i></i><b>${label}</b></span>`
  }).join('')

  return `<!doctype html>
<html lang="zh-CN" data-ui-theme="${uiStyle}" data-theme="${theme}" data-sky="${skyMode}">
<head>
<meta charset="utf-8" />
<title>PA_SPLASH_LOADER</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    -webkit-user-select: none;
    user-select: none;
  }
  body {
    font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
    background: ${splashBackgroundColor(uiStyle, theme, skyMode)};
  }

  /* ==================== Classic Light & Dark ==================== */
  html[data-ui-theme="classic"] body {
    background: #f6f2e9;
    color: #1b1915;
  }
  html[data-ui-theme="classic"][data-theme="dark"] body {
    background: #1b1915;
    color: #f4efe4;
  }

  .card {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 28px 32px 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }

  html[data-ui-theme="classic"] .card {
    background: linear-gradient(155deg, #f8f5ee 0%, #f1ece0 100%);
    border: 1px solid rgba(27, 25, 21, 0.08);
  }
  html[data-ui-theme="classic"][data-theme="dark"] .card {
    background: linear-gradient(155deg, #191714 0%, #13110f 100%);
    border: 1px solid rgba(244, 239, 228, 0.11);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }

  .classic-halo {
    position: absolute;
    right: -76px;
    top: -96px;
    width: 260px;
    height: 260px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(182, 74, 42, 0.17), transparent 68%);
    pointer-events: none;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .classic-halo {
    background: radial-gradient(circle, rgba(224, 122, 77, 0.24), transparent 68%);
  }

  .nb-sky,
  .nb-badge,
  .px-sky,
  .px-scanlines,
  .px-corners,
  .px-badge,
  .px-calendar {
    display: none;
  }

  .top {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 13px;
    -webkit-app-region: drag;
  }

  .mascot-box {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: #fffaf2;
    border: 1px solid rgba(182, 74, 42, 0.18);
    box-shadow: 0 8px 20px rgba(182, 74, 42, 0.12);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    animation: floatSmooth 2.6s ease-in-out infinite;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .mascot-box {
    background: #2b2620;
    border-color: rgba(244, 239, 228, 0.14);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
  }

  .mascot-pixel { display: none; }
  .mascot-classic { display: block; width: 34px; height: 34px; }

  .brand-wrap { min-width: 0; flex: 1; }
  .brand-line { display: flex; align-items: center; gap: 8px; }
  .brand { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
  .sub {
    margin-top: 2px;
    font-size: 9px;
    letter-spacing: 0.18em;
    color: #7a7264;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .sub {
    color: #a69d8e;
  }

  .mid {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .quote {
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: #161410;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .quote {
    color: #f7f2e7;
  }

  .stage-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .stage-text {
    font-size: 12.5px;
    font-weight: 600;
    color: #8f3b21;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .stage-text {
    color: #f09b75;
  }

  .pct {
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    font-weight: 700;
    color: #6b6355;
    flex-shrink: 0;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .pct {
    color: #d8cfc0;
  }

  .bar-classic {
    position: relative;
    height: 6px;
    width: 100%;
    border-radius: 999px;
    background: rgba(27, 25, 21, 0.09);
    overflow: hidden;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .bar-classic {
    background: rgba(244, 239, 228, 0.11);
  }
  .bar-classic-fill {
    position: relative;
    height: 100%;
    width: ${percent}%;
    border-radius: 999px;
    overflow: hidden;
    background: linear-gradient(90deg, #b64a2a 0%, #dd6e45 100%);
    transition: width 240ms cubic-bezier(0.22, 0.8, 0.3, 1);
  }
  .bar-classic-fill::after {
    content: "";
    position: absolute;
    inset: 0;
    width: 45%;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.42), transparent);
    animation: barShimmer 1.8s ease-in-out infinite;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .bar-classic-fill {
    background: linear-gradient(90deg, #cf5b38 0%, #f19a6e 100%);
    box-shadow: 0 0 12px rgba(241, 154, 110, 0.35);
  }

  .bar-pixel { display: none; }

  .detail-text {
    font-size: 11px;
    color: #6b6355;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-height: 16px;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .detail-text {
    color: #b5ac9c;
  }

  .steps {
    display: ${showSteps ? 'flex' : 'none'};
    align-items: center;
    gap: 14px;
    margin-top: 2px;
  }
  .step-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    color: #8f8678;
    opacity: 0.72;
    transition: opacity 180ms ease, color 180ms ease;
  }
  .step-pill i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .step-pill b { font-weight: 500; }
  .step-pill.is-done {
    opacity: 1;
    color: #3a8b67;
  }
  .step-pill.is-active {
    opacity: 1;
    color: #b64a2a;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .step-pill.is-active {
    color: #f09b75;
  }
  .step-pill.is-active i {
    box-shadow: 0 0 0 3px rgba(182, 74, 42, 0.18);
    animation: stepPulse 1.8s ease-in-out infinite;
  }

  .foot {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10.5px;
    color: #776f61;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .foot {
    color: #9e9586;
  }

  .error-panel {
    display: none;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 10px;
    background: rgba(180, 48, 42, 0.08);
    border: 1px solid rgba(180, 48, 42, 0.28);
  }
  html[data-theme="dark"] .error-panel {
    background: rgba(235, 92, 82, 0.14);
    border-color: rgba(235, 92, 82, 0.38);
  }
  .error-title {
    font-size: 13px;
    font-weight: 700;
    color: #b4302a;
  }
  html[data-theme="dark"] .error-title {
    color: #ff9f96;
  }
  .error-msg {
    font-size: 11.5px;
    line-height: 1.45;
    opacity: 0.92;
  }
  .error-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 2px;
  }
  .err-btn {
    border: 1px solid rgba(128, 128, 128, 0.35);
    background: rgba(255, 255, 255, 0.72);
    color: #222;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    -webkit-app-region: no-drag;
  }
  html[data-theme="dark"] .err-btn {
    background: rgba(255, 255, 255, 0.12);
    color: #f4efe4;
  }
  .err-btn:hover { filter: brightness(1.06); }

  body.is-error .mid-normal { display: none; }
  body.is-error .error-panel { display: flex; }

  @keyframes floatSmooth {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @keyframes barShimmer {
    0% { transform: translateX(-120%); }
    100% { transform: translateX(260%); }
  }
  @keyframes stepPulse {
    0%, 100% { transform: scale(0.92); opacity: 0.78; }
    50% { transform: scale(1.18); opacity: 1; }
  }
  @keyframes nbSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  @keyframes nbSpinRev {
    from { transform: rotate(360deg); }
    to { transform: rotate(0deg); }
  }
  @keyframes nbStarPulse {
    0%, 100% { opacity: 0.32; transform: scale(0.84); }
    50% { opacity: 0.96; transform: scale(1.15); }
  }

  /* ==================== Nebula Cosmic Astrolabe Splash ==================== */
  html[data-ui-theme="nebula"] body {
    background: #060918;
    color: #f4f7ff;
  }
  html[data-ui-theme="nebula"] .classic-halo { display: none; }
  html[data-ui-theme="nebula"] .nb-sky {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }
  html[data-ui-theme="nebula"] .nb-glow-a,
  html[data-ui-theme="nebula"] .nb-glow-b {
    position: absolute;
    border-radius: 50%;
    pointer-events: none;
  }
  html[data-ui-theme="nebula"] .nb-glow-a {
    right: -54px;
    top: -64px;
    width: 240px;
    height: 240px;
    background: radial-gradient(circle, rgba(94, 152, 255, 0.24), transparent 68%);
  }
  html[data-ui-theme="nebula"] .nb-glow-b {
    left: -60px;
    bottom: -76px;
    width: 220px;
    height: 220px;
    background: radial-gradient(circle, rgba(164, 124, 255, 0.2), transparent 68%);
  }
  html[data-ui-theme="nebula"] .nb-orbit {
    position: absolute;
    right: -40px;
    top: -32px;
    width: 256px;
    height: 256px;
    opacity: 0.88;
  }
  html[data-ui-theme="nebula"] .nb-spin {
    transform-origin: 128px 128px;
    animation: nbSpin 12s linear infinite;
  }
  html[data-ui-theme="nebula"] .nb-spin-rev {
    transform-origin: 128px 128px;
    animation: nbSpinRev 18s linear infinite;
  }
  html[data-ui-theme="nebula"] .nb-star {
    position: absolute;
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: #eef5ff;
    box-shadow: 0 0 8px rgba(176, 214, 255, 0.85);
    animation: nbStarPulse 2.8s ease-in-out infinite;
  }
  html[data-ui-theme="nebula"] .card {
    background:
      radial-gradient(85% 75% at 78% 20%, rgba(56, 86, 196, 0.28), transparent 64%),
      radial-gradient(65% 60% at 15% 88%, rgba(120, 74, 194, 0.22), transparent 65%),
      linear-gradient(155deg, #0b1128 0%, #060918 60%, #040612 100%);
    border: 1px solid rgba(206, 222, 255, 0.16);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
  html[data-ui-theme="nebula"] .mascot-box {
    background: rgba(16, 23, 56, 0.72);
    border-color: rgba(206, 222, 255, 0.18);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 8px 24px rgba(4, 8, 28, 0.55);
  }
  html[data-ui-theme="nebula"] .mascot-classic {
    filter: drop-shadow(0 0 8px rgba(146, 184, 255, 0.55));
  }
  html[data-ui-theme="nebula"] .nb-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: #cfe2ff;
    background: rgba(110, 168, 255, 0.14);
    border: 1px solid rgba(179, 206, 255, 0.28);
  }
  html[data-ui-theme="nebula"] .brand { color: #f4f7ff; }
  html[data-ui-theme="nebula"] .sub { color: #8c9bc8; }
  html[data-ui-theme="nebula"] .quote {
    background: linear-gradient(180deg, #ffffff 0%, #dceaff 58%, #b4c8f6 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    letter-spacing: 0.01em;
  }
  html[data-ui-theme="nebula"] .stage-text { color: #b7ddff; }
  html[data-ui-theme="nebula"] .pct { color: #f5c98f; }
  html[data-ui-theme="nebula"] .bar-classic {
    height: 5px;
    background: rgba(196, 216, 255, 0.11);
  }
  html[data-ui-theme="nebula"] .bar-classic-fill {
    background: linear-gradient(90deg, #6ea8ff 0%, #b396ff 62%, #f5b971 100%);
    box-shadow: 0 0 14px rgba(126, 168, 255, 0.45);
  }
  html[data-ui-theme="nebula"] .detail-text { color: #93a1cc; }
  html[data-ui-theme="nebula"] .step-pill { color: #6c79a6; }
  html[data-ui-theme="nebula"] .step-pill.is-done { color: #5ce1b8; }
  html[data-ui-theme="nebula"] .step-pill.is-active { color: #8dc4ff; }
  html[data-ui-theme="nebula"] .step-pill.is-active i {
    box-shadow: 0 0 0 3px rgba(141, 196, 255, 0.22);
  }
  html[data-ui-theme="nebula"] .foot { color: #7b89b8; }
  html[data-ui-theme="nebula"] #footRight { color: #8dc4ff; }
  html[data-ui-theme="nebula"] .error-panel {
    background: rgba(255, 123, 156, 0.12);
    border-color: rgba(255, 123, 156, 0.34);
  }
  html[data-ui-theme="nebula"] .error-title { color: #ff9fb8; }
  html[data-ui-theme="nebula"] .err-btn {
    background: rgba(206, 222, 255, 0.12);
    color: #f4f7ff;
    border-color: rgba(206, 222, 255, 0.24);
  }

  /* ==================== 16-Bit Pixel RPG Splash ==================== */
  html[data-ui-theme="pixel16"] {
    --px-sky-top: #0d1229;
    --px-sky-bot: #171e3c;
    --px-card-bg: #141a33;
    --px-border: #65769e;
    --px-border-hi: #91a0bd;
    --px-shadow: #070b18;
    --px-accent: #f4c65c;
    --px-bar-a: #24d7cf;
    --px-bar-b: #3795ed;
    --px-text: #f5f2e5;
    --px-muted: #a9b7d2;
    --px-panel: #10162c;
  }
  html[data-ui-theme="pixel16"][data-sky="day"] {
    --px-sky-top: #111a35;
    --px-sky-bot: #1c2b4d;
    --px-card-bg: #18213d;
    --px-border: #7794b6;
    --px-border-hi: #a4bad2;
    --px-shadow: #080e20;
    --px-accent: #f6ca62;
    --px-bar-a: #32dacb;
    --px-bar-b: #45a2ed;
    --px-text: #fffbea;
    --px-muted: #b5c9df;
    --px-panel: #111a31;
  }
  html[data-ui-theme="pixel16"][data-sky="dusk"] {
    --px-sky-top: #18152f;
    --px-sky-bot: #282040;
    --px-card-bg: #1d1936;
    --px-border: #8a739d;
    --px-border-hi: #b29abd;
    --px-shadow: #0c0919;
    --px-accent: #ffd063;
    --px-bar-a: #36d7c6;
    --px-bar-b: #5798e8;
    --px-text: #fff4e4;
    --px-muted: #c6b5d1;
    --px-panel: #141229;
  }

  html[data-ui-theme="pixel16"] body {
    background: var(--px-sky-top);
    color: var(--px-text);
    font-family: "Consolas", "Microsoft YaHei UI", "Microsoft YaHei", monospace;
    image-rendering: pixelated;
  }
  html[data-ui-theme="pixel16"] .classic-halo { display: none; }
  html[data-ui-theme="pixel16"] .card {
    background: linear-gradient(180deg, var(--px-sky-top) 0%, var(--px-card-bg) 54%, var(--px-sky-bot) 100%);
    border: 3px solid var(--px-border);
    box-shadow:
      inset 0 0 0 2px var(--px-shadow),
      inset 0 0 0 4px #303d60,
      inset 0 -5px 0 0 rgba(0, 0, 0, 0.22);
    padding: 20px 22px 15px;
  }
  html[data-ui-theme="pixel16"] .card::before {
    content: "";
    position: absolute;
    inset: 7px;
    border: 1px solid rgba(145, 160, 189, 0.2);
    pointer-events: none;
  }
  html[data-ui-theme="pixel16"] .px-sky {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }
  html[data-ui-theme="pixel16"] .px-star {
    position: absolute;
    width: 2px;
    height: 2px;
    background: #fff4bd;
    box-shadow: 0 0 5px rgba(255, 228, 131, 0.55);
    animation: twinkle 1.6s steps(2) infinite;
  }
  html[data-ui-theme="pixel16"] .px-scanlines {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.32;
    background: repeating-linear-gradient(
      to bottom,
      rgba(0, 0, 0, 0) 0px,
      rgba(0, 0, 0, 0) 2px,
      rgba(0, 0, 0, 0.12) 3px
    );
  }
  html[data-ui-theme="pixel16"] .px-corners {
    display: block;
    position: absolute;
    inset: 4px;
    z-index: 3;
    pointer-events: none;
  }
  html[data-ui-theme="pixel16"] .px-corner {
    position: absolute;
    width: 14px;
    height: 14px;
    border: 0 solid var(--px-border-hi);
    opacity: 0.88;
  }
  html[data-ui-theme="pixel16"] .px-corner.tl { left: 0; top: 0; border-left-width: 2px; border-top-width: 2px; }
  html[data-ui-theme="pixel16"] .px-corner.tr { right: 0; top: 0; border-right-width: 2px; border-top-width: 2px; }
  html[data-ui-theme="pixel16"] .px-corner.bl { left: 0; bottom: 0; border-left-width: 2px; border-bottom-width: 2px; }
  html[data-ui-theme="pixel16"] .px-corner.br { right: 0; bottom: 0; border-right-width: 2px; border-bottom-width: 2px; }
  html[data-ui-theme="pixel16"] .mascot-classic { display: none; }
  html[data-ui-theme="pixel16"] .mascot-pixel { display: block; width: 34px; height: 34px; }
  html[data-ui-theme="pixel16"] .mascot-box {
    width: 48px;
    height: 48px;
    border-radius: 0;
    background: #151c37;
    border: 2px solid #43587d;
    box-shadow: inset 0 0 0 2px #0b1024, 3px 3px 0 var(--px-shadow);
    animation: floatPixel 1.2s steps(2) infinite;
  }
  html[data-ui-theme="pixel16"] .px-calendar {
    display: block;
    width: 38px;
    height: 38px;
    margin-left: auto;
    filter: drop-shadow(2px 2px 0 var(--px-shadow));
  }
  html[data-ui-theme="pixel16"] .px-badge {
    display: inline-block;
    padding: 2px 6px;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    background: var(--px-accent);
    color: #211a12;
    border: 1px solid #a97c2e;
    box-shadow: inset 0 0 0 1px #5d421d, 2px 2px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .brand {
    font-size: 16px;
    letter-spacing: 0.04em;
    text-shadow: 2px 2px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .sub {
    color: var(--px-muted);
    letter-spacing: 0.14em;
  }
  html[data-ui-theme="pixel16"] .mid-normal {
    padding: 11px 13px;
    gap: 8px;
    background: rgba(9, 13, 29, 0.66);
    border: 2px solid #3f4f77;
    box-shadow: inset 0 0 0 2px #0a0f22, 3px 3px 0 rgba(4, 7, 16, 0.72);
  }
  html[data-ui-theme="pixel16"] .quote {
    color: var(--px-text);
    font-size: 15px;
    letter-spacing: 0.03em;
    text-shadow: 2px 2px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .stage-text {
    color: var(--px-accent);
    font-size: 12px;
  }
  html[data-ui-theme="pixel16"] .pct {
    color: var(--px-accent);
    font-family: "Consolas", monospace;
    font-size: 12.5px;
    text-shadow: 1px 1px 0 #5a3b18;
  }
  html[data-ui-theme="pixel16"] .bar-classic { display: none; }
  html[data-ui-theme="pixel16"] .bar-pixel {
    display: block;
    position: relative;
    height: 10px;
    padding: 0;
    overflow: hidden;
    background: #080d20;
    border: 2px solid #4b5f89;
    box-shadow: 2px 2px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .px-fill {
    height: 100%;
    width: ${percent}%;
    background: linear-gradient(90deg, var(--px-bar-a) 0%, var(--px-bar-b) 100%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.48);
    transition: width 220ms steps(5, end);
  }
  html[data-ui-theme="pixel16"] .detail-text {
    color: var(--px-muted);
    font-size: 11px;
  }
  html[data-ui-theme="pixel16"] .steps { gap: 14px; }
  html[data-ui-theme="pixel16"] .step-pill {
    color: var(--px-muted);
    opacity: 0.65;
  }
  html[data-ui-theme="pixel16"] .step-pill i {
    border-radius: 0;
    width: 7px;
    height: 7px;
    border: 1px solid currentColor;
    background: transparent;
  }
  html[data-ui-theme="pixel16"] .step-pill.is-done {
    color: #62e6b0;
    opacity: 1;
  }
  html[data-ui-theme="pixel16"] .step-pill.is-done i { background: currentColor; }
  html[data-ui-theme="pixel16"] .step-pill.is-active {
    color: var(--px-accent);
    opacity: 1;
  }
  html[data-ui-theme="pixel16"] .step-pill.is-active i {
    background: currentColor;
    box-shadow: 2px 2px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .foot {
    color: var(--px-muted);
    font-size: 10.5px;
  }
  html[data-ui-theme="pixel16"] #footRight { color: #62e6b0; }
  html[data-ui-theme="pixel16"] .error-panel {
    border-radius: 0;
    background: rgba(120, 22, 34, 0.55);
    border: 2px solid #ff7b89;
    box-shadow: 3px 3px 0 var(--px-shadow);
  }
  html[data-ui-theme="pixel16"] .error-title { color: #ffd0d5; }
  html[data-ui-theme="pixel16"] .error-msg { color: #fff4f5; }
  html[data-ui-theme="pixel16"] .err-btn {
    border-radius: 0;
    background: var(--px-accent);
    color: #15120c;
    border: 2px solid #fff6d6;
    box-shadow: 2px 2px 0 var(--px-shadow);
  }

  @keyframes floatPixel {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-2px); }
  }
  @keyframes twinkle {
    0%, 100% { opacity: 0.95; }
    50% { opacity: 0.3; }
  }
</style>
</head>
<body>
  <div class="card">
    <div class="nb-sky" aria-hidden="true">
      <div class="nb-glow-a"></div>
      <div class="nb-glow-b"></div>
      <svg class="nb-orbit" viewBox="0 0 256 256" fill="none">
        <circle cx="128" cy="128" r="102" stroke="rgba(164, 198, 255, 0.14)" stroke-width="0.9"/>
        <circle cx="128" cy="128" r="88" stroke="rgba(141, 215, 234, 0.2)" stroke-width="0.9" stroke-dasharray="2 6"/>
        <circle cx="128" cy="128" r="66" stroke="rgba(196, 218, 255, 0.14)" stroke-width="0.8"/>
        <g class="nb-spin">
          <circle cx="128" cy="26" r="6.5" fill="rgba(110, 168, 255, 0.24)"/>
          <circle cx="128" cy="26" r="3.4" fill="#dceaff"/>
          <circle cx="128" cy="26" r="1.4" fill="#ffffff"/>
        </g>
        <g class="nb-spin-rev">
          <polygon points="216,123 220,128 216,133 212,128" fill="#5ce1b8"/>
        </g>
      </svg>
      <span class="nb-star" style="left:16%;top:22%;animation-delay:0s"></span>
      <span class="nb-star" style="left:44%;top:12%;animation-delay:.7s"></span>
      <span class="nb-star" style="left:62%;top:28%;animation-delay:1.3s"></span>
      <span class="nb-star" style="left:28%;top:76%;animation-delay:.4s"></span>
      <span class="nb-star" style="left:82%;top:64%;animation-delay:1.8s"></span>
    </div>
    <div class="classic-halo"></div>
    <div class="px-sky">
      <span class="px-star" style="left:14%;top:18%;animation-delay:0s"></span>
      <span class="px-star" style="left:36%;top:11%;animation-delay:.5s"></span>
      <span class="px-star" style="left:64%;top:15%;animation-delay:.9s"></span>
      <span class="px-star" style="left:82%;top:26%;animation-delay:.3s"></span>
      <span class="px-star" style="left:90%;top:12%;animation-delay:1.1s"></span>
    </div>
    <div class="px-corners" aria-hidden="true">
      <i class="px-corner tl"></i><i class="px-corner tr"></i>
      <i class="px-corner bl"></i><i class="px-corner br"></i>
    </div>
    <div class="px-scanlines"></div>

    <div class="top">
      <div class="mascot-box">
        <svg class="mascot-classic" viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <circle cx="11" cy="10.5" r="4.2" fill="#f2d6c4" stroke="#b64a2a" stroke-width="1.5"/>
          <circle cx="25" cy="10.5" r="4.2" fill="#f2d6c4" stroke="#b64a2a" stroke-width="1.5"/>
          <rect x="6.5" y="10.5" width="23" height="19" rx="9.5" fill="#fffaf3" stroke="#b64a2a" stroke-width="1.6"/>
          <circle cx="13.5" cy="19" r="1.7" fill="#2c241e"/>
          <circle cx="22.5" cy="19" r="1.7" fill="#2c241e"/>
          <ellipse cx="10.5" cy="22" rx="2.1" ry="1.1" fill="#f29a85" opacity="0.75"/>
          <ellipse cx="25.5" cy="22" rx="2.1" ry="1.1" fill="#f29a85" opacity="0.75"/>
          <path d="M15.8 22.3 Q18 24.4 20.2 22.3" stroke="#2c241e" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <svg class="mascot-pixel" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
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
      </div>
      <div class="brand-wrap">
        <div class="brand-line">
          <div class="brand">AI 日程助手</div>
          <span class="px-badge">16-BIT</span>
          <span class="nb-badge">NEBULA</span>
        </div>
        <div class="sub">PERSONAL ASSISTANT</div>
      </div>
      <svg class="px-calendar" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="4" y="5" width="18" height="18" fill="#080d20"/>
        <rect x="3" y="3" width="18" height="18" fill="#dbe7ed"/>
        <rect x="3" y="3" width="18" height="5" fill="#df5b6b"/>
        <rect x="6" y="1" width="2" height="5" fill="#a8bad3"/>
        <rect x="16" y="1" width="2" height="5" fill="#a8bad3"/>
        <rect x="5" y="10" width="4" height="3" fill="#789aba"/>
        <rect x="10" y="10" width="4" height="3" fill="#789aba"/>
        <rect x="15" y="10" width="4" height="3" fill="#df5b6b"/>
        <rect x="5" y="14" width="4" height="3" fill="#789aba"/>
        <rect x="10" y="14" width="4" height="3" fill="#789aba"/>
        <rect x="15" y="14" width="4" height="3" fill="#789aba"/>
        <rect x="18" y="18" width="3" height="3" fill="#9fb2c9"/>
      </svg>
    </div>

    <div class="mid mid-normal">
      <div class="quote">${uiStyle === 'pixel16' ? '冒险者日历准备中…' : uiStyle === 'nebula' ? '星轨正在校准，把今天交给此刻。' : '把要记住的事，交给今天。'}</div>
      <div class="stage-row">
        <span class="stage-text" id="stageText">${stage}</span>
        <span class="pct" id="pctText">${percent}%</span>
      </div>
      <div class="bar-classic" aria-hidden="true">
        <div class="bar-classic-fill" id="classicFill"></div>
      </div>
      <div class="bar-pixel" id="pixelBar" role="progressbar" aria-label="启动进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
        <div class="px-fill" id="pixelFill"></div>
      </div>
      <div class="detail-text" id="detailText">${detail}</div>
      <div class="steps" id="stepsBar">${stepItemsHtml}</div>
    </div>

    <div class="mid error-panel" id="errorPanel">
      <div class="error-title" id="errorTitle">启动遇到问题</div>
      <div class="error-msg" id="errorMsg"></div>
      <div class="error-actions">
        <button type="button" class="err-btn" id="openLogBtn">查看日志</button>
        <button type="button" class="err-btn" id="closeBtn">关闭</button>
      </div>
    </div>

    <div class="foot">
      <span id="footLeft">本机存储 · 智能跟进</span>
      <span id="footRight">${uiStyle === 'pixel16' ? '[ LOADING... ]' : uiStyle === 'nebula' ? '星轨同步中' : '正在启动'}</span>
    </div>
  </div>

  <script>
    (function () {
      var lastLogFile = '';
      var stageEl = document.getElementById('stageText');
      var pctEl = document.getElementById('pctText');
      var detailEl = document.getElementById('detailText');
      var classicFillEl = document.getElementById('classicFill');
      var pixelFillEl = document.getElementById('pixelFill');
      var pixelBarEl = document.getElementById('pixelBar');
      var stepPills = document.querySelectorAll('#stepsBar .step-pill');
      var footRightEl = document.getElementById('footRight');
      var errTitleEl = document.getElementById('errorTitle');
      var errMsgEl = document.getElementById('errorMsg');
      var openLogBtn = document.getElementById('openLogBtn');
      var closeBtn = document.getElementById('closeBtn');

      function applyProgress(payload) {
        if (!payload || typeof payload !== 'object') return;
        if (payload.status === 'error') {
          document.body.classList.add('is-error');
          if (payload.logFile) lastLogFile = String(payload.logFile);
          if (errTitleEl) {
            errTitleEl.textContent = payload.errorCode
              ? '启动遇到问题（' + payload.errorCode + '）'
              : '启动遇到问题';
          }
          if (errMsgEl) {
            var parts = [];
            if (payload.errorReason) parts.push(payload.errorReason);
            if (payload.errorSuggestion) parts.push('建议：' + payload.errorSuggestion);
            errMsgEl.textContent = parts.join(' · ') || '请查看启动日志了解详细信息。';
          }
          if (openLogBtn) openLogBtn.style.display = lastLogFile ? '' : 'none';
          if (footRightEl) footRightEl.textContent = '已中断';
          return;
        }

        document.body.classList.remove('is-error');
        if (typeof payload.percent === 'number') {
          var pct = Math.max(0, Math.min(100, Math.round(payload.percent)));
          if (pctEl) pctEl.textContent = pct + '%';
          if (classicFillEl) classicFillEl.style.width = pct + '%';
          if (pixelFillEl) pixelFillEl.style.width = pct + '%';
          if (pixelBarEl) pixelBarEl.setAttribute('aria-valuenow', String(pct));
        }
        if (typeof payload.stage === 'string' && payload.stage && stageEl) {
          stageEl.textContent = payload.stage;
        }
        if (typeof payload.detail === 'string' && detailEl) {
          detailEl.textContent = payload.detail;
        }
        if (typeof payload.stepIndex === 'number') {
          var activeIdx = Math.max(0, Math.min(stepPills.length - 1, Math.floor(payload.stepIndex)));
          for (var j = 0; j < stepPills.length; j++) {
            stepPills[j].classList.remove('is-done', 'is-active');
            if (j < activeIdx || (payload.status === 'done' && j <= activeIdx)) {
              stepPills[j].classList.add('is-done');
            } else if (j === activeIdx) {
              stepPills[j].classList.add('is-active');
            }
          }
        }
        if (payload.status === 'done' && footRightEl) {
          var themeName = document.documentElement.dataset.uiTheme;
          footRightEl.textContent = themeName === 'pixel16' ? '[ 就绪 ]' : themeName === 'nebula' ? '星轨就绪' : '就绪';
        }
      }

      if (openLogBtn) {
        openLogBtn.addEventListener('click', function () {
          if (window.paSplash && typeof window.paSplash.openLog === 'function') {
            window.paSplash.openLog(lastLogFile);
          }
        });
      }
      if (closeBtn) {
        closeBtn.addEventListener('click', function () {
          if (window.paSplash && typeof window.paSplash.close === 'function') {
            window.paSplash.close();
          } else {
            window.close();
          }
        });
      }

      window.__setSplashProgress = applyProgress;
    })();
  </script>
</body>
</html>`
}

/**
 * @param {string} filePath
 * @returns {ProgressPayload | null}
 */
function readProgressFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

/**
 * @param {string} filePath
 * @param {ProgressPayload} payload
 * @returns {boolean}
 */
function writeProgressAtomic(filePath, payload) {
  if (!filePath) return false
  const dir = path.dirname(filePath)
  const tmp = `${filePath}.${process.pid}.tmp`
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify({ ...payload, updatedAt: Date.now() }), 'utf-8')
    try {
      fs.renameSync(tmp, filePath)
    } catch {
      fs.copyFileSync(tmp, filePath)
      try {
        fs.unlinkSync(tmp)
      } catch {
        // 清理临时文件失败不影响进度读取
      }
    }
    return true
  } catch {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    } catch {
      // 忽略清理失败
    }
    return false
  }
}

module.exports = {
  readUiPrefs,
  resolveSkyMode,
  splashBackgroundColor,
  buildSplashHtml,
  readProgressFile,
  writeProgressAtomic
}
