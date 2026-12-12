import { BrowserWindow, type Display, type Point } from 'electron'
import { join } from 'node:path'
import type { ClipboardSnapshotDto } from '@shared/ipc-contracts'
import { computeUfoScene } from '@shared/capture/ufo-scene'
import { captureBackdrop, cropBackdrop, type LensBounds } from './blackhole-backdrop'
import { NEBULA_DONE_HTML, NEBULA_OVERLAY_DURATION_MS, NEBULA_OVERLAY_HTML } from './blackhole-overlay-html'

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
  function easeInOutQuad(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function clamp01(t) { return Math.max(0, Math.min(1, t)); }

  var MAX_CELLS = 1800;
  // 4-stage refined choreography:
  // 1) Approach & Beam Lock (0..420ms)
  // 2) Smooth Text -> 16-bit Pixel Crystallization sweep (440..1380ms)
  // 3) Pixel Layer Peeling & Anti-Gravity Levitation (1380..2020ms)
  // 4) Helical Tractor-Beam Vortex Absorption & Core Flare (1700..2940ms) -> Warp out (2960..3460ms)
  var T = {
    flyIn: 400,
    textIn: 140,
    beamOn: 300,
    morphStart: 460,
    morphEnd: 1340,
    peelStart: 1480,
    peelDur: 460,
    suckDur: 700,
    beamOut: 2940,
    flashStart: 2860,
    flashEnd: 3140,
    flyOut: 3080,
    flyOutDur: 480,
    end: 3600
  };

  // Miniature refined pixel UFO: 36x18 sprite rendered at 1.5x -> 54x27 px
  var UFO_COLS = 36;
  var UFO_ROWS = 18;
  var UFO_SCALE = 1.5;
  var UFO_HALF = [
    '..................',
    '............oooooo',
    '..........oogggggg',
    '.........ogggggggg',
    '........ogGGgggggg',
    '........oGGGaaGGGG',
    '........oGGGGGGGGG',
    '....ooooLLLLLLLLLL',
    '..ooLLLLLLLLLLLLLL',
    '.oLMMMMMMMMMMMMMMM',
    'oMMMMMMMMMMMMMMMMM',
    '.ommmmmmmmmmmmmmmm',
    '...ooBBBBBBBBBBBBB',
    '......ooBBBBBBBBBB',
    '.........ooEEEEEEE',
    '...........oEEeeee',
    '.............oeeee',
    '..................'
  ];
  var UFO_PALETTE = {
    o: '#0F172A',
    g: '#AEF8FF',
    G: '#38BDF8',
    a: '#4ADE80',
    L: '#F8FAFC',
    M: '#64748B',
    m: '#334155',
    B: '#1E293B',
    E: '#22F3E8',
    e: '#E0F7FF'
  };
  var LAMP_COLS = [5, 11, 17, 23, 29];
  var LAMP_COLORS = ['#22F3E8', '#FDE047', '#FF7E5F', '#A78BFA', '#22F3E8'];

  var ufoSprite = (function () {
    var scale = 2;
    var c = document.createElement('canvas');
    c.width = UFO_COLS * scale;
    c.height = UFO_ROWS * scale;
    var g = c.getContext('2d');
    for (var y = 0; y < UFO_ROWS; y++) {
      var half = UFO_HALF[y];
      for (var x = 0; x < UFO_COLS; x++) {
        var ch = x < UFO_COLS / 2 ? half.charAt(x) : half.charAt(UFO_COLS - 1 - x);
        var color = UFO_PALETTE[ch];
        if (!color) continue;
        g.fillStyle = color;
        g.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    // Glass dome specular highlight
    g.fillStyle = '#FFFFFF';
    g.fillRect(13 * scale, 2 * scale, 3 * scale, scale);
    g.fillRect(12 * scale, 3 * scale, 2 * scale, 2 * scale);
    return c;
  })();

  function drawPixelUfo(x, y, tiltRad, absorb, tick) {
    var w = UFO_COLS * UFO_SCALE;
    var h = UFO_ROWS * UFO_SCALE;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tiltRad);

    var halo = ctx.createRadialGradient(0, 2, 2, 0, 2, 30);
    halo.addColorStop(0, 'rgba(34, 243, 232, ' + (0.18 + absorb * 0.34).toFixed(3) + ')');
    halo.addColorStop(1, 'rgba(34, 243, 232, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-34, -26, 68, 52);

    ctx.shadowColor = 'rgba(34, 243, 232, 0.72)';
    ctx.shadowBlur = 5 + absorb * 8;
    ctx.drawImage(ufoSprite, -w / 2, -h / 2, w, h);
    ctx.shadowBlur = 0;

    for (var i = 0; i < LAMP_COLS.length; i++) {
      var lx = LAMP_COLS[i] * UFO_SCALE - w / 2;
      var on = ((tick / 560 + i * 0.2) % 1) < 0.44;
      ctx.globalAlpha = on ? 1 : 0.3;
      ctx.fillStyle = LAMP_COLORS[i % LAMP_COLORS.length];
      ctx.fillRect(lx, 0.5, 3, 2.5);
      if (on) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(lx + 0.75, 1, 1.5, 1.5);
      }
    }

    if (absorb > 0.01) {
      var glowAlpha = Math.min(1, absorb * 1.35);
      var bloom = ctx.createRadialGradient(0, 12, 1, 0, 12, 14);
      bloom.addColorStop(0, 'rgba(255, 255, 255, ' + (0.96 * glowAlpha).toFixed(3) + ')');
      bloom.addColorStop(0.5, 'rgba(125, 249, 255, ' + (0.55 * glowAlpha).toFixed(3) + ')');
      bloom.addColorStop(1, 'rgba(34, 243, 232, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(-15, -2, 30, 26);
      ctx.globalAlpha = glowAlpha;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-5, 11, 10, 2.5);
    }
    ctx.restore();
  }

  function buildSource(scene, img) {
    var isImage = scene.isImage && !!img;
    if (isImage) {
      var iw = 188;
      var ih = 112;
      var ic = document.createElement('canvas');
      ic.width = iw;
      ic.height = ih;
      var ig = ic.getContext('2d');
      ig.drawImage(img, 0, 0, iw, ih);
      return { canvas: ic, cleanCanvas: ic, boxW: iw, boxH: ih, cell: 5, isImage: true };
    }

    // Tightly measure floating text with zero background box
    var fontSpec = '600 22px "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';
    var probe = document.createElement('canvas').getContext('2d');
    probe.font = fontSpec;
    var maxLineW = 0;
    for (var m = 0; m < scene.previewLines.length; m++) {
      var lw = probe.measureText(scene.previewLines[m]).width;
      if (lw > maxLineW) maxLineW = lw;
    }
    var padX = 14;
    var padY = 10;
    var lineH = 30;
    var boxW = Math.max(96, Math.min(440, Math.ceil(maxLineW) + padX * 2));
    var boxH = Math.max(44, scene.previewLines.length * lineH + padY * 2);

    // 1) Crisp floating original text canvas (boxless, high-contrast micro-stroke)
    var clean = document.createElement('canvas');
    clean.width = boxW;
    clean.height = boxH;
    var cg = clean.getContext('2d');
    cg.font = fontSpec;
    cg.textBaseline = 'top';
    cg.textAlign = 'center';
    cg.lineJoin = 'round';
    for (var i = 0; i < scene.previewLines.length; i++) {
      var ly = padY + i * lineH;
      cg.save();
      cg.shadowColor = 'rgba(7, 11, 26, 0.72)';
      cg.shadowBlur = 5;
      cg.shadowOffsetY = 1;
      cg.strokeStyle = 'rgba(11, 18, 32, 0.92)';
      cg.lineWidth = 3.2;
      cg.strokeText(scene.previewLines[i], boxW / 2, ly);
      cg.fillStyle = i === 0 ? '#FFFFFF' : '#E2F8FF';
      cg.fillText(scene.previewLines[i], boxW / 2, ly);
      cg.restore();
    }

    // 2) Pure glyph alpha mask canvas for crisp 3x3 pixel-art crystallization
    var mask = document.createElement('canvas');
    mask.width = boxW;
    mask.height = boxH;
    var mg = mask.getContext('2d');
    mg.font = fontSpec;
    mg.textBaseline = 'top';
    mg.textAlign = 'center';
    for (var j = 0; j < scene.previewLines.length; j++) {
      mg.fillStyle = j === 0 ? '#FFF9EB' : '#AEF8F2';
      mg.fillText(scene.previewLines[j], boxW / 2, padY + j * lineH);
    }

    return { canvas: mask, cleanCanvas: clean, boxW: boxW, boxH: boxH, cell: 3, isImage: false };
  }

  function buildCells(src, boxW, boxH, scene, cell, isImage) {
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
            if (alpha < 30) continue;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            a += alpha;
            n++;
          }
        }
        if (n === 0) continue;
        var coverage = a / (cell * cell * 255);
        if (coverage < (isImage ? 0.35 : 0.22)) continue;
        var phase = ((gx * 17 + gy * 11) % 100) / 100;
        var nx = cols > 1 ? gx / (cols - 1) : 0.5;
        var ny = rows > 1 ? gy / (rows - 1) : 0.5;
        var baseColor = isImage
          ? 'rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')'
          : (gy % 3 === 0 ? '#FFF9EB' : (gx % 2 === 0 ? '#B8FAFF' : '#7DF9FF'));
        cells.push({
          ox: Math.round(scene.targetX - boxW / 2 + gx * cell),
          oy: Math.round(scene.targetY - boxH / 2 + gy * cell),
          nx: nx,
          ny: ny,
          phase: phase,
          coverage: coverage,
          color: baseColor,
          dx: Math.sin(phase * 6.283) * 7,
          dy: -(14 + phase * 14),
          curve: (nx - 0.5) * 42 + Math.sin(phase * 12.566) * 24,
          done: false,
          morphSparked: false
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
    var cy = hatchY + (sy - hatchY) * 0.32;
    var swirl = Math.sin(st * 11 + c.phase * 6.283) * (1 - st) * 11;
    posX = u * u * sx + 2 * u * e * cx + e * e * hatchX + swirl;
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
      var cells = buildCells(source.canvas, boxW, boxH, scene, cell, source.isImage);
      var boxLeft = Math.round(scene.targetX - boxW / 2);
      var boxTop = Math.round(scene.targetY - boxH / 2);
      var hoverY = Math.max(66, boxTop - 74);
      var startAt = performance.now();
      var exhaust = [];
      var sparks = [];
      var motes = [];
      for (var mi = 0; mi < 16; mi++) {
        motes.push({
          rx: (Math.random() - 0.5) * 0.9,
          ry: Math.random(),
          speed: 0.008 + Math.random() * 0.012,
          size: Math.random() < 0.5 ? 1.5 : 2
        });
      }

      function frame(now) {
        var elapsed = now - startAt;
        ctx.clearRect(0, 0, scene.width, scene.height);

        var ufoX = scene.hoverX;
        var ufoY = hoverY + Math.sin(elapsed / 180) * 2.2;
        var tilt = Math.sin(elapsed / 420) * 0.03;
        var beam = 0;

        if (elapsed < T.flyIn) {
          var p1 = easeOutCubic(clamp01(elapsed / T.flyIn));
          ufoX = scene.taskbarX + (scene.hoverX - scene.taskbarX) * p1;
          ufoY = scene.taskbarY + (hoverY - scene.taskbarY) * p1;
          tilt = -0.18 * (1 - p1);
          if (Math.random() < 0.72) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 10, y: ufoY + 13, vy: 1.4, life: 1 });
          }
        } else if (elapsed < T.flyOut) {
          if (elapsed < T.beamOn + 220) {
            beam = easeOutCubic(clamp01((elapsed - T.beamOn) / 220));
          } else if (elapsed > T.beamOut) {
            beam = clamp01(1 - (elapsed - T.beamOut) / 180);
          } else {
            beam = 1;
          }
        } else {
          var p5 = easeInCubic(clamp01((elapsed - T.flyOut) / T.flyOutDur));
          ufoX = scene.hoverX + (scene.taskbarX - scene.hoverX) * p5;
          ufoY = hoverY + (scene.taskbarY - hoverY) * p5;
          tilt = 0.22 * p5;
          if (Math.random() < 0.75) {
            exhaust.push({ x: ufoX + (Math.random() - 0.5) * 10, y: ufoY - 12, vy: -1.4, life: 1 });
          }
        }

        var hatchX = ufoX;
        var hatchY = ufoY + 13;

        // Engine stardust exhaust
        for (var e = exhaust.length - 1; e >= 0; e--) {
          var ex = exhaust[e];
          ex.y += ex.vy;
          ex.life -= 0.06;
          if (ex.life <= 0) {
            exhaust.splice(e, 1);
            continue;
          }
          ctx.fillStyle = 'rgba(125, 249, 255, ' + ex.life.toFixed(2) + ')';
          ctx.fillRect(Math.round(ex.x), Math.round(ex.y), 2, 2);
        }

        // Refined holographic tractor beam (wraps text silhouette tightly without drawing any box)
        if (beam > 0.02) {
          var topY = hatchY - 1;
          var botY = boxTop + boxH + 12;
          var spreadHalf = Math.min(boxW * 0.56 + 14, 240);
          var beamGrad = ctx.createLinearGradient(0, topY, 0, botY);
          beamGrad.addColorStop(0, 'rgba(125, 249, 255, ' + (0.46 * beam).toFixed(3) + ')');
          beamGrad.addColorStop(0.55, 'rgba(34, 243, 232, ' + (0.16 * beam).toFixed(3) + ')');
          beamGrad.addColorStop(1, 'rgba(34, 243, 232, 0.01)');

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ufoX - 5.5, topY);
          ctx.lineTo(ufoX + 5.5, topY);
          ctx.lineTo(ufoX + spreadHalf, botY);
          ctx.lineTo(ufoX - spreadHalf, botY);
          ctx.closePath();
          ctx.fillStyle = beamGrad;
          ctx.fill();

          // Narrow bright plasma core cone
          var coreGrad = ctx.createLinearGradient(0, topY, 0, botY);
          coreGrad.addColorStop(0, 'rgba(255, 255, 255, ' + (0.42 * beam).toFixed(3) + ')');
          coreGrad.addColorStop(0.65, 'rgba(125, 249, 255, ' + (0.08 * beam).toFixed(3) + ')');
          coreGrad.addColorStop(1, 'rgba(125, 249, 255, 0)');
          ctx.beginPath();
          ctx.moveTo(ufoX - 2.5, topY);
          ctx.lineTo(ufoX + 2.5, topY);
          ctx.lineTo(ufoX + spreadHalf * 0.42, botY);
          ctx.lineTo(ufoX - spreadHalf * 0.42, botY);
          ctx.closePath();
          ctx.fillStyle = coreGrad;
          ctx.fill();

          // Ascending plasma rings inside beam
          ctx.clip();
          for (var ri = 0; ri < 4; ri++) {
            var rp = 1 - (((elapsed * 0.00085) + ri * 0.25) % 1);
            var ry = topY + (botY - topY) * rp;
            var rw = 6 + (spreadHalf - 6) * rp;
            ctx.strokeStyle = 'rgba(224, 247, 255, ' + ((1 - rp) * 0.34 * beam).toFixed(3) + ')';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(ufoX, ry, rw, Math.max(2, rw * 0.11), 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Rising beam ion motes
          for (var mj = 0; mj < motes.length; mj++) {
            var mt = motes[mj];
            mt.ry -= mt.speed;
            if (mt.ry < 0) {
              mt.ry = 1;
              mt.rx = (Math.random() - 0.5) * 0.9;
            }
            var my = topY + (botY - topY) * mt.ry;
            var mx = ufoX + mt.rx * (6 + (spreadHalf - 6) * mt.ry);
            ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.55 * beam * (1 - Math.abs(mt.ry - 0.5))).toFixed(2) + ')';
            ctx.fillRect(Math.round(mx), Math.round(my), mt.size, mt.size);
          }
          ctx.restore();
        }

        // Stage 2: Smooth floating text (no box!) remains ONLY to the right of the left-to-right pixelation wave
        var morphP = easeInOutQuad(clamp01((elapsed - T.morphStart) / (T.morphEnd - T.morphStart)));
        var waveX = boxLeft - 14 + (boxW + 28) * morphP;
        if (elapsed >= T.textIn && morphP < 1 && waveX < boxLeft + boxW) {
          var clipLeft = Math.max(boxLeft, waveX);
          var textAlpha = clamp01((elapsed - T.textIn) / 220);
          ctx.save();
          ctx.beginPath();
          ctx.rect(clipLeft, boxTop - 4, boxLeft + boxW - clipLeft + 4, boxH + 8);
          ctx.clip();
          ctx.globalAlpha = textAlpha;
          ctx.drawImage(source.cleanCanvas, boxLeft, boxTop);
          ctx.restore();
        }

        // Delicate luminous vertical pixel-quantizer laser front
        if (elapsed >= T.morphStart && elapsed <= T.morphEnd + 60) {
          var laserFade = elapsed > T.morphEnd ? clamp01(1 - (elapsed - T.morphEnd) / 60) : 1;
          var lx = Math.max(boxLeft - 2, Math.min(boxLeft + boxW + 2, waveX));
          ctx.save();
          ctx.globalAlpha = laserFade;
          var haloScan = ctx.createLinearGradient(lx - 18, 0, lx + 4, 0);
          haloScan.addColorStop(0, 'rgba(34, 243, 232, 0)');
          haloScan.addColorStop(0.75, 'rgba(125, 249, 255, 0.34)');
          haloScan.addColorStop(1, 'rgba(255, 255, 255, 0.72)');
          ctx.fillStyle = haloScan;
          ctx.fillRect(lx - 18, boxTop - 4, 22, boxH + 8);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(Math.round(lx), boxTop - 5, 2, boxH + 10);
          ctx.fillStyle = '#FDE047';
          ctx.fillRect(Math.round(lx) - 1, boxTop - 7, 4, 3);
          ctx.fillRect(Math.round(lx) - 1, boxTop + boxH + 4, 4, 3);
          ctx.restore();
        }

        // Stage 2 -> 3 -> 4: Pixel-Art Glyphs -> Layer Peeling (with dissolving afterimage) -> Vortex Absorption
        var absorbed = 0;
        var drawCell = Math.max(1.5, cell - 0.45);
        var trailSize = Math.max(1.2, cell * 0.5);
        if (elapsed >= T.morphStart) {
          for (var ci = 0; ci < cells.length; ci++) {
            var c = cells[ci];

            // Crystallization progress at waveX
            var morphLocal = clamp01((waveX - c.ox) / 22);
            if (morphLocal <= 0) continue;

            if (morphLocal < 1 && !c.morphSparked && Math.random() < 0.08) {
              c.morphSparked = true;
              sparks.push({
                x: c.ox,
                y: c.oy,
                vx: (Math.random() - 0.5) * 1.1,
                vy: -0.5 - Math.random() * 0.9,
                life: 0.75,
                col: '#7DF9FF'
              });
            }

            if (elapsed < T.peelStart) {
              // Crisp quantized pixel-art block with subtle pixel drop-shadow
              ctx.globalAlpha = morphLocal;
              ctx.fillStyle = 'rgba(11, 18, 32, 0.78)';
              ctx.fillRect(c.ox + 1, c.oy + 1, drawCell, drawCell);
              ctx.fillStyle = morphLocal < 0.55 ? '#FFFFFF' : (morphLocal < 0.85 ? '#7DF9FF' : c.color);
              ctx.fillRect(c.ox, c.oy, drawCell, drawCell);
              continue;
            }

            // Peel stagger: left-to-right + top-edge peels first for natural lifting wave
            var peelDelay = c.nx * 300 + c.ny * 120 + c.phase * 110;
            var lt = elapsed - T.peelStart - peelDelay;
            if (lt < 0) {
              // Waiting to peel: subtle magnetic tremor right before lifting off
              var preJitter = lt > -110 ? Math.sin(elapsed * 0.06 + c.phase * 12) * 0.8 : 0;
              ctx.globalAlpha = 1;
              ctx.fillStyle = 'rgba(11, 18, 32, 0.78)';
              ctx.fillRect(c.ox + 1, c.oy + 1 + preJitter, drawCell, drawCell);
              ctx.fillStyle = lt > -90 ? '#B8FAFF' : c.color;
              ctx.fillRect(c.ox, c.oy + preJitter, drawCell, drawCell);
              continue;
            }

            // Faint dissolving afterimage at original stroke position as pixels peel away
            var ghostAlpha = 0.28 * (1 - clamp01(lt / 420));
            if (ghostAlpha > 0.02) {
              ctx.globalAlpha = ghostAlpha;
              ctx.fillStyle = '#38BDF8';
              ctx.fillRect(c.ox, c.oy, drawCell, drawCell);
            }

            // Stage 3: Peeling off & levitating
            if (lt < T.peelDur) {
              var pt = easeOutCubic(clamp01(lt / T.peelDur));
              var px = Math.round(c.ox + c.dx * pt);
              var py = Math.round(c.oy + c.dy * pt);
              ctx.globalAlpha = 1;
              ctx.fillStyle = 'rgba(11, 18, 32, 0.45)';
              ctx.fillRect(px + 1, py + 1, drawCell, drawCell);
              ctx.fillStyle = pt < 0.35 ? '#FFFFFF' : (pt < 0.7 ? '#7DF9FF' : c.color);
              ctx.fillRect(px, py, drawCell, drawCell);
              continue;
            }

            // Stage 4: Vortex spiral suction into UFO hatch
            var st = (lt - T.peelDur) / T.suckDur;
            if (st >= 1) {
              absorbed++;
              if (!c.done) {
                c.done = true;
                if (Math.random() < 0.45) {
                  sparks.push({
                    x: hatchX + (Math.random() - 0.5) * 9,
                    y: hatchY + (Math.random() - 0.5) * 3,
                    vx: (Math.random() - 0.5) * 1.9,
                    vy: 0.3 + Math.random() * 1.1,
                    life: 0.9,
                    col: Math.random() < 0.5 ? '#FDE047' : '#7DF9FF'
                  });
                }
              }
              continue;
            }

            cellPath(c, Math.max(0, st - 0.11), hatchX, hatchY);
            ctx.globalAlpha = 0.18;
            ctx.fillStyle = '#38BDF8';
            ctx.fillRect(Math.round(posX), Math.round(posY), trailSize, trailSize);
            cellPath(c, Math.max(0, st - 0.055), hatchX, hatchY);
            ctx.globalAlpha = 0.44;
            ctx.fillStyle = '#7DF9FF';
            ctx.fillRect(Math.round(posX), Math.round(posY), trailSize, trailSize);
            cellPath(c, st, hatchX, hatchY);
            ctx.globalAlpha = 1;
            ctx.fillStyle = st > 0.65 ? '#FFFFFF' : (st > 0.35 ? '#7DF9FF' : c.color);
            var sz = st < 0.35 ? drawCell : (st < 0.72 ? drawCell * 0.78 : Math.max(1.2, drawCell * 0.52));
            ctx.fillRect(Math.round(posX), Math.round(posY), sz, sz);
          }
          ctx.globalAlpha = 1;
        }

        // Pixel sparks
        for (var si = sparks.length - 1; si >= 0; si--) {
          var sk = sparks[si];
          sk.x += sk.vx;
          sk.y += sk.vy;
          sk.life -= 0.065;
          if (sk.life <= 0) {
            sparks.splice(si, 1);
            continue;
          }
          ctx.globalAlpha = clamp01(sk.life);
          ctx.fillStyle = sk.col || '#FDE047';
          ctx.fillRect(Math.round(sk.x), Math.round(sk.y), 2, 2);
        }
        ctx.globalAlpha = 1;

        // Absorption complete plasma pulse ring
        if (elapsed >= T.flashStart && elapsed <= T.flashEnd) {
          var bp = easeOutCubic(clamp01((elapsed - T.flashStart) / (T.flashEnd - T.flashStart)));
          ctx.save();
          ctx.globalAlpha = 1 - bp;
          ctx.strokeStyle = bp < 0.5 ? '#FFFFFF' : '#FDE047';
          ctx.lineWidth = 1.6;
          var rx = 5 + bp * 22;
          var ry = 2 + bp * 8;
          ctx.beginPath();
          ctx.ellipse(hatchX, hatchY, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        var glow = cells.length > 0 ? absorbed / cells.length : 0;
        glow *= 1 - clamp01((elapsed - T.flashEnd) / 240);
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

const CLASSIC_OVERLAY_HTML = `<!doctype html>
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

  function clamp01(t) { return Math.max(0, Math.min(1, t)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInCubic(t) { return t * t * t; }
  function easeInOutQuad(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  function roundRectPath(x, y, w, h, r) {
    var rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
  }

  function drawCropMarks(x, y, w, h, len, inset, color, alpha) {
    if (alpha <= 0.01) return;
    var x0 = x + inset;
    var y0 = y + inset;
    var x1 = x + w - inset;
    var y1 = y + h - inset;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
    ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
    ctx.moveTo(x0, y1 - len); ctx.lineTo(x0, y1); ctx.lineTo(x0 + len, y1);
    ctx.moveTo(x1 - len, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - len);
    ctx.stroke();
    ctx.restore();
  }

  window.__startClassicExtract = function (input) {
    var scene = input.scene;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(scene.width * dpr);
    canvas.height = Math.round(scene.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;

    var img = null;
    var started = false;
    function launch() {
      if (started) return;
      started = true;
      var isImage = scene.isImage && !!img;
      var lines = isImage ? [] : (scene.previewLines || ['已捕获内容']);
      var fontSpec = '500 16px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif';
      var headerFont = '600 10px "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif';
      ctx.font = fontSpec;

      var lineWidths = [];
      var maxLineW = 0;
      for (var i = 0; i < lines.length; i++) {
        var lw = ctx.measureText(lines[i]).width;
        lineWidths.push(lw);
        if (lw > maxLineW) maxLineW = lw;
      }

      var padX = 22;
      var headerH = 30;
      var lineH = 26;
      var bodyPadTop = 12;
      var bodyPadBottom = 16;

      var fullW = isImage ? 276 : Math.max(248, Math.min(410, Math.ceil(maxLineW) + padX * 2));
      var fullH = isImage ? (headerH + bodyPadTop + 94 + bodyPadBottom) : (headerH + bodyPadTop + Math.max(1, lines.length) * lineH + bodyPadBottom);

      var T = {
        enterEnd: 280,
        sweepStart: 240,
        sweepEnd: 1240,
        condenseStart: 1240,
        condenseEnd: 1620,
        glideStart: 1620,
        end: 2200
      };

      var startAt = performance.now();
      var motes = [];
      var trail = [];
      var lastMoteAt = 0;

      function frame(now) {
        var elapsed = now - startAt;
        ctx.clearRect(0, 0, scene.width, scene.height);

        var enterP = easeOutCubic(clamp01(elapsed / T.enterEnd));
        var condenseP = easeInOutQuad(clamp01((elapsed - T.condenseStart) / (T.condenseEnd - T.condenseStart)));
        var glideP = easeInCubic(clamp01((elapsed - T.glideStart) / (T.end - T.glideStart)));

        var curW = fullW + (42 - fullW) * condenseP;
        var curH = fullH + (30 - fullH) * condenseP;
        var curR = 16 + (8 - 16) * condenseP;

        var cx = scene.targetX;
        var cy = scene.targetY + (1 - enterP) * 14;
        if (glideP > 0) {
          var u = 1 - glideP;
          var ctrlX = (scene.targetX + scene.taskbarX) * 0.5 + 36;
          var ctrlY = scene.targetY - 42;
          cx = u * u * scene.targetX + 2 * u * glideP * ctrlX + glideP * glideP * scene.taskbarX;
          cy = u * u * scene.targetY + 2 * u * glideP * ctrlY + glideP * glideP * scene.taskbarY;
          trail.push({ x: cx, y: cy, life: 1 });
        }

        // Faint warm ribbon trail during glide
        for (var ti = trail.length - 1; ti >= 0; ti--) {
          var tr = trail[ti];
          tr.life -= 0.055;
          if (tr.life <= 0) {
            trail.splice(ti, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = clamp01(tr.life) * 0.28 * (1 - glideP * 0.6);
          ctx.fillStyle = '#E06D53';
          ctx.beginPath();
          ctx.arc(tr.x, tr.y, 2.5 * tr.life, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        var alpha = enterP * (1 - clamp01((glideP - 0.72) / 0.28));
        var cardX = cx - curW / 2;
        var cardY = cy - curH / 2;

        ctx.save();
        ctx.globalAlpha = alpha;

        // Warm-ceramic editorial slip surface
        ctx.save();
        ctx.shadowColor = 'rgba(20, 18, 16, 0.16)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        roundRectPath(cardX, cardY, curW, curH, curR);
        ctx.fillStyle = '#FAF9F6';
        ctx.fill();
        ctx.restore();

        roundRectPath(cardX, cardY, curW, curH, curR);
        ctx.strokeStyle = 'rgba(25, 24, 22, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Fade inner text/image out cleanly as slip condenses into folded note
        var contentAlpha = alpha * (1 - clamp01(condenseP * 1.45));
        if (contentAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = contentAlpha;

          drawCropMarks(cardX, cardY, curW, curH, 7, 8, 'rgba(224, 109, 83, 0.5)', 0.9);

          var dotX = cardX + padX + 3;
          var dotY = cardY + 18;
          ctx.beginPath();
          ctx.arc(dotX, dotY, 3, 0, Math.PI * 2);
          ctx.fillStyle = '#E06D53';
          ctx.fill();

          ctx.font = headerFont;
          ctx.fillStyle = '#847F77';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText('EXCERPT · 素笺摘录', dotX + 9, dotY + 0.5);

          ctx.beginPath();
          ctx.moveTo(cardX + padX, cardY + headerH);
          ctx.lineTo(cardX + curW - padX, cardY + headerH);
          ctx.strokeStyle = 'rgba(25, 24, 22, 0.08)';
          ctx.lineWidth = 1;
          ctx.stroke();

          var contentTop = cardY + headerH + bodyPadTop;
          if (isImage) {
            var iw = 168;
            var ih = 94;
            var ix = Math.round(cardX + (curW - iw) / 2);
            var iy = Math.round(contentTop);
            ctx.save();
            roundRectPath(ix, iy, iw, ih, 9);
            ctx.clip();
            ctx.drawImage(img, ix, iy, iw, ih);
            if (elapsed >= T.sweepStart && elapsed <= T.sweepEnd + 50) {
              var sp = easeInOutQuad(clamp01((elapsed - T.sweepStart) / (T.sweepEnd - T.sweepStart)));
              var sy = iy + ih * sp;
              var wake = ctx.createLinearGradient(0, sy - 24, 0, sy + 2);
              wake.addColorStop(0, 'rgba(224, 109, 83, 0)');
              wake.addColorStop(1, 'rgba(224, 109, 83, 0.34)');
              ctx.fillStyle = wake;
              ctx.fillRect(ix, sy - 24, iw, 26);
              ctx.strokeStyle = '#E06D53';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(ix, sy);
              ctx.lineTo(ix + iw, sy);
              ctx.stroke();
            }
            ctx.restore();
            roundRectPath(ix, iy, iw, ih, 9);
            ctx.strokeStyle = 'rgba(25, 24, 22, 0.12)';
            ctx.lineWidth = 1;
            ctx.stroke();
          } else {
            var totalSweep = T.sweepEnd - T.sweepStart;
            var lineSpan = totalSweep / Math.max(1, lines.length);
            for (var li = 0; li < lines.length; li++) {
              var line = lines[li];
              var lw2 = Math.min(curW - padX * 2, lineWidths[li] || 0);
              var lx = cardX + padX;
              var ly = contentTop + li * lineH;
              var lp = easeInOutQuad(clamp01((elapsed - (T.sweepStart + li * lineSpan * 0.82)) / (lineSpan * 0.92)));
              if (lp > 0.01 && lw2 > 2) {
                roundRectPath(lx - 3, ly + 2, Math.max(6, (lw2 + 6) * lp), 20, 5);
                ctx.fillStyle = 'rgba(224, 109, 83, 0.18)';
                ctx.fill();
                ctx.strokeStyle = 'rgba(224, 109, 83, 0.42)';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                ctx.moveTo(lx, ly + 22.5);
                ctx.lineTo(lx + lw2 * lp, ly + 22.5);
                ctx.stroke();
              }
              ctx.font = fontSpec;
              ctx.fillStyle = '#191816';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'top';
              ctx.fillText(line, lx, ly + 4);

              if (lp > 0.02 && lp < 0.98 && elapsed <= T.sweepEnd) {
                var nx = lx + lw2 * lp;
                ctx.strokeStyle = '#E06D53';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(nx, ly + 2);
                ctx.lineTo(nx, ly + 22);
                ctx.stroke();
                if (elapsed - lastMoteAt > 48 && motes.length < 16) {
                  lastMoteAt = elapsed;
                  motes.push({ x: nx, y: ly + 4 + Math.random() * 14, vx: (Math.random() - 0.5) * 0.4, vy: -0.4 - Math.random() * 0.4, r: 1.2 + Math.random() * 0.8, life: 1 });
                }
              }
            }
          }
          ctx.restore();
        }

        // Folded slip minimalist seal & expanding coral hairline ripple
        if (condenseP > 0.25) {
          var sealAlpha = alpha * clamp01((condenseP - 0.25) / 0.5);
          ctx.save();
          ctx.globalAlpha = sealAlpha;
          ctx.strokeStyle = 'rgba(25, 24, 22, 0.12)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cardX + 6, cardY + 7);
          ctx.lineTo(cx, cy + 2);
          ctx.lineTo(cardX + curW - 6, cardY + 7);
          ctx.stroke();

          ctx.fillStyle = '#E06D53';
          ctx.beginPath();
          ctx.arc(cx, cy + 2, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (elapsed >= T.condenseStart && elapsed <= T.condenseEnd) {
          var rp = easeOutCubic(clamp01((elapsed - T.condenseStart) / (T.condenseEnd - T.condenseStart)));
          ctx.save();
          ctx.globalAlpha = alpha * (1 - rp) * 0.72;
          ctx.strokeStyle = '#E06D53';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(cx, cy, 8 + rp * 24, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        for (var mi = motes.length - 1; mi >= 0; mi--) {
          var m = motes[mi];
          m.x += m.vx;
          m.y += m.vy;
          m.life -= 0.05;
          if (m.life <= 0) {
            motes.splice(mi, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = alpha * clamp01(m.life) * 0.7;
          ctx.fillStyle = '#E06D53';
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.restore();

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
  const backdrop = isNebula ? captureBackdrop(display) : null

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
        const [lens, image] = await Promise.all([
          win.webContents.executeJavaScript(`window.__prepareBlackHole(${initData})`) as Promise<LensBounds>,
          backdrop
        ]).catch(() => [null, null] as const)
        if (win.isDestroyed()) return
        if (!lens) return finish()
        try {
          initData = JSON.stringify(image ? cropBackdrop(image, display, lens) : null)
        } catch {
          initData = 'null'
        }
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
