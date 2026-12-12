// Desktop capture for 简约暖纸. All motion is sampled from the same elapsed time.
export const CLASSIC_OVERLAY_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body, canvas { margin: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
  canvas { display: block; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script>
(function () {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const family = '"HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif';
  const font = '500 16px ' + family;
  const accent = '#E06D53';
  const pad = 24;
  const lineH = 28;
  const bodyTop = 44;
  const clamp = t => Math.max(0, Math.min(1, t));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);

  function gradient(y, end, a, b) {
    const wash = ctx.createLinearGradient(0, y, 0, end);
    wash.addColorStop(0, a);
    wash.addColorStop(1, b);
    return wash;
  }

  function paper(w, h, radius) {
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, radius);
    ctx.save();
    ctx.shadowColor = 'rgba(40, 27, 16, .20)';
    ctx.shadowOffsetY = 7 * dpr;
    ctx.shadowBlur = 20 * dpr;
    ctx.fillStyle = gradient(0, h, '#FFFEFB', '#F7F3EB');
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(61, 43, 27, .20)';
    ctx.stroke();
    ctx.clip();
  }

  // Same four-point mark as the completion popup, repeated in the seal.
  function mark(x, y, r, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    for (let i = 0; i < 4; i++) {
      ctx.quadraticCurveTo(r * .16, -r * .16, r, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function heading(w) {
    mark(pad + 6, 20, 7.5, accent);
    ctx.textBaseline = 'middle';
    ctx.font = '600 11px ' + family;
    ctx.letterSpacing = '0.7px';
    ctx.fillStyle = '#756C62';
    ctx.fillText('EXCERPT · 素笺摘录', pad + 20, 20.5);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = 'rgba(79, 54, 28, .11)';
    ctx.fillRect(pad, 34, w - pad * 2, 1);

    const x = w - pad - 13;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 13, 0);
    ctx.lineTo(x + 13, 25);
    ctx.lineTo(x + 6.5, 20.5);
    ctx.lineTo(x, 25);
    ctx.closePath();
    ctx.fillStyle = gradient(0, 24, '#C65540', '#ED8769');
    ctx.fill();
  }

  function pencil(x, y, p) {
    const lift = 1 - smooth(clamp(Math.min(p, 1 - p) * 8));
    ctx.save();
    ctx.globalAlpha *= 1 - lift;
    ctx.translate(x, y - 4 * lift);
    ctx.rotate(-.84 + .13 * p - .22 * lift);
    ctx.shadowColor = 'rgba(62, 31, 19, .22)';
    ctx.shadowBlur = 3 * dpr;
    ctx.shadowOffsetY = 2 * dpr;
    ctx.beginPath();
    ctx.roundRect(6, -2.8, 21, 5.6, [0, 1.5, 1.5, 0]);
    ctx.fillStyle = gradient(-3, 3, '#FFB495', '#BE442C');
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#EDC399';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(6, -2.8); ctx.lineTo(6, 2.8);
    ctx.fill();
    ctx.fillStyle = '#A64129';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(2.6, -1.3); ctx.lineTo(2.6, 1.3);
    ctx.fill();
    ctx.fillStyle = gradient(-3, 3, '#FFF3CB', '#9D7048');
    ctx.fillRect(21.5, -2.9, 2.2, 5.8);
    ctx.restore();
  }

  function annotate(line, y, p) {
    const width = line.width;
    const edge = pad + width * p;
    ctx.fillStyle = '#81786F';
    ctx.fillText(line.text, pad, y, width);
    if (p <= 0) return;

    // Reveal ink and a translucent stroke together, without splitting glyphs.
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad - 4, y - lineH / 2, edge - pad + 4 + p * 3, lineH);
    ctx.clip();
    ctx.fillStyle = gradient(y - 5, y + 10, 'rgba(255,190,136,0)', 'rgba(246,144,97,.34)');
    ctx.fillRect(pad - 2, y - 5, width + 5, 15);
    ctx.fillStyle = '#29241F';
    ctx.fillText(line.text, pad, y, width);
    ctx.restore();

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#DF775B';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(pad - 1, y + 10);
    ctx.quadraticCurveTo((pad + edge) / 2, y + 8.5, edge + 1, y + 10);
    ctx.stroke();
    if (p < 1) pencil(edge, y + 10, p);
  }

  function photo(img, w, p) {
    const scale = Math.min((w - 2 * pad) / img.naturalWidth, 100 / img.naturalHeight);
    const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
    ctx.save();
    ctx.translate((w - iw) / 2, bodyTop + (100 - ih) / 2);
    ctx.beginPath();
    ctx.roundRect(0, 0, iw, ih, 6);
    ctx.clip();
    ctx.drawImage(img, 0, 0, iw, ih);
    const y = ih * p;
    ctx.globalAlpha *= Math.min(1, p * 10, (1 - p) * 10);
    ctx.fillStyle = gradient(y - 28, y, 'rgba(255,179,135,0)', 'rgba(255,179,135,.45)');
    ctx.fillRect(0, y - 28, iw, 28);
    ctx.fillStyle = '#FFDBB9';
    ctx.fillRect(0, y - 1, iw, 1.5);
    ctx.restore();
  }

  function envelope(w, h, pocket, flap, seal) {
    const mid = w / 2;
    const side = h * (1 - pocket);
    ctx.strokeStyle = 'rgba(109, 73, 40, .20)';
    ctx.lineWidth = .85;
    ctx.beginPath();
    ctx.moveTo(0, side);
    ctx.lineTo(mid, side + .59 * h * pocket);
    ctx.lineTo(w, side);
    ctx.lineTo(w, h); ctx.lineTo(0, h);
    ctx.fillStyle = gradient(side, h, '#E5D6C1', '#F5EBDA');
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(mid, h * (1 - .52 * pocket));
    ctx.lineTo(w, h);
    ctx.fillStyle = gradient(h * .5, h, '#F0E1CF', '#FFF9EF');
    ctx.fill();
    ctx.stroke();
    if (!flap) return;

    const tip = .61 * h * flap;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(mid - 3, tip - flap);
    ctx.quadraticCurveTo(mid, tip + flap, mid + 3, tip - flap);
    ctx.lineTo(w, 0);
    ctx.fillStyle = gradient(0, tip, '#FFFEFA', '#F4EADB');
    ctx.shadowColor = 'rgba(82, 47, 18, .24)';
    ctx.shadowOffsetY = 2 * dpr;
    ctx.shadowBlur = 4 * dpr;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (!seal) return;

    ctx.translate(mid, tip - 1);
    ctx.scale(seal, seal);
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, 2 * Math.PI);
    ctx.fillStyle = gradient(-7, 7, '#F18A6A', '#B84028');
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 218, 174, .66)';
    ctx.beginPath();
    ctx.arc(0, 0, 5.8, 0, 2 * Math.PI);
    ctx.stroke();
    mark(0, 0, 4.5, '#FFF2DB');
  }

  window.__startClassicExtract = async function ({ scene, imageDataUrl }) {
    canvas.width = Math.round(scene.width * dpr);
    canvas.height = Math.round(scene.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const start = performance.now();
    let img = null;
    if (scene.isImage && imageDataUrl) {
      img = new Image();
      img.src = imageDataUrl;
      try { await img.decode(); } catch { img = null; }
    }

    ctx.font = font;
    const preview = scene.isImage ? ['截图摘录'] : scene.previewLines;
    const lines = (preview?.length ? preview : ['已捕获内容']).map(text => ({
      text, width: Math.min(360, ctx.measureText(text).width)
    }));
    const width = img ? 272 : Math.max(206, Math.ceil(Math.max(...lines.map(l => l.width))) + pad * 2);
    const height = bodyTop + (img ? 100 : lines.length * lineH) + 16;
    const margin = width / 2 + 20;
    const originX = Math.max(margin, Math.min(scene.width - margin, scene.targetX));
    const originY = scene.targetY;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Weight each pass by actual ink length so a short last line doesn't stall.
    const total = lines.reduce((n, l) => n + Math.max(70, l.width), 0);
    let next = 210;
    for (const line of lines) {
      line.start = next;
      line.duration = 920 * Math.max(70, line.width) / total;
      next += line.duration;
    }

    function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, scene.width, scene.height);
      if (t >= 2240) return;
      const phase = (a, b) => smooth(clamp((t - a) / (b - a)));
      const enter = phase(0, 230);
      const fold = reduced ? 0 : phase(1220, 1640);
      const fly = reduced ? 0 : clamp((t - 1760) / 480);
      const arc = Math.sin(fly * Math.PI);
      const dx = scene.taskbarX - originX;
      const tilt = Math.sign(dx || 1);
      const cx = originX + dx * fly * fly + tilt * arc * 38;
      const cy = mix(originY, scene.taskbarY, fly ** 3) - arc * 30 + (reduced ? 0 : (1 - enter) * 10);
      const w = mix(width, 62, fold), h = mix(height, 42, fold);
      const scale = 1 - fly * fly * .54;

      ctx.save();
      ctx.globalAlpha = enter * (1 - phase(reduced ? 1520 : 2120, reduced ? 1770 : 2240));
      ctx.translate(cx, cy);
      ctx.rotate(tilt * (.23 * arc - .05 * fold));
      ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);
      paper(w, h, mix(14, 5, fold));
      if (fold < 1) {
        ctx.save();
        ctx.globalAlpha *= 1 - fold;
        ctx.scale(w / width, h / height);
        heading(width);
        if (img) {
          photo(img, width, reduced ? 1 : phase(210, 1130));
        } else {
          ctx.font = font;
          lines.forEach((line, i) => {
            const p = clamp((t - line.start) / line.duration);
            annotate(line, bodyTop + (i + .5) * lineH, reduced ? 1 : mix(p, smooth(p), .45));
          });
        }
        ctx.restore();
      }
      if (fold > 0) envelope(w, h, phase(1220, 1490), phase(1410, 1620), phase(1580, 1710));
      ctx.restore();
      if (!reduced || t < 1770) requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  };
})();
</script>
</body>
</html>`
