export type SplashThemeStyle = 'pixel16' | 'classic' | 'nebula'
export type SplashColorTheme = 'light' | 'dark'
export type SplashSkyMode = 'day' | 'dusk' | 'night'

export interface SplashInitialState {
  readonly uiStyle: SplashThemeStyle
  readonly theme: SplashColorTheme
  readonly skyMode?: SplashSkyMode
  readonly percent?: number
  readonly stage?: string
  readonly detail?: string
  readonly stepIndex?: number
  readonly showSteps?: boolean
}

export interface SplashProgressPayload {
  readonly percent?: number
  readonly stage?: string
  readonly detail?: string
  readonly stepIndex?: number
  readonly status?: 'running' | 'done' | 'error'
  readonly errorCode?: string
  readonly errorReason?: string
  readonly errorSuggestion?: string
  readonly logFile?: string
}

export function resolveSplashSkyMode(theme: SplashColorTheme, hour = new Date().getHours()): SplashSkyMode {
  if (theme === 'dark') return 'night'
  if (hour >= 6 && hour < 17) return 'day'
  if (hour >= 17 && hour < 20) return 'dusk'
  return 'night'
}

export function splashBackgroundColor(
  uiStyle: SplashThemeStyle,
  theme: SplashColorTheme,
  skyMode: SplashSkyMode = resolveSplashSkyMode(theme)
): string {
  if (uiStyle === 'nebula') return '#070d18'
  if (uiStyle === 'classic') {
    return theme === 'dark' ? '#1b1915' : '#f6f2e9'
  }
  if (skyMode === 'day') return '#223354'
  if (skyMode === 'dusk') return '#312349'
  return '#121833'
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const STEP_LABELS = ['环境', '依赖', '构建', '启动'] as const

export function buildSplashHtml(options: SplashInitialState): string {
  const uiStyle: SplashThemeStyle =
    options.uiStyle === 'classic' ? 'classic' : options.uiStyle === 'nebula' ? 'nebula' : 'pixel16'
  const theme: SplashColorTheme = options.theme === 'dark' ? 'dark' : 'light'
  const skyMode: SplashSkyMode = options.skyMode ?? resolveSplashSkyMode(theme)
  const percent = Math.max(0, Math.min(100, Math.round(options.percent ?? 8)))
  const stage = escapeHtml(options.stage || '正在准备环境')
  const detail = escapeHtml(options.detail || '后台检查与初始化进行中，请稍候…')
  const stepIndex = Math.max(0, Math.min(3, Math.floor(options.stepIndex ?? 0)))
  const showSteps = options.showSteps !== false

  const stepItemsHtml = STEP_LABELS.map((label, index) => {
    const cls = index < stepIndex ? 'is-done' : index === stepIndex ? 'is-active' : ''
    return `<span class="step-pill ${cls}" data-step="${index}"><i></i><b>${label}</b></span>`
  }).join('')

  if (uiStyle === 'nebula') {
    return buildNebulaSplashHtml(percent, stage, detail, stepItemsHtml, showSteps)
  }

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
    background: linear-gradient(155deg, #211e19 0%, #171511 100%);
    border: 1px solid rgba(244, 239, 228, 0.12);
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
    height: 7px;
    width: 100%;
    border-radius: 999px;
    background: rgba(27, 25, 21, 0.09);
    overflow: hidden;
  }
  html[data-ui-theme="classic"][data-theme="dark"] .bar-classic {
    background: rgba(244, 239, 228, 0.11);
  }
  .bar-classic-fill {
    height: 100%;
    width: 0%;
    border-radius: 999px;
    background: linear-gradient(90deg, #b64a2a 0%, #dd6e45 100%);
    transition: width 240ms cubic-bezier(0.22, 0.8, 0.3, 1);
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
    width: 0%;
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
      <div class="quote">${uiStyle === 'pixel16' ? '冒险者日历准备中…' : '把要记住的事，交给今天。'}</div>
      <div class="stage-row">
        <span class="stage-text" id="stageText">${stage}</span>
        <span class="pct" id="pctText">0%</span>
      </div>
      <div class="bar-classic" aria-hidden="true">
        <div class="bar-classic-fill" id="classicFill"></div>
      </div>
      <div class="bar-pixel" id="pixelBar" role="progressbar" aria-label="启动进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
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
      <span id="footRight">${uiStyle === 'pixel16' ? '[ LOADING... ]' : '正在启动'}</span>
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
      var pctBarEl = pixelBarEl;
      var shownPct = 0;
      var targetPct = 0;
      var tweenRaf = 0;
      var pctFills = [classicFillEl, pixelFillEl].filter(Boolean);
      for (var f = 0; f < pctFills.length; f++) pctFills[f].style.transition = 'none';
      function paintPct(value) {
        var rounded = Math.round(value);
        if (pctEl) pctEl.textContent = rounded + '%';
        for (var k = 0; k < pctFills.length; k++) pctFills[k].style.width = value + '%';
        if (pctBarEl) {
          pctBarEl.style.setProperty('--pct', value + '%');
          pctBarEl.setAttribute('aria-valuenow', String(rounded));
        }
      }
      // Keep the first visible frame at zero even when startup is nearly done.
      var fromPct = 0;
      var startedAt = null;
      var firstFrame = true;
      function stepPct(now) {
        if (startedAt === null) startedAt = now + (firstFrame ? 80 : 0);
        var elapsed = Math.max(0, now - startedAt);
        var duration = Math.min(280, 90 + (targetPct - fromPct) * 2);
        var t = Math.min(1, elapsed / duration);
        shownPct = fromPct + (targetPct - fromPct) * t * (2 - t);
        paintPct(shownPct);
        if (t > 0) firstFrame = false;
        tweenRaf = t < 1 ? requestAnimationFrame(stepPct) : 0;
      }
      function setTargetPct(pct) {
        if (pct <= targetPct) return;
        fromPct = shownPct;
        targetPct = pct;
        if (!firstFrame) startedAt = null;
        if (!tweenRaf) tweenRaf = requestAnimationFrame(stepPct);
      }
      paintPct(0);
      setTargetPct(${percent});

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
        if (payload.status === 'done') {
          setTargetPct(100);
        } else if (typeof payload.percent === 'number') {
          setTargetPct(Math.max(0, Math.min(100, Math.round(payload.percent))));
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
          footRightEl.textContent = document.documentElement.dataset.uiTheme === 'pixel16' ? '[ 就绪 ]' : '就绪';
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
function buildNebulaSplashHtml(
  percent: number,
  stage: string,
  detail: string,
  stepItemsHtml: string,
  showSteps: boolean
): string {
  return `<!doctype html>
<html lang="zh-CN" data-ui-theme="nebula" data-theme="dark">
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
    background: #070d18;
    -webkit-user-select: none;
    user-select: none;
  }
  body {
    font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
    color: #eef5ff;
  }

  .nb-card {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 20px 24px 14px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    -webkit-app-region: drag;
    background:
      radial-gradient(1100px 620px at 78% 16%, rgba(45, 76, 122, 0.34), transparent 62%),
      radial-gradient(780px 520px at 6% 92%, rgba(20, 45, 84, 0.35), transparent 66%),
      linear-gradient(145deg, #0a1324 0%, #070d18 56%, #050912 100%);
  }

  .nb-stars {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.85;
    background-image:
      radial-gradient(1.4px 1.4px at 11% 18%, rgba(255, 255, 255, 0.9), transparent 62%),
      radial-gradient(1px 1px at 18% 34%, rgba(196, 220, 255, 0.75), transparent 62%),
      radial-gradient(1.3px 1.3px at 27% 12%, rgba(255, 240, 205, 0.8), transparent 62%),
      radial-gradient(1px 1px at 38% 28%, rgba(255, 255, 255, 0.6), transparent 62%),
      radial-gradient(1.6px 1.6px at 46% 8%, rgba(255, 255, 255, 0.85), transparent 62%),
      radial-gradient(1px 1px at 52% 38%, rgba(180, 210, 255, 0.7), transparent 62%),
      radial-gradient(1.2px 1.2px at 61% 24%, rgba(255, 236, 190, 0.75), transparent 62%),
      radial-gradient(1px 1px at 68% 10%, rgba(255, 255, 255, 0.6), transparent 62%),
      radial-gradient(1.4px 1.4px at 74% 44%, rgba(255, 255, 255, 0.7), transparent 62%),
      radial-gradient(1px 1px at 86% 30%, rgba(255, 244, 214, 0.8), transparent 62%),
      radial-gradient(1.2px 1.2px at 92% 60%, rgba(210, 230, 255, 0.7), transparent 62%),
      radial-gradient(1px 1px at 8% 62%, rgba(255, 255, 255, 0.55), transparent 62%),
      radial-gradient(1.3px 1.3px at 22% 74%, rgba(205, 228, 255, 0.65), transparent 62%),
      radial-gradient(1px 1px at 58% 70%, rgba(255, 255, 255, 0.45), transparent 62%),
      radial-gradient(1.2px 1.2px at 34% 52%, rgba(255, 231, 185, 0.55), transparent 62%);
  }

  .nb-orbit {
    position: absolute;
    border: 1px solid rgba(126, 162, 214, 0.12);
    border-radius: 50%;
    pointer-events: none;
  }
  .nb-orbit.o1 { width: 560px; height: 560px; right: -250px; top: -270px; transform: rotate(-16deg); }
  .nb-orbit.o2 { width: 440px; height: 440px; right: -180px; top: -200px; transform: rotate(-16deg); border-color: rgba(126, 162, 214, 0.17); }
  .nb-orbit.o3 { width: 340px; height: 340px; right: -120px; top: -130px; transform: rotate(-16deg); border-color: rgba(126, 162, 214, 0.1); }

  .nb-planet {
    position: absolute;
    width: 300px;
    height: 300px;
    right: -82px;
    top: -105px;
    border-radius: 50%;
    pointer-events: none;
    background:
      radial-gradient(circle at 24% 82%, rgba(255, 196, 126, 0.24) 0%, rgba(255, 172, 96, 0.08) 14%, transparent 28%),
      radial-gradient(circle at 64% 36%, #33465d 0%, #203044 48%, #0b1523 76%, #060b14 100%);
    box-shadow:
      inset -16px -20px 44px rgba(255, 178, 98, 0.2),
      inset 13px 16px 42px rgba(0, 0, 0, 0.62),
      0 0 44px rgba(42, 78, 124, 0.12);
  }
  .nb-planet::before {
    content: "";
    position: absolute;
    inset: -2px;
    border-radius: 50%;
    box-shadow: inset -18px -24px 48px rgba(255, 196, 132, 0.14);
  }
  .nb-planet::after {
    content: "";
    position: absolute;
    left: 8%;
    bottom: 7%;
    width: 66%;
    height: 14%;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(255, 188, 116, 0.22), transparent 72%);
    filter: blur(12px);
    transform: rotate(-18deg);
  }

  .nb-top {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .nb-logo {
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border-radius: 11px;
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, rgba(58, 86, 126, 0.72), rgba(16, 27, 48, 0.9));
    border: 1px solid rgba(150, 184, 228, 0.34);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.18),
      0 8px 22px rgba(0, 0, 0, 0.34);
  }
  .nb-logo svg { width: 28px; height: 28px; display: block; }
  .nb-brand-name {
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.15;
    text-shadow: 0 2px 18px rgba(120, 175, 255, 0.18);
  }
  .nb-brand-en {
    margin-top: 2px;
    font-size: 8px;
    letter-spacing: 0.24em;
    color: #9db1cc;
  }

  .nb-mid {
    position: relative;
    z-index: 3;
    margin-top: auto;
    margin-bottom: auto;
    padding: 12px 0 8px;
    max-width: 100%;
    display: flex;
    flex-direction: column;
  }
  .nb-quote {
    margin: 0 0 14px;
    font-size: 21px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.22;
    color: #f4f8ff;
    text-shadow: 0 3px 26px rgba(120, 170, 240, 0.16);
  }
  .nb-stage-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 6px;
  }
  .nb-stage-text {
    font-size: 14px;
    font-weight: 600;
    color: #ffd27a;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 0 18px rgba(255, 196, 92, 0.16);
  }
  .nb-pct {
    flex-shrink: 0;
    font-size: 14px;
    font-weight: 600;
    color: #f4f8ff;
    font-variant-numeric: tabular-nums;
  }

  .nb-bar {
    position: relative;
    width: 100%;
    height: 9px;
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(19, 38, 66, 0.9), rgba(10, 21, 38, 0.92));
    border: 1px solid rgba(156, 196, 244, 0.4);
    box-shadow:
      inset 0 2px 7px rgba(0, 0, 0, 0.48),
      0 0 26px rgba(72, 134, 210, 0.12);
  }
  .nb-bar-fill {
    position: absolute;
    left: 1px;
    top: 1px;
    bottom: 1px;
    width: 0%;
    max-width: calc(100% - 2px);
    border-radius: 999px;
    overflow: hidden;
    background: linear-gradient(90deg, #1f4a75 0%, #5585ae 46%, #c6ae7d 82%, #ffd27a 100%);
    box-shadow:
      0 0 16px rgba(255, 198, 102, 0.28),
      inset 0 1px 0 rgba(255, 255, 255, 0.28);
    transition: width 420ms cubic-bezier(0.22, 0.8, 0.3, 1);
    animation: nbGlow 2.8s ease-in-out infinite;
  }
  .nb-bar-fill::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 12%, rgba(255, 255, 255, 0.42) 46%, transparent 74%);
    background-size: 220% 100%;
    animation: nbFlow 2.1s linear infinite;
  }
  .nb-spark {
    position: absolute;
    top: 50%;
    left: var(--pct, 0%);
    width: 13px;
    height: 13px;
    transform: translate(-50%, -50%);
    pointer-events: none;
    filter: drop-shadow(0 0 8px rgba(255, 206, 120, 0.9));
    transition: left 420ms cubic-bezier(0.22, 0.8, 0.3, 1);
    animation: nbSpark 1.9s ease-in-out infinite;
  }
  .nb-spark::before {
    content: "";
    position: absolute;
    inset: 2px;
    background: #ffe8ae;
    clip-path: polygon(50% 0%, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0% 50%, 39% 39%);
  }

  .nb-detail {
    margin-top: 8px;
    font-size: 11px;
    color: #a9bdd6;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-height: 14px;
  }

  .nb-steps {
    display: ${showSteps ? 'flex' : 'none'};
    align-items: center;
    gap: 14px;
    margin-top: 14px;
  }
  .nb-steps .step-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: #93a9c4;
    opacity: 0.9;
    transition: color 200ms ease, opacity 200ms ease;
  }
  .nb-steps .step-pill i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .nb-steps .step-pill b { font-weight: 500; }
  .nb-steps .step-pill.is-done { color: #5be3c0; opacity: 1; }
  .nb-steps .step-pill.is-done i { box-shadow: 0 0 10px rgba(70, 226, 190, 0.55); }
  .nb-steps .step-pill.is-active {
    color: #ffd27a;
    opacity: 1;
    padding: 3px 8px;
    margin: -3px -1px;
    border-radius: 999px;
    border: 1px solid rgba(255, 210, 122, 0.5);
    background: rgba(255, 198, 96, 0.08);
    box-shadow: 0 0 22px rgba(255, 190, 92, 0.14);
  }
  .nb-steps .step-pill.is-active i {
    background: transparent;
    border: 1.5px solid currentColor;
    box-shadow: 0 0 10px rgba(255, 198, 96, 0.5);
  }

  .nb-foot {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    color: #7388a3;
  }
  .nb-foot #footRight { color: #9fb6d3; }

  .error-panel {
    display: none;
    position: relative;
    z-index: 4;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: 12px;
    background: rgba(88, 20, 30, 0.5);
    border: 1px solid rgba(255, 123, 137, 0.45);
  }
  .error-title { font-size: 14px; font-weight: 700; color: #ffc3c8; }
  .error-msg { font-size: 12.5px; line-height: 1.5; color: #ffe9eb; }
  .error-actions { display: flex; gap: 8px; justify-content: flex-end; }
  .err-btn {
    border: 1px solid rgba(255, 255, 255, 0.24);
    background: rgba(255, 255, 255, 0.1);
    color: #f4f8ff;
    border-radius: 8px;
    padding: 5px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    -webkit-app-region: no-drag;
  }
  .err-btn:hover { filter: brightness(1.12); }

  body.is-error .nb-mid { display: none; }
  body.is-error .error-panel { display: flex; }

  @keyframes nbFlow {
    0% { background-position: 160% 0; }
    100% { background-position: -120% 0; }
  }
  @keyframes nbGlow {
    0%, 100% { filter: brightness(1); }
    50% { filter: brightness(1.12); }
  }
  @keyframes nbSpark {
    0%, 100% { opacity: 0.82; transform: translate(-50%, -50%) scale(0.92); }
    50% { opacity: 1; transform: translate(-50%, -50%) scale(1.08); }
  }
</style>
</head>
<body>
  <div class="nb-card">
    <div class="nb-stars"></div>
    <div class="nb-orbit o1"></div>
    <div class="nb-orbit o2"></div>
    <div class="nb-orbit o3"></div>
    <div class="nb-planet"></div>

    <header class="nb-top">
      <div class="nb-logo">
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <radialGradient id="nbPlanetFill" cx="34%" cy="30%" r="78%">
              <stop offset="0" stop-color="#e6f2ff" />
              <stop offset="42%" stop-color="#86b1dc" />
              <stop offset="100%" stop-color="#2b4d78" />
            </radialGradient>
          </defs>
          <circle cx="24" cy="24" r="11.5" fill="url(#nbPlanetFill)" />
          <ellipse cx="24" cy="24" rx="19.5" ry="6.2" fill="none" stroke="#d8ebff" stroke-width="1.6" opacity="0.9" transform="rotate(-20 24 24)" />
          <circle cx="8" cy="10" r="1" fill="#ffffff" opacity="0.9" />
          <circle cx="39" cy="12" r="0.9" fill="#ffe6b0" opacity="0.9" />
          <circle cx="41" cy="35" r="0.8" fill="#cfe6ff" opacity="0.8" />
        </svg>
      </div>
      <div>
        <div class="nb-brand-name">AI 日程助手</div>
        <div class="nb-brand-en">PERSONAL ASSISTANT</div>
      </div>
    </header>

    <main class="nb-mid">
      <h1 class="nb-quote">把要记住的事，交给今天。</h1>
      <div class="nb-stage-row">
        <span class="nb-stage-text" id="stageText">${stage}</span>
        <span class="nb-pct" id="pctText">0%</span>
      </div>
      <div class="nb-bar" id="nebulaBar" role="progressbar" aria-label="启动进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="--pct:0%">
        <div class="nb-bar-fill" id="nebulaFill"></div>
        <span class="nb-spark" aria-hidden="true"></span>
      </div>
      <div class="nb-detail" id="detailText">${detail}</div>
      <div class="nb-steps" id="stepsBar">${stepItemsHtml}</div>
    </main>

    <div class="error-panel" id="errorPanel">
      <div class="error-title" id="errorTitle">启动遇到问题</div>
      <div class="error-msg" id="errorMsg"></div>
      <div class="error-actions">
        <button type="button" class="err-btn" id="openLogBtn">查看日志</button>
        <button type="button" class="err-btn" id="closeBtn">关闭</button>
      </div>
    </div>

    <footer class="nb-foot">
      <span id="footLeft">本机存储 · 智能跟进</span>
      <span id="footRight">正在启动</span>
    </footer>
  </div>

  <script>
    (function () {
      var lastLogFile = '';
      var stageEl = document.getElementById('stageText');
      var pctEl = document.getElementById('pctText');
      var detailEl = document.getElementById('detailText');
      var nebulaFillEl = document.getElementById('nebulaFill');
      var nebulaBarEl = document.getElementById('nebulaBar');
      var stepPills = document.querySelectorAll('#stepsBar .step-pill');
      var footRightEl = document.getElementById('footRight');
      var errTitleEl = document.getElementById('errorTitle');
      var errMsgEl = document.getElementById('errorMsg');
      var openLogBtn = document.getElementById('openLogBtn');
      var closeBtn = document.getElementById('closeBtn');
      var pctBarEl = nebulaBarEl;
      var shownPct = 0;
      var targetPct = 0;
      var tweenRaf = 0;
      var pctFills = [nebulaFillEl].filter(Boolean);
      for (var f = 0; f < pctFills.length; f++) pctFills[f].style.transition = 'none';
      function paintPct(value) {
        var rounded = Math.round(value);
        if (pctEl) pctEl.textContent = rounded + '%';
        for (var k = 0; k < pctFills.length; k++) pctFills[k].style.width = value + '%';
        if (pctBarEl) {
          pctBarEl.style.setProperty('--pct', value + '%');
          pctBarEl.setAttribute('aria-valuenow', String(rounded));
        }
      }
      // Keep the first visible frame at zero even when startup is nearly done.
      var fromPct = 0;
      var startedAt = null;
      var firstFrame = true;
      function stepPct(now) {
        if (startedAt === null) startedAt = now + (firstFrame ? 80 : 0);
        var elapsed = Math.max(0, now - startedAt);
        var duration = Math.min(280, 90 + (targetPct - fromPct) * 2);
        var t = Math.min(1, elapsed / duration);
        shownPct = fromPct + (targetPct - fromPct) * t * (2 - t);
        paintPct(shownPct);
        if (t > 0) firstFrame = false;
        tweenRaf = t < 1 ? requestAnimationFrame(stepPct) : 0;
      }
      function setTargetPct(pct) {
        if (pct <= targetPct) return;
        fromPct = shownPct;
        targetPct = pct;
        if (!firstFrame) startedAt = null;
        if (!tweenRaf) tweenRaf = requestAnimationFrame(stepPct);
      }
      paintPct(0);
      setTargetPct(${percent});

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
        if (payload.status === 'done') {
          setTargetPct(100);
        } else if (typeof payload.percent === 'number') {
          setTargetPct(Math.max(0, Math.min(100, Math.round(payload.percent))));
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
          footRightEl.textContent = '就绪';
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
