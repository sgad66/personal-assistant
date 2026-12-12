export const UFO_OVERLAY_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body, canvas { margin: 0; width: 100%; height: 100%; overflow: hidden; display: block; pointer-events: none; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script>
(function () {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const ink = '#171933';
  const mint = '#52F6DD';
  const gold = '#FFD467';
  const T = {
    arrive: 430, lock: 410, scan: 640, scanEnd: 1420,
    lift: 1460, sweep: 780, flight: 630,
    depart: 3050, end: 3530
  };
  const collected = T.lift + T.sweep + T.flight;
  const clamp = t => Math.max(0, Math.min(1, t));
  const smooth = t => t * t * (3 - 2 * t);
  const ramp = (ms, start, duration) => smooth(clamp((ms - start) / duration));
  const snap = v => Math.round(v * dpr) / dpr;

  function surface(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    return c.getContext('2d');
  }

  // Mirror the hull around the centreline. The pilot's eyes, running lights
  // and emitter are animated separately on the same two-pixel grid.
  const sprite = (() => {
    const rows = [
      '............ooooo',
      '..........oohhhhh',
      '.........ohhccccc',
      '........ohcoocccc',
      '.......ohcowwoooo',
      '.......ocowpwwwww',
      '......ohcowwwwwww',
      '......occohwwwwww',
      '......obcohwwwwww',
      '....ooobbosppwwww',
      '..oohhhoooooooooo',
      '.ohhhhhhhhhhhhhhh',
      'ohwwwwwwwwwwwwwww',
      'oasssssssssssssss',
      'odddddddddddddddd',
      '.oddddddddddddddd',
      '..oooobbbbbbbbbbb',
      '......ooobbbbbbbb',
      '.........oooocccc',
      '............oohhh',
      '..............ooo'
    ];
    const palette = {
      o: ink, c: '#78F6EF', b: '#3389AE', h: '#FFFFFF', w: '#FFF7E3',
      s: '#CDAC92', p: '#FF9382', a: '#FF683D', d: '#3C395D'
    };
    const g = surface(34, rows.length);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '.') continue;
        g.fillStyle = palette[row[x]];
        g.fillRect(x, y, 1, 1);
        g.fillRect(33 - x, y, 1, 1);
      }
    });
    g.fillStyle = '#FFFFFF';
    g.fillRect(8, 5, 1, 2);
    g.fillRect(9, 4, 1, 1);
    return g.canvas;
  })();

  function drawShip(ms, x, y, bank, power) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(bank);
    ctx.scale(2, 2);
    ctx.translate(-17, -10);
    ctx.shadowColor = 'rgba(22,28,62,.35)';
    ctx.shadowBlur = 6 * dpr;
    ctx.shadowOffsetY = 2 * dpr;
    ctx.drawImage(sprite, 0, 0);
    ctx.shadowColor = 'transparent';
    const blink = ms > 1250 && ms < 1340;
    ctx.fillStyle = ink;
    for (const col of [14, 19]) ctx.fillRect(col, blink ? 8 : 7, 1, blink ? 1 : 2);
    ctx.fillRect(16, 9, 2, 1);
    for (let i = 0; i < 5; i++) {
      const lit = Math.floor(ms / 110) % 5 === i || ms > collected;
      ctx.fillStyle = lit ? gold : '#3EB9C7';
      ctx.fillRect(4 + i * 6, 14, 2, 2);
      ctx.fillStyle = lit ? '#FFF9DE' : mint;
      ctx.fillRect(4 + i * 6, 14, 2, 1);
    }
    ctx.globalAlpha = power;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = mint;
    ctx.shadowBlur = 10 * dpr;
    ctx.fillStyle = '#EAFFFE';
    ctx.fillRect(13, 18, 8, 2);
    ctx.restore();
  }

  function buildSource(scene, image) {
    if (image) {
      const scale = Math.min(188 / image.naturalWidth, 112 / image.naturalHeight);
      const w = Math.max(1, Math.round(image.naturalWidth * scale));
      const h = Math.max(1, Math.round(image.naturalHeight * scale));
      const sample = surface(Math.ceil(w / 4), Math.ceil(h / 4));
      sample.drawImage(image, 0, 0, sample.canvas.width, sample.canvas.height);
      return { w, h, original: image, scanned: sample.canvas, sample, step: 4 };
    }

    const lines = scene.previewLines;
    const font = '600 22px "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';
    const probe = surface(1, 1);
    probe.font = font;
    const maxWidth = Math.min(412, scene.width - 56);
    const width = Math.max(...lines.map(line => probe.measureText(line).width));
    const w = Math.max(48, Math.ceil(Math.min(maxWidth, width) / 2) * 2 + 20);
    const h = lines.length * 30 + 10;
    const sample = surface(w / 2, h / 2);

    function lettering(scanned) {
      const g = surface(w * dpr, h * dpr);
      g.scale(g.canvas.width / w, g.canvas.height / h);
      g.font = font;
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      g.lineJoin = 'round';
      lines.forEach((line, i) => {
        const y = 5 + i * 30 + 15;
        const paint = g.createLinearGradient(0, y - 10, 0, y + 10);
        paint.addColorStop(0, '#E6FFFF');
        paint.addColorStop(0.53, '#87FFF0');
        paint.addColorStop(0.54, mint);
        paint.addColorStop(1, '#45CDFF');
        g.fillStyle = scanned ? paint : '#FFFDF4';
        g.fillText(line, w / 2, y, maxWidth);
      });
      // Only the actual ink breaks into pixels. Sampling before adding the
      // outline keeps counters and spaces open in small Chinese characters.
      if (scanned) sample.drawImage(g.canvas, 0, 0, w / 2, h / 2);
      g.globalCompositeOperation = 'destination-over';
      g.strokeStyle = ink;
      g.lineWidth = 3.5;
      g.shadowColor = 'rgba(10,14,32,.65)';
      g.shadowBlur = 3 * dpr;
      g.shadowOffsetY = 1.5 * dpr;
      lines.forEach((line, i) => g.strokeText(line, w / 2, 20 + i * 30, maxWidth));
      return g.canvas;
    }
    return { w, h, original: lettering(false), scanned: lettering(true), sample, step: 2 };
  }

  function makePixels({ sample, step, w, h }, left, top) {
    const { width, height } = sample.canvas;
    const data = sample.getImageData(0, 0, width, height).data;
    const pixels = [];
    for (let col = 0; col < width; col++) {
      for (let row = 0; row < height; row++) {
        const i = (row * width + col) * 4;
        if (data[i + 3] < 85) continue;
        // A stable offset per cell breaks up grid lines without frame jitter.
        const phase = (col * 17 + row * 37 + col * row * 7) % 101 / 101;
        pixels.push({
          x: left + col * step, y: top + row * step,
          delay: T.sweep * col * step / w,
          phase, lane: row * step / h - 0.5,
          color: 'rgb(' + data[i] + ',' + data[i + 1] + ',' + data[i + 2] + ')'
        });
      }
    }
    return pixels;
  }

  function beam(x, y, bottom, center, span, power, ms, focused) {
    if (power <= 0) return;
    ctx.save();
    ctx.globalAlpha = power;
    const fill = ctx.createLinearGradient(0, y, 0, bottom);
    fill.addColorStop(0, 'rgba(138,255,247,.55)');
    fill.addColorStop(0.55, 'rgba(44,214,216,.14)');
    fill.addColorStop(1, focused ? 'rgba(44,214,216,.34)' : 'rgba(44,214,216,0)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x - 7, y);
    ctx.lineTo(x + 7, y);
    ctx.lineTo(center + span, bottom);
    ctx.lineTo(center - span, bottom);
    ctx.fill();
    for (let i = 0; i < 16; i++) {
      const p = 1 - (ms / 870 + i / 16) % 1;
      const dx = ((i * 7) % 17 / 9 - 0.9) * span;
      ctx.globalAlpha = power * Math.sin(p * Math.PI) * 0.66;
      ctx.fillStyle = i % 4 ? '#E6FFFF' : mint;
      ctx.fillRect(snap(x + (center + dx - x) * p), snap(y + (bottom - y) * p), 2, 2);
    }
    ctx.restore();
  }

  function drawScan(x, top, h, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const light = ctx.createLinearGradient(x - 23, 0, x + 2, 0);
    light.addColorStop(0, 'rgba(68,255,237,0)');
    light.addColorStop(0.9, 'rgba(68,255,237,.45)');
    light.addColorStop(1, 'rgba(255,255,255,.85)');
    ctx.fillStyle = light;
    ctx.fillRect(x - 23, top, 25, h);
    ctx.fillStyle = '#22CBBE';
    ctx.fillRect(x - 1, top, 3, h);
    ctx.fillStyle = '#EFFFFF';
    ctx.fillRect(x, top, 1, h);
    for (const y of [top, top + h]) {
      ctx.fillStyle = ink;
      ctx.fillRect(x - 4, y - 2, 9, 5);
      ctx.fillRect(x - 2, y - 4, 5, 9);
      ctx.fillStyle = gold;
      ctx.fillRect(x - 3, y - 1, 7, 3);
      ctx.fillRect(x - 1, y - 3, 3, 7);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    ctx.restore();
  }

  function lift(pixels, ms, hatchX, hatchY, step) {
    // Cells leave in column order. An upward tangent at release softens
    // the change from readable text to narrow streams entering the hatch.
    for (const p of pixels) {
      const age = ms - T.lift - p.delay;
      if (age < 0) break;
      if (age >= T.flight) continue;
      const t = clamp((age - p.phase * 60) / (T.flight - p.phase * 60));
      const spread = 4 * t * (1 - t);
      const pull = t * (0.58 + 0.42 * t);
      const x = p.x + (hatchX - p.x) * pull +
        spread * (Math.sin(t * 7 + p.lane * 5) * 12 + (p.phase - 0.5) * 10);
      const y = p.y + (hatchY - p.y) * t - spread * (p.phase * 8 + 1);
      const size = Math.max(1, Math.round(step * (1 - 0.64 * pull)));
      ctx.globalAlpha = 0.6 * (1 - t);
      ctx.fillStyle = ink;
      ctx.fillRect(snap(x), snap(y) + 1, size, size);
      ctx.globalAlpha = 1 - 0.25 * t;
      ctx.fillStyle = t < 0.24 ? p.color : p.phase < 0.08 ? gold : p.phase < 0.55 ? mint : '#DBFFFF';
      ctx.fillRect(snap(x), snap(y), size, size);
    }
    ctx.globalAlpha = 1;
  }

  window.__startUfo = async function ({ scene, imageDataUrl }) {
    const startAt = performance.now();
    canvas.width = Math.round(scene.width * dpr);
    canvas.height = Math.round(scene.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    let image = null;
    if (imageDataUrl) {
      image = new Image();
      image.src = imageDataUrl;
      try { await image.decode(); } catch { image = null; }
    }
    const source = buildSource(scene, image);
    const { w, h, step } = source;
    const left = Math.round(Math.max(24, Math.min(scene.width - w - 24, scene.targetX - w / 2)));
    const top = Math.round(scene.targetY - h / 2);
    const center = left + w / 2;
    const hoverY = Math.max(46, top - 90);
    const pixels = makePixels(source, left, top);

    function frame(now) {
      const ms = now - startAt;
      ctx.clearRect(0, 0, scene.width, scene.height);
      if (ms >= T.end) return;
      const depart = clamp((ms - T.depart) / (T.end - T.depart));
      const travel = Math.pow(1 - clamp(ms / T.arrive), 3) + depart ** 3;
      const arc = 4 * travel * (1 - travel);
      const x = snap(center + (scene.taskbarX - center) * travel + arc * (depart ? -42 : 42));
      const y = snap(hoverY + (scene.taskbarY - hoverY) * travel +
        (1 - travel) * (2 * Math.sin(ms / 170) - 7 * Math.sin(depart * Math.PI)));
      const hatch = y + 19;
      const lock = ramp(ms, T.lock, 215);
      const scan = ramp(ms, T.scan, T.scanEnd - T.scan);
      const scanX = snap(left + w * scan);
      const close = ramp(ms, T.lift + T.sweep - 200, T.flight + 230);
      const power = lock * (1 - close);
      const tracking = lock * (1 - ramp(ms, T.scanEnd - 80, 230));
      beam(x, hatch, top + h + 12, center, (w / 2 + 10) * (1 - close), power * 0.65, ms, false);
      beam(x, hatch, top, scanX, 5, tracking, ms, true);

      if (ms < T.lift + T.sweep) {
        const fade = ramp(ms, 275, 205);
        const cut = step * Math.ceil(clamp((ms - T.lift) / T.sweep) * w / step);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(left, top + snap(5 * (1 - fade)));
        if (scan < 1) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(scanX - left, 0, w, h);
          ctx.clip();
          ctx.drawImage(source.original, 0, 0, w, h);
          ctx.restore();
        }
        ctx.beginPath();
        ctx.rect(cut, 0, scanX - left - cut, h);
        ctx.clip();
        ctx.drawImage(source.scanned, 0, 0, w, h);
        ctx.restore();
      }
      if (tracking > 0) drawScan(scanX, top, h, tracking);
      if (ms >= T.lift && ms < collected) lift(pixels, ms, x, hatch, step);
      drawShip(ms, x, y, arc * (depart ? 0.18 : -0.18), power);

      const flash = ramp(ms, collected - 60, 310);
      if (flash > 0 && flash < 1) {
        ctx.globalAlpha = Math.sin(flash * Math.PI);
        for (const direction of [-1, 1]) {
          const sx = snap(x + direction * (31 + 11 * flash));
          const sy = snap(y - 8 - 12 * flash);
          ctx.fillStyle = gold;
          ctx.fillRect(sx - 1, sy - 7, 3, 15);
          ctx.fillRect(sx - 5, sy - 1, 11, 3);
          ctx.fillRect(sx - 3, sy - 3, 7, 7);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(sx - 1, sy - 1, 3, 3);
        }
        ctx.globalAlpha = 1;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };
})();
</script>
</body>
</html>`
