import { UI_TEXT } from '@shared/message-catalog'
import type { FontPreset } from '@shared/ui/font-presets'
import { pixelDigits } from '@shared/ui/pixel-digits'
import fonts from '@shared/ui/font-presets.css?raw'
import ink from '@shared/ui/scenes/ink.webp?url'
import meadow from '@shared/ui/scenes/meadow.webp?url'
import rings from '@shared/ui/scenes/rings.webp?url'
import orbs from '@shared/ui/scenes/orbs.webp?url'
import textures from '@shared/ui/scenes/paper.webp?url'
import styles from './mini.css?raw'
import script from './mini.js?raw'

// The native clipping region and CSS translation must agree on these values.
export const MINI_ORB_SIZE = 72
export const MINI_ORB_SLIDE_MS = 180

const paths = {
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M7 3v4m10-4v4',
  check: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12M7 11l5 5 10-11',
  goal: 'M20.6 9.3A9 9 0 1 1 14.7 3.4M16.7 11A5 5 0 1 1 13 7.3M12 12l6-6m-1 1V4l3-3v3h3l-3 3z',
  open: 'M5 19 19 5M6 5h13v13',
  expand: 'M11 20H4a1 1 0 0 1-1-1V6h16v7M6 3h14a1 1 0 0 1 1 1v8M15 16h6v5h-6z',
  collapse: 'M3 21l7-7M3 14h7v7M21 3l-7 7m0-7v7h7'
}

function icon(name: keyof typeof paths): string {
  return `<svg class="icon ${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <path d="${paths[name]}"/></svg>`
}

function header(panel: boolean): string {
  return `<header>
    <div class="scene" aria-hidden="true">
      <i class="spark"></i><i class="spark"></i><i class="spark"></i>
      <i class="trail"></i>
    </div>
    <div class="brand">
      <svg class="emblem" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <g class="sun"><circle cx="12" cy="12" r="5"/>
          <path d="M12 1v3M12 20v3M1 12h3m16 0h3M4.2 4.2l2.2 2.2m11.2 11.2 2.2 2.2M4.2 19.8l2.2-2.2M17.6 6.4l2.2-2.2"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></g>
        <path class="star" d="M12 0C13 10 14 11 24 12 14 13 13 14 12 24 11 14 10 13 0 12 10 11 11 10 12 0M20 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>
        <path class="pixel-star" shape-rendering="crispEdges" d="M10 1h4v5h3v3h5v4h-5v3h-3v5h-4v-5H7v-3H2V9h5V6h3ZM20 2h2v2h-2zM2 18h2v2H2z"/>
      </svg>${UI_TEXT.appName}
    </div>
    <time>
      <span class="clock" id="${panel ? 'orbClock' : 'clock'}">--:--</span>
      <svg class="bitmap" viewBox="0 0 51 14" fill="currentColor" fill-rule="evenodd" shape-rendering="crispEdges" aria-hidden="true">
        ${[0, 12, 24, 29, 41].map(x => `<path transform="translate(${x})"/>`).join('')}
      </svg>
    </time>
    ${panel ? '' : `<div id="date"></div>
      <button id="collapse" title="缩成侧边悬浮球" aria-label="缩成侧边悬浮球">${icon('collapse')}</button>`}
  </header>`
}

function agenda(panel: boolean): string {
  return `<div class="row agenda">
    ${icon('calendar')}${panel ? '<span id="orbLabel">下一项</span>' : ''}
    <b class="when" hidden></b><strong id="${panel ? 'orbNext' : 'next'}">正在读取日程…</strong>
  </div>`
}

export function buildMiniHtml(
  uiStyle: 'pixel16' | 'classic' | 'nebula',
  fontPreset: FontPreset,
  theme: 'light' | 'dark',
  nativeDrag: boolean
): string {
  const mainLink = `打开主窗口${icon('open')}`
  return `<!doctype html>
<html lang="zh-CN" data-ui-theme="${uiStyle}" data-font-preset="${fontPreset}" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${UI_TEXT.appName} · 今日概览</title>
<style>
  ${fonts}
  :root {
    --ink: url("${ink}");
    --meadow: url("${meadow}");
    --rings: url("${rings}");
    --orbs: url("${orbs}");
    --textures: url("${textures}");
    --orb-size: ${MINI_ORB_SIZE}px;
    --slide: ${MINI_ORB_SLIDE_MS}ms;
  }
  .card, .orb-ball { -webkit-app-region: ${nativeDrag ? 'drag' : 'no-drag'}; }
  .card button { -webkit-app-region: no-drag; }
  ${styles}
</style>
</head>
<body>
  <main class="surface card" aria-label="今日安排">
    ${header(false)}
    ${agenda(false)}
    <footer class="row">
      ${icon('check')}<span id="count"></span>
      <button id="open">${mainLink}</button>
    </footer>
  </main>
  <div id="orbStage">
    <button class="orb-ball" id="orbBall" title="拖动或点击展开小窗" aria-label="展开小窗">
      <span class="orb-visual" aria-hidden="true">
        <span class="orb-art"></span><i class="glint"></i>
        <span id="orbCount" hidden></span>
      </span>
    </button>
    <aside class="surface orb-panel" aria-label="今日概览">
      ${header(true)}
      ${agenda(true)}
      <div class="row">${icon('check')}<span id="orbPeriod">今日</span><strong id="orbTodo"></strong></div>
      <div class="row goal-row">${icon('goal')}<span>目标</span>
        <strong id="orbGoal">正在读取…</strong><b id="orbPercent"></b>
      </div>
      <div class="goal-track" aria-hidden="true" hidden><i id="orbGoalFill"></i></div>
      <div class="orb-actions">
        <button id="orbExpand">${icon('expand')}展开小窗</button>
        <button id="orbOpen">${mainLink}</button>
      </div>
    </aside>
  </div>
  <script>
    const pixelDigits = ${JSON.stringify(pixelDigits)}
    const nativeDrag = ${nativeDrag}
    ${script}
  </script>
</body>
</html>`
}
