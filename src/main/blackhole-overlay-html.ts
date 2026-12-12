// Nebula (星云轨道) theme: clipboard capture is swallowed by a black hole that opens beside the text.
// Choreography: birth & growth -> tidal compression -> spaghettification into the horizon -> shrink & vanish.

import { BLACK_HOLE_LENS_SCRIPT } from './blackhole-lens'

export const NEBULA_OVERLAY_DURATION_MS = 3700

export const NEBULA_OVERLAY_HTML = `<!doctype html>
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
    position: absolute;
    inset: 0;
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
  var TAU = Math.PI * 2;

  function clamp01(t) { return Math.max(0, Math.min(1, t)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInCubic(t) { return t * t * t; }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) {
    var c1 = 1.4;
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  function rand(a, b) { return a + Math.random() * (b - a); }

  var T = {
    textIn: 260,
    holeStart: 140,
    holeGrow: 820,
    diskIn: 320,
    compressStart: 900,
    compressEnd: 1420,
    stretchStart: 1260,
    stretchSpread: 720,
    stretchDur: 680,
    shrinkStart: 2760,
    shrinkDur: 560,
    end: 3560
  };

  function buildSource(scene, img) {
    if (scene.isImage && img) {
      var iw = 188;
      var ih = 112;
      var pad = 6;
      var ic = document.createElement('canvas');
      ic.width = iw + pad * 2;
      ic.height = ih + pad * 2;
      var ig = ic.getContext('2d');
      ig.save();
      ig.shadowColor = 'rgba(140, 120, 255, 0.55)';
      ig.shadowBlur = 6;
      ig.fillStyle = 'rgba(12, 14, 30, 0.9)';
      ig.fillRect(pad - 1, pad - 1, iw + 2, ih + 2);
      ig.restore();
      ig.drawImage(img, pad, pad, iw, ih);
      ig.strokeStyle = 'rgba(200, 190, 255, 0.7)';
      ig.lineWidth = 1;
      ig.strokeRect(pad - 0.5, pad - 0.5, iw + 1, ih + 1);
      return { canvas: ic, w: ic.width, h: ic.height };
    }

    var lines = scene.previewLines && scene.previewLines.length ? scene.previewLines : ['已捕获内容'];
    var fontSpec = '600 22px "HarmonyOS Sans SC", "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';
    var probe = document.createElement('canvas').getContext('2d');
    probe.font = fontSpec;
    var maxW = 0;
    for (var i = 0; i < lines.length; i++) {
      var lw = probe.measureText(lines[i]).width;
      if (lw > maxW) maxW = lw;
    }
    var padX = 14;
    var padY = 10;
    var lineH = 31;
    var w = Math.max(80, Math.min(440, Math.ceil(maxW) + padX * 2));
    var h = Math.max(44, lines.length * lineH + padY * 2);
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var g = c.getContext('2d');
    g.font = fontSpec;
    g.textBaseline = 'top';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    for (var j = 0; j < lines.length; j++) {
      var y = padY + j * lineH;
      g.save();
      g.shadowColor = 'rgba(120, 100, 255, 0.75)';
      g.shadowBlur = 8;
      g.strokeStyle = 'rgba(8, 10, 26, 0.92)';
      g.lineWidth = 3.4;
      g.strokeText(lines[j], w / 2, y);
      g.restore();
      g.fillStyle = j === 0 ? '#FFFFFF' : '#E4E1FF';
      g.fillText(lines[j], w / 2, y);
    }
    return { canvas: c, w: w, h: h };
  }

  // Warm, redshifted copy of the source used as the text heats up near the horizon
  function buildHot(src) {
    var c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    var g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    var grad = g.createLinearGradient(0, 0, src.width, src.height);
    grad.addColorStop(0, '#FFD59A');
    grad.addColorStop(0.5, '#FF8A4C');
    grad.addColorStop(1, '#FF4E8A');
    g.fillStyle = grad;
    g.fillRect(0, 0, src.width, src.height);
    return c;
  }

  ${BLACK_HOLE_LENS_SCRIPT}

  window.__prepareBlackHole = async function (input) {
    var scene = input.scene;
    var W = scene.width;
    var H = scene.height;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;

    var img = null;
    if (input.imageDataUrl) {
      img = new Image();
      img.src = input.imageDataUrl;
      try { await img.decode(); } catch { img = null; }
    }

    var src = buildSource(scene, img);
    var hot = buildHot(src.canvas);
    var boxW = src.w;
    var boxH = src.h;
    var boxLeft = Math.round(scene.targetX - boxW / 2);
    var boxTop = Math.round(scene.targetY - boxH / 2);
    var textCY = boxTop + boxH / 2;

    // Black hole geometry
    var R = Math.max(24, Math.min(38, boxH * 0.5));
    var DISK_IN = R * 1.55;
    var DISK_OUT = R * 3.1;
    var FLAT = 0.26;
    var TILT = -0.16;
    var gap = R * 3.1 + 14;
    var side = 1;
    var hx = boxLeft + boxW + gap;
    if (hx + R * 3.3 > W - 8) {
      side = -1;
      hx = boxLeft - gap;
      if (hx - R * 3.3 < 8) {
        side = 1;
        hx = Math.min(W - R * 3.3 - 8, boxLeft + boxW + gap);
      }
    }
    var hy = textCY - 4;

    // Spin direction: matter on the text side swings upward on its way in
    var SPIN = side > 0 ? 1 : -1;
    var lens = { x: hx, y: hy, radius: Math.round(R * 7.5) };

    window.__startBlackHole = function (patch) {
      var drawLens = null;
      try { drawLens = createLens(lens, patch, dpr, SPIN); } catch { /* Keep the 2D animation. */ }

      // Accretion disk streaks
      var streaks = [];
      for (var si = 0; si < 84; si++) {
        var sr = rand(DISK_IN * 1.02, DISK_OUT * 0.96);
        var heat = 1 - (sr - DISK_IN) / (DISK_OUT - DISK_IN);
        streaks.push({
          r: sr,
          a: rand(0, TAU),
          len: rand(0.25, 1.1),
          w: rand(0.6, 1.8),
          heat: heat,
          speed: 0.0042 * Math.pow(DISK_IN / sr, 1.5)
        });
      }

      // Infalling dust in the disk plane
      var dust = [];
      for (var di = 0; di < 46; di++) {
        dust.push({ r: rand(DISK_IN, DISK_OUT * 1.15), a: rand(0, TAU), size: rand(0.6, 1.6) });
      }

      // Lensed background stars
      var stars = [];
      for (var st = 0; st < 26; st++) {
        var sa = rand(0, TAU);
        var sd = rand(R * 1.2, R * 6.5);
        stars.push({ a: sa, d: sd, size: rand(0.5, 1.4), tw: rand(0, TAU) });
      }

      // Text strips for tidal compression + spaghettification
      var STRIP = 3;
      var nStrips = Math.max(1, Math.ceil(boxW / STRIP));
      var strips = [];
      for (var k = 0; k < nStrips; k++) {
        var sx = k * STRIP;
        var sw = Math.min(STRIP, boxW - sx);
        var u = (k + 0.5) / nStrips;
        var prox = side > 0 ? u : 1 - u;
        strips.push({
          sx: sx,
          sw: sw,
          cx: boxLeft + sx + sw / 2,
          prox: prox,
          delay: (1 - prox) * T.stretchSpread + Math.random() * 60,
          wob: rand(0, TAU),
          swirl: rand(0.9, 1.35),
          done: false
        });
      }

      var embers = [];
      var lastPulseAt = -9999;
      var absorbed = 0;
      var startAt = performance.now();

      function compressedState(s, elapsed) {
        var c = easeInOutCubic(clamp01((elapsed - T.compressStart) / (T.compressEnd - T.compressStart)));
        var lean = c * (6 + 26 * s.prox * s.prox);
        var tremble = c * Math.sin(elapsed * 0.045 + s.wob) * (0.4 + s.prox * 0.9);
        return {
          x: s.cx + side * lean,
          y: textCY + (hy - textCY) * c * 0.35 * s.prox + tremble,
          sy: 1 - 0.48 * c * (0.55 + 0.45 * s.prox),
          sx: 1 + 0.32 * c * s.prox,
          c: c
        };
      }

      function spiralPos(x0, y0, e, swirl) {
        var dx = x0 - hx;
        var dy = y0 - hy;
        var r0 = Math.sqrt(dx * dx + dy * dy);
        var a0 = Math.atan2(dy, dx);
        var r = r0 * (1 - e);
        var a = a0 + SPIN * swirl * Math.pow(e, 1.35);
        return { x: hx + Math.cos(a) * r, y: hy + Math.sin(a) * r, r: r, a: a };
      }

      // ---------- Black hole layers ----------
      function diskPath(rin, rout) {
        ctx.beginPath();
        ctx.arc(0, 0, rout, 0, TAU);
        ctx.moveTo(rin, 0);
        ctx.arc(0, 0, rin, 0, TAU, true);
      }

      function drawDiskHalf(scale, alpha, energy, front, elapsed) {
        if (alpha <= 0.01 || scale <= 0.01) return;
        var rin = DISK_IN * scale;
        var rout = DISK_OUT * scale;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(TILT);
        ctx.scale(1, FLAT);
        ctx.beginPath();
        if (front) ctx.rect(-rout - 4, 0, rout * 2 + 8, rout + 4);
        else ctx.rect(-rout - 4, -rout - 4, rout * 2 + 8, rout + 4);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        var g = ctx.createRadialGradient(0, 0, rin * 0.96, 0, 0, rout);
        g.addColorStop(0, 'rgba(255, 248, 232, ' + (0.82 + 0.18 * energy).toFixed(3) + ')');
        g.addColorStop(0.1, 'rgba(255, 212, 150, 0.78)');
        g.addColorStop(0.32, 'rgba(255, 146, 72, 0.5)');
        g.addColorStop(0.62, 'rgba(222, 72, 104, 0.22)');
        g.addColorStop(1, 'rgba(110, 70, 220, 0)');
        diskPath(rin, rout);
        ctx.fillStyle = g;
        ctx.fill('evenodd');

        // Doppler beaming: approaching side glows brighter
        var beam = ctx.createLinearGradient(-rout, 0, rout, 0);
        var bright = 'rgba(255, 236, 200, ' + (0.32 + 0.2 * energy).toFixed(3) + ')';
        beam.addColorStop(0, SPIN > 0 ? 'rgba(255, 236, 200, 0)' : bright);
        beam.addColorStop(1, SPIN > 0 ? bright : 'rgba(255, 236, 200, 0)');
        diskPath(rin, rout * 0.8);
        ctx.fillStyle = beam;
        ctx.fill('evenodd');

        ctx.lineCap = 'round';
        for (var i = 0; i < streaks.length; i++) {
          var s = streaks[i];
          var a = s.a + SPIN * elapsed * s.speed * (1 + energy * 0.8);
          var doppler = 0.55 + 0.45 * Math.cos(a) * SPIN * -1;
          var la = (0.18 + 0.5 * s.heat) * (0.6 + doppler * 0.7);
          ctx.strokeStyle = s.heat > 0.6
            ? 'rgba(255, 244, 222, ' + la.toFixed(3) + ')'
            : (s.heat > 0.3 ? 'rgba(255, 178, 104, ' + la.toFixed(3) + ')' : 'rgba(236, 96, 128, ' + (la * 0.8).toFixed(3) + ')');
          ctx.lineWidth = s.w * scale;
          ctx.beginPath();
          if (SPIN > 0) ctx.arc(0, 0, s.r * scale, a - s.len, a);
          else ctx.arc(0, 0, s.r * scale, a, a + s.len);
          ctx.stroke();
        }

        for (var d = 0; d < dust.length; d++) {
          var p = dust[d];
          var py = Math.sin(p.a) * p.r;
          if ((py >= 0) !== front) continue;
          ctx.fillStyle = 'rgba(255, 226, 180, 0.7)';
          ctx.beginPath();
          ctx.arc(Math.cos(p.a) * p.r * scale, py * scale, p.size * 1.4, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }

      function drawHoleBack(scale, diskAlpha, energy, elapsed, presence) {
        if (presence <= 0.01) return;
        var r = R * scale;

        // Gravitational shadow: keeps the hole legible on bright desktops
        ctx.save();
        var vg = ctx.createRadialGradient(hx, hy, r * 0.8, hx, hy, r * 5.2);
        vg.addColorStop(0, 'rgba(4, 4, 14, ' + (0.62 * presence).toFixed(3) + ')');
        vg.addColorStop(0.35, 'rgba(10, 8, 28, ' + (0.36 * presence).toFixed(3) + ')');
        vg.addColorStop(1, 'rgba(14, 10, 40, 0)');
        ctx.fillStyle = vg;
        ctx.beginPath();
        ctx.arc(hx, hy, r * 5.2, 0, TAU);
        ctx.fill();
        ctx.restore();

        // Einstein-lensed starfield: stars are pushed away from the horizon
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var i = 0; i < stars.length; i++) {
          var s = stars[i];
          var d = s.d * Math.max(0.4, scale);
          var dApp = Math.sqrt(d * d + Math.pow(r * 1.7, 2));
          var tw = 0.55 + 0.45 * Math.sin(elapsed * 0.006 + s.tw);
          ctx.globalAlpha = presence * tw * clamp01(1 - dApp / (r * 7.5 + 1));
          ctx.fillStyle = '#DCD8FF';
          ctx.beginPath();
          ctx.arc(hx + Math.cos(s.a) * dApp, hy + Math.sin(s.a) * dApp, s.size, 0, TAU);
          ctx.fill();
        }
        ctx.restore();

        // Soft nebular halo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var halo = ctx.createRadialGradient(hx, hy, r, hx, hy, r * 4.4);
        halo.addColorStop(0, 'rgba(255, 170, 100, ' + ((0.2 + energy * 0.18) * diskAlpha).toFixed(3) + ')');
        halo.addColorStop(0.45, 'rgba(150, 90, 255, ' + (0.12 * diskAlpha).toFixed(3) + ')');
        halo.addColorStop(1, 'rgba(80, 60, 200, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(hx, hy, r * 4.4, 0, TAU);
        ctx.fill();
        ctx.restore();

        drawDiskHalf(scale, diskAlpha, energy, false, elapsed);

        // Lensed image of the far side of the disk, bent over and under the shadow
        if (diskAlpha > 0.01) {
          ctx.save();
          ctx.translate(hx, hy);
          ctx.rotate(TILT);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = diskAlpha;
          var lg = ctx.createLinearGradient(-r * 1.6, 0, r * 1.6, 0);
          lg.addColorStop(0, SPIN > 0 ? 'rgba(255, 150, 90, 0.35)' : 'rgba(255, 236, 205, 0.85)');
          lg.addColorStop(0.5, 'rgba(255, 205, 150, 0.7)');
          lg.addColorStop(1, SPIN > 0 ? 'rgba(255, 236, 205, 0.85)' : 'rgba(255, 150, 90, 0.35)');
          ctx.shadowColor = 'rgba(255, 160, 90, 0.9)';
          ctx.shadowBlur = 10 * scale;
          ctx.strokeStyle = lg;
          ctx.lineWidth = r * 0.3;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.42, r * 1.3, 0, Math.PI * 1.02, Math.PI * 1.98);
          ctx.stroke();
          ctx.lineWidth = r * 0.1;
          ctx.strokeStyle = 'rgba(255, 246, 230, ' + (0.55 + energy * 0.35).toFixed(3) + ')';
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.3, r * 1.2, 0, Math.PI * 1.05, Math.PI * 1.95);
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.lineWidth = r * 0.12;
          ctx.strokeStyle = 'rgba(255, 180, 120, 0.42)';
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.16, r * 1.1, 0, Math.PI * 0.08, Math.PI * 0.92);
          ctx.stroke();
          ctx.restore();
        }
      }

      function drawHoleFront(scale, diskAlpha, energy, elapsed, presence) {
        if (presence <= 0.01) return;
        var r = R * scale;

        // Event horizon
        ctx.save();
        var core = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 1.08);
        core.addColorStop(0, 'rgba(0, 0, 0, 1)');
        core.addColorStop(0.9, 'rgba(0, 0, 0, 1)');
        core.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = presence;
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(hx, hy, r * 1.08, 0, TAU);
        ctx.fill();
        ctx.restore();

        // Photon ring
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = presence * (0.45 + 0.55 * diskAlpha);
        ctx.shadowColor = 'rgba(255, 200, 140, 0.95)';
        ctx.shadowBlur = 8 + energy * 10;
        ctx.strokeStyle = 'rgba(255, 238, 214, 0.95)';
        ctx.lineWidth = Math.max(0.8, 1.3 * scale + energy * 0.8);
        ctx.beginPath();
        ctx.arc(hx, hy, r * 1.04, 0, TAU);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(170, 140, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(hx, hy, r * 1.12, 0, TAU);
        ctx.stroke();
        ctx.restore();

        drawDiskHalf(scale, diskAlpha, energy, true, elapsed);
      }

      function frame(now) {
        var elapsed = now - startAt;
        ctx.clearRect(0, 0, W, H);

        // Hole scale: birth with soft overshoot, hold, then collapse
        var grow = clamp01((elapsed - T.holeStart) / T.holeGrow);
        var scale = grow > 0 ? easeOutBack(grow) : 0;
        var shrinkP = clamp01((elapsed - T.shrinkStart) / T.shrinkDur);
        if (shrinkP > 0) scale *= 1 - easeInCubic(shrinkP);
        var presence = clamp01(grow * 3) * (1 - clamp01((shrinkP - 0.85) / 0.15));
        var diskAlpha = clamp01((elapsed - T.holeStart - T.diskIn * 0.4) / T.diskIn) * (1 - easeInCubic(shrinkP));
        var energy = nStrips > 0 ? absorbed / nStrips : 0;
        var pulse = Math.max(0, 1 - (elapsed - lastPulseAt) / 220);
        energy = Math.min(1, energy * 0.6 + pulse * 0.5) * (1 - shrinkP);

        if (drawLens) {
          var capture = easeInOutCubic(clamp01((elapsed - T.compressStart) / (T.stretchSpread + T.stretchDur)));
          var mass = easeOutCubic(grow) * (1 - easeInOutCubic(shrinkP));
          drawLens(now, mass * (0.14 + 0.13 * capture + 0.025 * energy), mass * (0.18 + 0.42 * capture));
        }

        // Dust motion (accelerates while the hole collapses)
        var dustSpeed = 1 + shrinkP * 4 + energy;
        for (var d = 0; d < dust.length; d++) {
          var p = dust[d];
          p.a += SPIN * 0.02 * Math.pow(DISK_IN / p.r, 1.5) * dustSpeed;
          p.r -= 0.12 * dustSpeed;
          if (p.r < DISK_IN * 0.95) {
            p.r = rand(DISK_OUT * 0.9, DISK_OUT * 1.15);
            p.a = rand(0, TAU);
          }
        }

        // Birth: a pinpoint of light and a gravitational shockwave
        if (elapsed >= T.holeStart - 80 && elapsed < T.holeStart + 520) {
          var bp = clamp01((elapsed - T.holeStart + 80) / 600);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          var spark = ctx.createRadialGradient(hx, hy, 0, hx, hy, 18 + 10 * bp);
          spark.addColorStop(0, 'rgba(255, 255, 255, ' + (0.9 * (1 - bp)).toFixed(3) + ')');
          spark.addColorStop(0.35, 'rgba(200, 170, 255, ' + (0.45 * (1 - bp)).toFixed(3) + ')');
          spark.addColorStop(1, 'rgba(120, 90, 255, 0)');
          ctx.fillStyle = spark;
          ctx.beginPath();
          ctx.arc(hx, hy, 28, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = (1 - bp) * 0.7;
          ctx.strokeStyle = 'rgba(190, 170, 255, 0.9)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(hx, hy, R * (0.6 + easeOutCubic(bp) * 4.2), 0, TAU);
          ctx.stroke();
          ctx.restore();
        }

        drawHoleBack(scale, diskAlpha, energy, elapsed, presence);

        // ---------- Text: intro -> tidal compression -> stretched & swallowed ----------
        var textIn = easeOutCubic(clamp01(elapsed / T.textIn));
        if (elapsed < T.compressStart - 200) {
          ctx.save();
          ctx.globalAlpha = textIn;
          ctx.drawImage(src.canvas, boxLeft, boxTop + (1 - textIn) * 8);
          ctx.restore();
        } else {
          for (var i = 0; i < strips.length; i++) {
            var s = strips[i];
            if (s.done) continue;
            var cs = compressedState(s, elapsed);
            var t = clamp01((elapsed - T.stretchStart - s.delay) / T.stretchDur);

            if (t <= 0) {
              ctx.save();
              ctx.globalAlpha = textIn;
              ctx.translate(cs.x, cs.y);
              ctx.scale(cs.sx, cs.sy);
              ctx.drawImage(src.canvas, s.sx, 0, s.sw, boxH, -s.sw / 2, -boxH / 2, s.sw + 0.6, boxH);
              if (cs.c > 0.3) {
                ctx.globalAlpha = (cs.c - 0.3) * 0.5 * s.prox;
                ctx.drawImage(hot, s.sx, 0, s.sw, boxH, -s.sw / 2, -boxH / 2, s.sw + 0.6, boxH);
              }
              ctx.restore();
              continue;
            }

            if (t >= 1) {
              s.done = true;
              absorbed++;
              lastPulseAt = elapsed;
              if (Math.random() < 0.7) {
                var ea = rand(0, TAU);
                embers.push({ a: ea, r: R * 1.08, life: 1, speed: rand(0.06, 0.12) });
              }
              continue;
            }

            var e = Math.pow(t, 2.1);
            var pos = spiralPos(cs.x, cs.y, e, s.swirl);
            var prev = spiralPos(cs.x, cs.y, Math.pow(Math.max(0, t - 0.08), 2.1), s.swirl);
            var radial = Math.atan2(hy - pos.y, hx - pos.x);
            var mdx = pos.x - prev.x;
            var mdy = pos.y - prev.y;
            // Align with the direction of travel once moving, so the strips read as one ribbon
            var moveW = clamp01(Math.sqrt(mdx * mdx + mdy * mdy) / 6);
            var travel = Math.atan2(mdy, mdx);
            var dRot = Math.atan2(Math.sin(travel - radial), Math.cos(travel - radial));
            var rot = radial + dRot * moveW;
            var stretch = 1 + 6.5 * Math.pow(Math.sin(t * Math.PI * 0.5), 1.4);
            var len = Math.min(s.sw * cs.sx * stretch, pos.r + R * 0.7);
            var thick = boxH * cs.sy * Math.pow(1 - e, 1.6) * (1 - 0.35 * clamp01(t * 2));
            var heatA = clamp01(t * 1.5);
            var alpha = textIn * (1 - clamp01((R * 1.15 - pos.r) / (R * 0.6)));

            // Glowing wake along the infall spiral
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = alpha * 0.22 * heatA;
            ctx.strokeStyle = 'rgba(255, 170, 110, 1)';
            ctx.lineWidth = Math.max(0.6, thick * 0.35);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(pos.x, pos.y);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.translate(pos.x, pos.y);
            ctx.rotate(rot);
            ctx.globalAlpha = alpha * (1 - heatA * 0.65);
            ctx.drawImage(src.canvas, s.sx, 0, s.sw, boxH, -len / 2, -thick / 2, len, thick);
            ctx.globalAlpha = alpha * heatA;
            ctx.drawImage(hot, s.sx, 0, s.sw, boxH, -len / 2, -thick / 2, len, thick);
            ctx.restore();
          }
        }

        drawHoleFront(scale, diskAlpha, energy, elapsed, presence);

        // Embers circling the horizon after each swallow
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var em = embers.length - 1; em >= 0; em--) {
          var eb = embers[em];
          eb.a += SPIN * eb.speed;
          eb.r *= 0.992;
          eb.life -= 0.035;
          if (eb.life <= 0) {
            embers.splice(em, 1);
            continue;
          }
          var er = eb.r * Math.max(0.05, scale);
          ctx.globalAlpha = eb.life;
          ctx.fillStyle = eb.life > 0.6 ? '#FFF4E0' : '#FFB070';
          ctx.beginPath();
          ctx.arc(hx + Math.cos(eb.a) * er, hy + Math.sin(eb.a) * er * 0.92, 1.3, 0, TAU);
          ctx.fill();
        }
        ctx.restore();

        // Final collapse: a tiny flash and a thin ring fading out
        if (shrinkP > 0.82 && elapsed < T.end) {
          var fp = clamp01((elapsed - (T.shrinkStart + T.shrinkDur * 0.82)) / (T.end - T.shrinkStart - T.shrinkDur * 0.82));
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          var flash = ctx.createRadialGradient(hx, hy, 0, hx, hy, 14);
          flash.addColorStop(0, 'rgba(255, 255, 255, ' + (0.85 * (1 - fp)).toFixed(3) + ')');
          flash.addColorStop(0.4, 'rgba(210, 180, 255, ' + (0.4 * (1 - fp)).toFixed(3) + ')');
          flash.addColorStop(1, 'rgba(140, 110, 255, 0)');
          ctx.fillStyle = flash;
          ctx.beginPath();
          ctx.arc(hx, hy, 14, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = (1 - fp) * 0.6;
          ctx.strokeStyle = 'rgba(220, 200, 255, 0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(hx, hy, 4 + easeOutCubic(fp) * R * 1.6, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }

        if (elapsed < T.end) {
          requestAnimationFrame(frame);
        } else {
          ctx.clearRect(0, 0, W, H);
        }
      }

      requestAnimationFrame(frame);
    };
    return lens;
  };
})();
</script>
</body>
</html>`

export const NEBULA_DONE_HTML = `<!doctype html>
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
    color: #ECEAFF;
    background:
      radial-gradient(120% 90% at 0% 0%, rgba(255, 150, 90, 0.14), transparent 55%),
      radial-gradient(120% 120% at 100% 100%, rgba(130, 100, 255, 0.2), transparent 60%),
      #0B0E1F;
    border: 1px solid rgba(170, 150, 255, 0.28);
    border-radius: 16px;
    box-shadow: 0 14px 32px rgba(4, 4, 16, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.03);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    animation: popIn 260ms cubic-bezier(0.22, 0.8, 0.3, 1) forwards;
  }
  .card.is-error { border-color: rgba(255, 150, 100, 0.45); }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13.5px;
    font-weight: 650;
    color: #F4F2FF;
  }
  .card.is-error .title { color: #FFC29A; }
  .close {
    width: 24px;
    height: 24px;
    border: 1px solid rgba(170, 150, 255, 0.22);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.04);
    color: #A9A4D8;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    display: grid;
    place-items: center;
  }
  .close:hover { color: #FFFFFF; background: rgba(255, 255, 255, 0.1); }
  .sent {
    font-size: 11.5px;
    color: #9A96C8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reply {
    font-size: 12.5px;
    line-height: 1.42;
    color: #DAD7F5;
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
  .hint { font-size: 11px; color: #8A86B8; }
  .btn {
    padding: 5px 13px;
    border: 0;
    border-radius: 999px;
    background: linear-gradient(90deg, #FFB37A, #B79BFF);
    color: #140F2A;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn:hover { filter: brightness(1.08); }
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: linear-gradient(90deg, #FFB37A, #9F86FF);
    transform-origin: left center;
    animation: shrink var(--close-ms, 7500ms) linear forwards;
  }
  .card.is-error .bar { background: #FF9A66; }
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
        <svg width="22" height="14" viewBox="0 0 44 28" aria-hidden="true">
          <defs>
            <radialGradient id="bhDisk" cx="50%" cy="50%" r="50%">
              <stop offset="0.45" stop-color="#FFF3DF" />
              <stop offset="0.7" stop-color="#FF9A5A" />
              <stop offset="1" stop-color="#9F86FF" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="22" cy="14" rx="21" ry="6" fill="url(#bhDisk)" />
          <circle cx="22" cy="14" r="7.5" fill="#000" stroke="#FFE6C8" stroke-width="1" />
          <path d="M8 15.5 Q22 22 36 15.5" stroke="#FFD2A0" stroke-width="2" fill="none" stroke-linecap="round" />
        </svg>
        <span id="title">已吞入并投递</span>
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
      document.getElementById('title').textContent = opts.title || '已吞入并投递';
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
