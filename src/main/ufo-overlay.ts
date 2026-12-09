import { BrowserWindow, type Display, type Point } from 'electron'
import { join } from 'node:path'
import type { ClipboardSnapshotDto } from '@shared/ipc-contracts'
import { computeUfoScene } from '@shared/capture/ufo-scene'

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

const UFO_OVERLAY_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    pointer-events: none;
    user-select: none;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script>
(function () {
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');

  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInCubic(t) { return t * t * t; }
  function clamp01(t) { return Math.max(0, Math.min(1, t)); }

  function drawPixelUfo(x, y, tiltRad, hatchGlow, tick) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tiltRad);
    var p = 4; // 32x16 sprite -> 128x64 px
    var ox = -16 * p;
    var oy = -8 * p;
    function r(gx, gy, gw, gh, color) {
      ctx.fillStyle = color;
      ctx.fillRect(ox + gx * p, oy + gy * p, gw * p, gh * p);
    }
    // Outer drop pixel shadow/glow
    ctx.shadowColor = 'rgba(34, 243, 232, 0.72)';
    ctx.shadowBlur = 14;
    r(11, 1, 10, 1, '#7DF9FF');
    r(9, 2, 14, 2, '#AEF8F2');
    r(11, 2, 3, 1, '#FFFFFF');
    r(8, 4, 16, 2, '#38BDF8');
    r(5, 6, 22, 2, '#334155');
    r(3, 8, 26, 3, '#1E293B');
    r(4, 8, 24, 1, '#94A3B8');
    var blink = Math.floor(tick / 140) % 3;
    r(6, 9, 2, 1, blink === 0 ? '#22F3E8' : '#0EA5E9');
    r(11, 9, 2, 1, blink === 1 ? '#FDE047' : '#FF7E5F');
    r(15, 9, 2, 1, blink === 2 ? '#FFFFFF' : '#FDE047');
    r(19, 9, 2, 1, blink === 1 ? '#FDE047' : '#FF7E5F');
    r(24, 9, 2, 1, blink === 0 ? '#22F3E8' : '#0EA5E9');
    r(8, 11, 16, 2, '#475569');
    ctx.fillStyle = hatchGlow > 0.2 ? '#7DF9FF' : '#22F3E8';
    ctx.fillRect(ox + 12 * p, oy + 13 * p, 8 * p, 2 * p);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function buildVoxels(scene, img) {
    var boxW = scene.isImage ? 216 : 320;
    var boxH = scene.isImage ? 128 : Math.max(54, scene.previewLines.length * 26 + 18);
    var off = document.createElement('canvas');
    off.width = boxW;
    off.height = boxH;
    var octx = off.getContext('2d');

    if (scene.isImage && img) {
      octx.drawImage(img, 4, 4, boxW - 8, boxH - 8);
    } else {
      octx.fillStyle = 'rgba(18, 28, 46, 0.9)';
      octx.fillRect(0, 0, boxW, boxH);
      octx.font = 'bold 17px "Microsoft YaHei UI", "Segoe UI", sans-serif';
      octx.textBaseline = 'top';
      for (var i = 0; i < scene.previewLines.length; i++) {
        octx.fillStyle = i === 0 ? '#AEF8F2' : '#E2F8FF';
        octx.fillText(scene.previewLines[i], 14, 12 + i * 25);
      }
    }

    var data = octx.getImageData(0, 0, boxW, boxH).data;
    var step = 6;
    var candidates = [];
    for (var py = 2; py < boxH - 2; py += step) {
      for (var px = 2; px < boxW - 2; px += step) {
        var idx = (py * boxW + px) * 4;
        var a = data[idx + 3];
        if (a < 40) continue;
        var r = data[idx], g = data[idx + 1], b = data[idx + 2];
        var luma = r + g + b;
        if (!scene.isImage && luma < 140) continue;
        candidates.push({
          ox: scene.targetX - boxW / 2 + px,
          oy: scene.targetY - boxH / 2 + py,
          nx: px / boxW,
          color: 'rgb(' + r + ',' + g + ',' + b + ')',
          size: 5,
          phase: ((px * 13 + py * 7) % 100) / 100
        });
      }
    }

    // Cap to ~380 blocks for crisp 60fps
    if (candidates.length > 380) {
      var stride = Math.ceil(candidates.length / 380);
      var thinned = [];
      for (var k = 0; k < candidates.length; k += stride) thinned.push(candidates[k]);
      candidates = thinned;
    }
    return { boxW: boxW, boxH: boxH, voxels: candidates };
  }

  window.__startUfo = function (input) {
    var scene = input.scene;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(scene.width * dpr);
    canvas.height = Math.round(scene.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    var img = null;
    var started = false;
    function launch() {
      if (started) return;
      started = true;
      var built = buildVoxels(scene, img);
      var boxW = built.boxW;
      var boxH = built.boxH;
      var voxels = built.voxels;
      var startAt = performance.now();
      var exhaust = [];

      function frame(now) {
        var elapsed = now - startAt;
        ctx.clearRect(0, 0, scene.width, scene.height);

        // UFO trajectory across 5 stages
        var ufoX = scene.hoverX;
        var ufoY = scene.hoverY;
        var tilt = 0;
        var beamStrength = 0;

        if (elapsed < 520) {
          var p1 = easeOutCubic(clamp01(elapsed / 520));
          ufoX = scene.taskbarX + (scene.hoverX - scene.taskbarX) * p1;
          ufoY = scene.taskbarY + (scene.hoverY - scene.taskbarY) * p1;
          tilt = -0.14 * (1 - p1);
          if (Math.random() < 0.7) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 18, y: ufoY + 26, vy: 2.2, life: 1 });
          }
        } else if (elapsed < 2600) {
          ufoX = scene.hoverX;
          ufoY = scene.hoverY + Math.sin((elapsed - 520) / 180) * 3.5;
          if (elapsed < 720) {
            beamStrength = clamp01((elapsed - 520) / 200);
          } else if (elapsed > 2360) {
            beamStrength = clamp01(1 - (elapsed - 2360) / 240);
          } else {
            beamStrength = 1;
          }
        } else {
          var p5 = easeInCubic(clamp01((elapsed - 2600) / 560));
          ufoX = scene.hoverX + (scene.taskbarX - scene.hoverX) * p5;
          ufoY = scene.hoverY + (scene.taskbarY - scene.hoverY) * p5;
          tilt = 0.18 * p5;
          if (Math.random() < 0.75) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 18, y: ufoY - 12, vy: -1.8, life: 1 });
          }
        }

        // Draw thruster exhaust pixels
        for (var e = exhaust.length - 1; e >= 0; e--) {
          var ex = exhaust[e];
          ex.y += ex.vy;
          ex.life -= 0.055;
          if (ex.life <= 0) {
            exhaust.splice(e, 1);
            continue;
          }
          ctx.fillStyle = 'rgba(34, 243, 232, ' + ex.life.toFixed(2) + ')';
          ctx.fillRect(Math.round(ex.x), Math.round(ex.y), 5, 5);
        }

        // Draw cyan tractor/scanner beam
        var boxLeft = scene.targetX - boxW / 2;
        var boxTop = scene.targetY - boxH / 2;
        if (beamStrength > 0.02) {
          var topY = ufoY + 22;
          var botY = boxTop + boxH + 14;
          var grad = ctx.createLinearGradient(0, topY, 0, botY);
          grad.addColorStop(0, 'rgba(34, 243, 232, ' + (0.62 * beamStrength).toFixed(2) + ')');
          grad.addColorStop(0.75, 'rgba(34, 243, 232, ' + (0.20 * beamStrength).toFixed(2) + ')');
          grad.addColorStop(1, 'rgba(34, 243, 232, 0.03)');
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ufoX - 20, topY);
          ctx.lineTo(ufoX + 20, topY);
          ctx.lineTo(boxLeft + boxW + 24, botY);
          ctx.lineTo(boxLeft - 24, botY);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          // Ascending beam scan bands
          ctx.clip();
          var bandOffset = (elapsed * 0.14) % 18;
          ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.14 * beamStrength).toFixed(2) + ')';
          for (var sy = botY; sy > topY; sy -= 18) {
            ctx.fillRect(boxLeft - 30, sy - bandOffset, boxW + 60, 3);
          }
          ctx.restore();
        }

        // Stage 2 (520..1200ms): Scanner bracket + ghost text + bright laser line
        if (elapsed >= 520 && elapsed < 1500) {
          var alphaIn = clamp01((elapsed - 520) / 160);
          var fadeOut = elapsed > 1200 ? clamp01(1 - (elapsed - 1200) / 280) : 1;
          var panelAlpha = alphaIn * fadeOut;

          ctx.save();
          ctx.globalAlpha = panelAlpha;
          ctx.fillStyle = 'rgba(13, 21, 36, 0.82)';
          ctx.fillRect(boxLeft, boxTop, boxW, boxH);
          ctx.strokeStyle = '#22F3E8';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(boxLeft, boxTop, boxW, boxH);

          if (scene.isImage && img) {
            ctx.drawImage(img, boxLeft + 4, boxTop + 4, boxW - 8, boxH - 8);
          } else {
            ctx.font = 'bold 17px "Microsoft YaHei UI", "Segoe UI", sans-serif';
            ctx.textBaseline = 'top';
            for (var li = 0; li < scene.previewLines.length; li++) {
              ctx.fillStyle = li === 0 ? '#AEF8F2' : '#E2F8FF';
              ctx.fillText(scene.previewLines[li], boxLeft + 14, boxTop + 12 + li * 25);
            }
          }

          // Laser sweep bar during 620..1200ms
          if (elapsed >= 620 && elapsed <= 1220) {
            var sp = clamp01((elapsed - 620) / 560);
            var laserY = boxTop + boxH * sp;
            ctx.fillStyle = '#7DF9FF';
            ctx.fillRect(boxLeft - 8, laserY - 2, boxW + 16, 4);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(boxLeft - 4, laserY - 1, boxW + 8, 2);
          }
          ctx.restore();
        }

        // Stage 3 & 4 (1200..2560ms): Pixelate peel-off -> swirl suction into UFO hatch
        if (elapsed >= 1200 && elapsed < 2600) {
          var hatchX = ufoX;
          var hatchY = ufoY + 22;
          for (var vi = 0; vi < voxels.length; vi++) {
            var v = voxels[vi];
            var peelDelay = v.nx * 360 + v.phase * 140;
            var localT = elapsed - (1200 + peelDelay);
            if (localT < 0) continue;

            if (localT < 340) {
              // Pixelate & peel upward off original position
              var pt = easeOutCubic(localT / 340);
              var px = v.ox + Math.sin(v.phase * 6.28) * 6 * pt;
              var py = v.oy - (18 + v.phase * 14) * pt;
              ctx.fillStyle = pt < 0.35 ? '#7DF9FF' : v.color;
              ctx.fillRect(Math.round(px), Math.round(py), v.size, v.size);
            } else {
              // Swirl up beam into UFO hatch
              var st = easeInCubic(clamp01((localT - 340) / 680));
              if (st >= 1) continue;
              var startPx = v.ox + Math.sin(v.phase * 6.28) * 6;
              var startPy = v.oy - (18 + v.phase * 14);
              var swirl = Math.sin(st * Math.PI * 2 + v.phase * 6.28) * (1 - st) * 24;
              var fx = startPx + (hatchX - startPx) * st + swirl;
              var fy = startPy + (hatchY - startPy) * st;
              var sz = Math.max(2, Math.round(v.size * (1 - st * 0.55)));
              ctx.fillStyle = st > 0.72 ? '#7DF9FF' : v.color;
              ctx.fillRect(Math.round(fx), Math.round(fy), sz, sz);
            }
          }
        }

        // Absorption burst flash on UFO hatch (2300..2620ms)
        if (elapsed >= 2300 && elapsed <= 2620) {
          var bp = clamp01((elapsed - 2300) / 320);
          ctx.save();
          ctx.strokeStyle = 'rgba(253, 224, 71, ' + (1 - bp).toFixed(2) + ')';
          ctx.lineWidth = 3;
          var rad = 10 + bp * 34;
          ctx.strokeRect(ufoX - rad, ufoY + 22 - rad * 0.45, rad * 2, rad * 0.9);
          ctx.restore();
        }

        drawPixelUfo(ufoX, ufoY, tilt, beamStrength, elapsed);

        if (elapsed < 3220) {
          requestAnimationFrame(frame);
        }
      }

      requestAnimationFrame(frame);
    }

    if (input.imageDataUrl) {
      img = new Image();
      img.onload = launch;
      img.onerror = launch;
      img.src = input.imageDataUrl;
    } else {
      launch();
    }
  };
})();
</script>
</body>
</html>`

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

export function showDesktopUfoOverlay(
  display: Display,
  cursor: Point,
  payload: ClipboardSnapshotDto
): Promise<void> {
  if (activeOverlayWindow && !activeOverlayWindow.isDestroyed()) {
    try {
      activeOverlayWindow.destroy()
    } catch {
      // ignore destroy error
    }
    activeOverlayWindow = null
  }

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
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed()) {
        finish()
        return
      }
      win.showInactive()
      const initData = JSON.stringify({
        scene,
        imageDataUrl: payload.kind === 'image' ? (payload.imageDataUrl ?? null) : null
      })
      void win.webContents.executeJavaScript(`window.__startUfo(${initData})`).catch(() => undefined)
      cleanupTimer = setTimeout(finish, 3300)
    })

    // Safety fallback in case load fails
    cleanupTimer = setTimeout(finish, 5000)
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(UFO_OVERLAY_HTML))
  })
}

export function showUfoCompletePopup(display: Display, options: UfoPopupOptions): void {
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

  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(UFO_DONE_HTML))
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
