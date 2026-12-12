'use strict'

function buildNebulaSplashHtml(percent, stage, detail, stepItemsHtml, showSteps) {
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


module.exports = { buildNebulaSplashHtml }

