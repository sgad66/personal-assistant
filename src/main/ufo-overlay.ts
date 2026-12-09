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

  var MAX_CELLS = 1600;
  var T = {
    flyIn: 460,
    panelIn: 460,
    scanStart: 600,
    scanEnd: 1050,
    morphStart: 1000,
    morphEnd: 1650,
    peelStart: 1650,
    peelDur: 360,
    suckDur: 600,
    beamOut: 2800,
    flashStart: 2750,
    flashEnd: 3050,
    flyOut: 3000,
    flyOutDur: 540,
    end: 3600
  };

  // UFO sprite: 40x20 grid, 2px per cell -> 80x40 px on screen
  var UFO_CELL = 2;
  var UFO_COLS = 40;
  var UFO_ROWS = 20;
  var UFO_HALF = [
    '....................',
    '.............ooooooo',
    '............oggggggg',
    '...........ogggggggg',
    '..........oGGGGGGGGG',
    '..........oGGGGGGGGG',
    '..........oGGGGGGGGG',
    '....oLLLLLLLLLLLLLLL',
    '..oLLLLLLLLLLLLLLLLL',
    '.oLMMMMMMMMMMMMMMMMM',
    'oMMMMMMMMMMMMMMMMMMM',
    'ommmmmmmmmmmmmmmmmmm',
    '.ommmmmmmmmmmmmmmmmm',
    '...oBBBBBBBBBBBBBBBB',
    '......oBBBBBBBBBBBBB',
    '.........oBBBBBBBBBB',
    '............oEEEEEEE',
    '..............oEEEEE',
    '................oEEE',
    '....................'
  ];
  var UFO_PALETTE = {
    o: '#0B1220',
    g: '#7DF9FF',
    G: '#38BDF8',
    L: '#E2E8F0',
    M: '#475569',
    m: '#334155',
    B: '#1E293B',
    E: '#22F3E8'
  };
  var LAMP_COLS = [4, 11, 19, 27, 34];
  var LAMP_COLORS = ['#22F3E8', '#FDE047', '#FF7E5F'];

  var ufoSprite = (function () {
    var c = document.createElement('canvas');
    c.width = UFO_COLS * UFO_CELL;
    c.height = UFO_ROWS * UFO_CELL;
    var g = c.getContext('2d');
    for (var y = 0; y < UFO_ROWS; y++) {
      var half = UFO_HALF[y];
      for (var x = 0; x < UFO_COLS; x++) {
        var ch = x < UFO_COLS / 2 ? half.charAt(x) : half.charAt(UFO_COLS - 1 - x);
        var color = UFO_PALETTE[ch];
        if (!color) continue;
        g.fillStyle = color;
        g.fillRect(x * UFO_CELL, y * UFO_CELL, UFO_CELL, UFO_CELL);
      }
    }
    g.fillStyle = '#FFFFFF';
    g.fillRect(15 * UFO_CELL, 2 * UFO_CELL, 3 * UFO_CELL, UFO_CELL);
    g.fillRect(14 * UFO_CELL, 3 * UFO_CELL, 2 * UFO_CELL, 2 * UFO_CELL);
    return c;
  })();

  function drawPixelUfo(x, y, tiltRad, absorb, tick) {
    var w = UFO_COLS * UFO_CELL;
    var h = UFO_ROWS * UFO_CELL;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tiltRad);

    var halo = ctx.createRadialGradient(0, 2, 4, 0, 2, 44);
    halo.addColorStop(0, 'rgba(34, 243, 232, ' + (0.18 + absorb * 0.3).toFixed(3) + ')');
    halo.addColorStop(1, 'rgba(34, 243, 232, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-56, -44, 112, 88);

    ctx.shadowColor = 'rgba(34, 243, 232, 0.7)';
    ctx.shadowBlur = 7 + absorb * 9;
    ctx.drawImage(ufoSprite, -w / 2, -h / 2);
    ctx.shadowBlur = 0;

    for (var i = 0; i < LAMP_COLS.length; i++) {
      var lx = LAMP_COLS[i] * UFO_CELL - w / 2;
      var on = ((tick / 700 + i * 0.2) % 1) < 0.42;
      ctx.globalAlpha = on ? 1 : 0.35;
      ctx.fillStyle = LAMP_COLORS[i % LAMP_COLORS.length];
      ctx.fillRect(lx, 0, 4, 4);
      if (on) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(lx + 1, 1, 2, 2);
      }
    }

    if (absorb > 0.01) {
      var glowAlpha = Math.min(1, absorb * 1.3);
      var bloom = ctx.createRadialGradient(0, 18, 1, 0, 18, 16);
      bloom.addColorStop(0, 'rgba(255, 255, 255, ' + (0.95 * glowAlpha).toFixed(3) + ')');
      bloom.addColorStop(0.5, 'rgba(125, 249, 255, ' + (0.5 * glowAlpha).toFixed(3) + ')');
      bloom.addColorStop(1, 'rgba(34, 243, 232, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(-18, 4, 36, 28);
      ctx.globalAlpha = glowAlpha;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-8, 16, 16, 4);
    }
    ctx.restore();
  }

  function buildSource(scene, img) {
    var isImage = scene.isImage && !!img;
    var boxW = isImage ? 216 : 420;
    var boxH = isImage ? 128 : Math.max(60, scene.previewLines.length * 28 + 22);
    var src = document.createElement('canvas');
    src.width = boxW;
    src.height = boxH;
    var s = src.getContext('2d');
    if (isImage) {
      s.drawImage(img, 0, 0, boxW, boxH);
    } else {
      s.font = '20px "Microsoft YaHei UI", "Segoe UI", sans-serif';
      s.textBaseline = 'top';
      for (var i = 0; i < scene.previewLines.length; i++) {
        s.fillStyle = i === 0 ? '#AEF8F2' : '#E2F8FF';
        s.fillText(scene.previewLines[i], 16, 13 + i * 28);
      }
    }
    return { canvas: src, boxW: boxW, boxH: boxH, cell: isImage ? 6 : 2 };
  }

  function buildCells(src, boxW, boxH, scene, cell) {
    var data = src.getContext('2d').getImageData(0, 0, boxW, boxH).data;
    var cols = Math.floor(boxW / cell);
    var rows = Math.floor(boxH / cell);
    var cells = [];
    for (var gy = 0; gy < rows; gy++) {
      for (var gx = 0; gx < cols; gx++) {
        var r = 0, g = 0, b = 0, a = 0, n = 0;
        for (var sy = 0; sy < cell; sy++) {
          for (var sx = 0; sx < cell; sx++) {
            var idx = ((gy * cell + sy) * boxW + gx * cell + sx) * 4;
            var alpha = data[idx + 3];
            if (alpha < 24) continue;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            a += alpha;
            n++;
          }
        }
        if (n === 0) continue;
        var coverage = a / (cell * cell * 255);
        if (coverage < 0.4) continue;
        var phase = ((gx * 13 + gy * 7) % 100) / 100;
        cells.push({
          ox: Math.round(scene.targetX - boxW / 2 + gx * cell),
          oy: Math.round(scene.targetY - boxH / 2 + gy * cell),
          nx: gx / cols,
          phase: phase,
          coverage: coverage,
          color: 'rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')',
          dx: Math.sin(phase * 6.283) * 8,
          dy: -(16 + phase * 14),
          curve: Math.sin(phase * 12.566) * 34,
          done: false
        });
      }
    }
    if (cells.length > MAX_CELLS) {
      cells.sort(function (p, q) { return q.coverage - p.coverage; });
      cells.length = MAX_CELLS;
    }
    return cells;
  }

  var posX = 0;
  var posY = 0;
  function cellPath(c, st, hatchX, hatchY) {
    var e = easeInCubic(st);
    var sx = c.ox + c.dx;
    var sy = c.oy + c.dy;
    var u = 1 - e;
    var cx = (sx + hatchX) * 0.5 + c.curve;
    var cy = hatchY + (sy - hatchY) * 0.25;
    posX = u * u * sx + 2 * u * e * cx + e * e * hatchX + Math.sin(st * 9 + c.phase * 6.283) * (1 - st) * 9;
    posY = u * u * sy + 2 * u * e * cy + e * e * hatchY;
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
      var source = buildSource(scene, img);
      var boxW = source.boxW;
      var boxH = source.boxH;
      var cell = source.cell;
      var cells = buildCells(source.canvas, boxW, boxH, scene, cell);
      var boxLeft = Math.round(scene.targetX - boxW / 2);
      var boxTop = Math.round(scene.targetY - boxH / 2);
      var startAt = performance.now();
      var exhaust = [];
      var sparks = [];

      function frame(now) {
        var elapsed = now - startAt;
        ctx.clearRect(0, 0, scene.width, scene.height);

        var ufoX = scene.hoverX;
        var ufoY = scene.hoverY + Math.sin(elapsed / 190) * 2.5;
        var tilt = 0;
        var beam = 0;

        if (elapsed < T.flyIn) {
          var p1 = easeOutCubic(clamp01(elapsed / T.flyIn));
          ufoX = scene.taskbarX + (scene.hoverX - scene.taskbarX) * p1;
          ufoY = scene.taskbarY + (scene.hoverY - scene.taskbarY) * p1;
          tilt = -0.16 * (1 - p1);
          if (Math.random() < 0.7) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 14, y: ufoY + 20, vy: 1.8, life: 1 });
          }
        } else if (elapsed < T.flyOut) {
          if (elapsed < T.flyIn + 200) {
            beam = clamp01((elapsed - T.flyIn) / 200);
          } else if (elapsed > T.beamOut) {
            beam = clamp01(1 - (elapsed - T.beamOut) / 200);
          } else {
            beam = 1;
          }
        } else {
          var p5 = easeInCubic(clamp01((elapsed - T.flyOut) / T.flyOutDur));
          ufoX = scene.hoverX + (scene.taskbarX - scene.hoverX) * p5;
          ufoY = scene.hoverY + (scene.taskbarY - scene.hoverY) * p5;
          tilt = 0.2 * p5;
          if (Math.random() < 0.75) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 14, y: ufoY - 20, vy: -1.6, life: 1 });
          }
        }

        var hatchX = ufoX;
        var hatchY = ufoY + 20;

        for (var e = exhaust.length - 1; e >= 0; e--) {
          var ex = exhaust[e];
          ex.y += ex.vy;
          ex.life -= 0.055;
          if (ex.life <= 0) {
            exhaust.splice(e, 1);
            continue;
          }
          ctx.fillStyle = 'rgba(34, 243, 232, ' + ex.life.toFixed(2) + ')';
          ctx.fillRect(Math.round(ex.x), Math.round(ex.y), 3, 3);
        }

        if (beam > 0.02) {
          var topY = hatchY - 2;
          var botY = boxTop + boxH + 10;
          var grad = ctx.createLinearGradient(0, topY, 0, botY);
          grad.addColorStop(0, 'rgba(34, 243, 232, ' + (0.55 * beam).toFixed(3) + ')');
          grad.addColorStop(0.7, 'rgba(34, 243, 232, ' + (0.18 * beam).toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(34, 243, 232, 0.02)');
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ufoX - 9, topY);
          ctx.lineTo(ufoX + 9, topY);
          ctx.lineTo(boxLeft + boxW + 14, botY);
          ctx.lineTo(boxLeft - 14, botY);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.clip();
          var bandOffset = (elapsed * 0.12) % 16;
          ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.12 * beam).toFixed(3) + ')';
          for (var sy = botY + 16; sy > topY; sy -= 16) {
            ctx.fillRect(boxLeft - 30, sy - bandOffset, boxW + 60, 2);
          }
          ctx.restore();
        }

        // Scan panel with corner brackets, fades away as the text peels off
        if (elapsed >= T.panelIn && elapsed < T.peelStart + 420) {
          var panelAlpha = clamp01((elapsed - T.panelIn) / 180) *
            (elapsed > T.peelStart ? clamp01(1 - (elapsed - T.peelStart) / 420) : 1);
          ctx.save();
          ctx.globalAlpha = panelAlpha;
          ctx.fillStyle = 'rgba(11, 18, 32, 0.8)';
          ctx.fillRect(boxLeft, boxTop, boxW, boxH);
          ctx.strokeStyle = 'rgba(34, 243, 232, 0.25)';
          ctx.lineWidth = 1;
          ctx.strokeRect(boxLeft + 0.5, boxTop + 0.5, boxW - 1, boxH - 1);
          ctx.strokeStyle = '#22F3E8';
          ctx.lineWidth = 2;
          var cl = 12;
          ctx.beginPath();
          ctx.moveTo(boxLeft, boxTop + cl);
          ctx.lineTo(boxLeft, boxTop);
          ctx.lineTo(boxLeft + cl, boxTop);
          ctx.moveTo(boxLeft + boxW - cl, boxTop);
          ctx.lineTo(boxLeft + boxW, boxTop);
          ctx.lineTo(boxLeft + boxW, boxTop + cl);
          ctx.moveTo(boxLeft + boxW, boxTop + boxH - cl);
          ctx.lineTo(boxLeft + boxW, boxTop + boxH);
          ctx.lineTo(boxLeft + boxW - cl, boxTop + boxH);
          ctx.moveTo(boxLeft + cl, boxTop + boxH);
          ctx.lineTo(boxLeft, boxTop + boxH);
          ctx.lineTo(boxLeft, boxTop + boxH - cl);
          ctx.stroke();
          ctx.restore();
        }

        // Crisp recognized text survives only below the pixelation front
        var morphP = clamp01((elapsed - T.morphStart) / (T.morphEnd - T.morphStart));
        var frontY = boxTop - 30 + (boxH + 60) * morphP;
        if (elapsed >= T.panelIn && morphP < 1 && frontY < boxTop + boxH) {
          var clipTop = Math.max(boxTop, frontY);
          ctx.save();
          ctx.beginPath();
          ctx.rect(boxLeft, clipTop, boxW, boxTop + boxH - clipTop);
          ctx.clip();
          ctx.globalAlpha = clamp01((elapsed - T.panelIn) / 180);
          ctx.drawImage(source.canvas, boxLeft, boxTop);
          ctx.restore();
        }

        if (elapsed >= T.scanStart && elapsed <= T.scanEnd + 80) {
          var sp = clamp01((elapsed - T.scanStart) / (T.scanEnd - T.scanStart));
          var ly = boxTop + boxH * sp;
          var scanFade = elapsed > T.scanEnd ? clamp01(1 - (elapsed - T.scanEnd) / 80) : 1;
          ctx.save();
          ctx.globalAlpha = scanFade;
          var trail = ctx.createLinearGradient(0, ly - 24, 0, ly);
          trail.addColorStop(0, 'rgba(125, 249, 255, 0)');
          trail.addColorStop(1, 'rgba(125, 249, 255, 0.32)');
          ctx.fillStyle = trail;
          ctx.fillRect(boxLeft, ly - 24, boxW, 24);
          ctx.fillStyle = '#7DF9FF';
          ctx.fillRect(boxLeft - 6, ly - 1, boxW + 12, 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(boxLeft - 2, ly - 1, boxW + 4, 1);
          ctx.restore();
        }

        if (morphP > 0 && morphP < 1) {
          ctx.fillStyle = '#FDE047';
          ctx.fillRect(boxLeft - 6, Math.round(Math.min(frontY, boxTop + boxH)) - 1, boxW + 12, 2);
        }

        // Pixel text -> peel off original spot -> swirl into the hatch
        var absorbed = 0;
        var trailSize = Math.max(1, cell * 0.5);
        if (elapsed >= T.morphStart) {
          for (var ci = 0; ci < cells.length; ci++) {
            var c = cells[ci];
            if (elapsed < T.peelStart) {
              var m = clamp01((frontY - c.oy) / 30);
              if (m <= 0) continue;
              ctx.globalAlpha = m;
              ctx.fillStyle = m < 0.6 ? '#7DF9FF' : c.color;
              ctx.fillRect(c.ox, c.oy, cell, cell);
              continue;
            }

            var lt = elapsed - T.peelStart - (c.nx * 260 + c.phase * 100);
            if (lt < 0) {
              ctx.globalAlpha = 1;
              ctx.fillStyle = c.color;
              ctx.fillRect(c.ox, c.oy, cell, cell);
              continue;
            }

            var ghostAlpha = 0.22 * (1 - clamp01((elapsed - T.peelStart - 260) / 900));
            if (ghostAlpha > 0.01) {
              ctx.globalAlpha = ghostAlpha;
              ctx.fillStyle = c.color;
              ctx.fillRect(c.ox, c.oy, cell, cell);
            }

            if (lt < T.peelDur) {
              var pt = easeOutCubic(clamp01(lt / T.peelDur));
              ctx.globalAlpha = 1;
              ctx.fillStyle = pt < 0.4 ? '#7DF9FF' : c.color;
              ctx.fillRect(Math.round(c.ox + c.dx * pt), Math.round(c.oy + c.dy * pt), cell, cell);
              continue;
            }

            var st = (lt - T.peelDur) / T.suckDur;
            if (st >= 1) {
              absorbed++;
              if (!c.done) {
                c.done = true;
                sparks.push({
                  x: hatchX + (Math.random() - 0.5) * 12,
                  y: hatchY + (Math.random() - 0.5) * 4,
                  vx: (Math.random() - 0.5) * 2.2,
                  vy: 0.4 + Math.random() * 1.4,
                  life: 1
                });
              }
              continue;
            }

            cellPath(c, Math.max(0, st - 0.1), hatchX, hatchY);
            ctx.globalAlpha = 0.2;
            ctx.fillStyle = '#7DF9FF';
            ctx.fillRect(Math.round(posX), Math.round(posY), trailSize, trailSize);
            cellPath(c, Math.max(0, st - 0.05), hatchX, hatchY);
            ctx.globalAlpha = 0.42;
            ctx.fillRect(Math.round(posX), Math.round(posY), trailSize, trailSize);
            cellPath(c, st, hatchX, hatchY);
            ctx.globalAlpha = 1;
            ctx.fillStyle = st > 0.55 ? '#7DF9FF' : c.color;
            var sz = st < 0.4 ? cell : (st < 0.8 ? cell * 0.75 : cell * 0.5);
            ctx.fillRect(Math.round(posX), Math.round(posY), sz, sz);
          }
          ctx.globalAlpha = 1;
        }

        for (var si = sparks.length - 1; si >= 0; si--) {
          var sk = sparks[si];
          sk.x += sk.vx;
          sk.y += sk.vy;
          sk.life -= 0.07;
          if (sk.life <= 0) {
            sparks.splice(si, 1);
            continue;
          }
          ctx.fillStyle = 'rgba(253, 224, 71, ' + sk.life.toFixed(2) + ')';
          ctx.fillRect(Math.round(sk.x), Math.round(sk.y), 2, 2);
        }

        if (elapsed >= T.flashStart && elapsed <= T.flashEnd) {
          var bp = clamp01((elapsed - T.flashStart) / (T.flashEnd - T.flashStart));
          ctx.save();
          ctx.globalAlpha = 1 - bp;
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 2;
          var rad = 6 + bp * 22;
          ctx.strokeRect(hatchX - rad, hatchY - rad * 0.4, rad * 2, rad * 0.8);
          ctx.restore();
        }

        var glow = cells.length > 0 ? absorbed / cells.length : 0;
        glow *= 1 - clamp01((elapsed - T.flashEnd) / 260);
        drawPixelUfo(ufoX, ufoY, tilt, glow, elapsed);

        if (elapsed < T.end) {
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
      cleanupTimer = setTimeout(finish, 3800)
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
