// Nebula desktop capture. The optional desktop lens sits behind the text and disk.
import { BLACK_HOLE_DISK_SCRIPT } from './blackhole-disk'
import { BLACK_HOLE_LENS_SCRIPT } from './blackhole-lens'

export const NEBULA_OVERLAY_DURATION_MS = 3450

export const NEBULA_OVERLAY_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    pointer-events: none;
    user-select: none;
  }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script>
(function () {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const TAU = Math.PI * 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));
  function smooth(a, b, x) {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }

  ${BLACK_HOLE_LENS_SCRIPT}
  ${BLACK_HOLE_DISK_SCRIPT}

  function buildSource(scene, img, dpr) {
    const source = document.createElement('canvas');
    const g = source.getContext('2d');
    const font = '500 20px "HarmonyOS Sans SC", "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';
    const lines = scene.previewLines.length ? scene.previewLines : ['已捕获内容'];
    g.font = font;
    const width = Math.max(56, ...lines.map(line => Math.ceil(g.measureText(line).width)));
    const aspect = img ? img.naturalWidth / img.naturalHeight : 1;
    const w = img ? Math.round(Math.min(194, 116 * aspect)) + 12 : width + 24;
    const h = img ? Math.round(Math.min(116, 194 / aspect)) + 12 : lines.length * 29 + 20;
    source.width = Math.round(w * dpr);
    source.height = Math.round(h * dpr);
    g.scale(dpr, dpr);
    g.shadowColor = 'rgba(4, 6, 12, 0.8)';
    g.shadowBlur = 6 * dpr;
    g.shadowOffsetY = dpr;
    if (img) {
      g.beginPath();
      g.roundRect(6, 6, w - 12, h - 12, 5);
      g.fillStyle = '#161820';
      g.fill();
      g.clip();
      g.drawImage(img, 6, 6, w - 12, h - 12);
    } else {
      g.font = font;
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(10, 12, 18, 0.86)';
      g.lineWidth = 2.6;
      g.fillStyle = '#fffaf4';
      lines.forEach((line, i) => {
        const y = 24 + i * 29;
        g.strokeText(line, w / 2, y);
        g.fillText(line, w / 2, y);
      });
    }
    const heated = document.createElement('canvas');
    heated.width = source.width;
    heated.height = source.height;
    const tint = heated.getContext('2d');
    tint.drawImage(source, 0, 0);
    tint.globalCompositeOperation = 'source-atop';
    tint.fillStyle = '#ffbb80';
    tint.fillRect(0, 0, source.width, source.height);
    return { source, heated, w, h };
  }

  window.__prepareBlackHole = async function ({scene, imageDataUrl}) {
    const W = scene.width, H = scene.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let img = null;
    if (scene.isImage && imageDataUrl) {
      img = new Image();
      img.src = imageDataUrl;
      try { await img.decode(); } catch { img = null; }
    }

    const { source, heated, w, h } = buildSource(scene, img, dpr);
    // Reserve space for both the preview and the disk, even on a narrow screen.
    const radius = Math.min(43, 31 + h * 0.1);
    const fit = Math.min(1, (W - 24) / (w + 8.2 * radius));
    const R = radius * fit;
    const width = w * fit, height = h * fit;
    const side = scene.targetX + width / 2 + 8.2 * R <= W - 12 || scene.targetX <= W / 2 ? 1 : -1;
    const margin = width / 2 + 12;
    const cx = Math.max(margin + (side < 0 ? 8.2 * R : 0),
      Math.min(W - margin - (side > 0 ? 8.2 * R : 0), scene.targetX));
    const cy = scene.targetY;
    const hx = Math.round(cx + side * (width / 2 + 4 * R));
    const hy = cy - 3;
    const distance = side * (hx - cx);
    const lens = { x: hx, y: hy, radius: Math.round(R * 6.4) };
    const drawDisk = createDisk(R, dpr);

    // Inverse-map physical screen columns to the original preview. Adjacent
    // columns share the same flow field, so stretching cannot tear the glyphs.
    function drawInfall(t) {
      const pull = smooth(720, 2630, t);
      if (pull >= 1) return;
      ctx.save();
      const alpha = smooth(0, 300, t);
      ctx.globalAlpha = alpha;
      if (pull === 0) {
        ctx.drawImage(source, cx - width / 2, cy - height / 2, width, height);
      } else {
        const near = distance - width / 2, far = near + width;
        const soft = R * 1.35;
        const fall = pull * (Math.pow(far + soft, 2) - soft * soft);
        const outer = Math.sqrt(Math.max(0, Math.pow(far + soft, 2) - fall)) - soft;
        const inner = Math.sqrt(Math.max(0, Math.pow(near + soft, 2) - fall)) - soft;
        ctx.setTransform(1, 0, 0, dpr, 0, 0);
        const at = Math.round(hx * dpr);
        const first = Math.max(0, Math.floor(inner * dpr));
        const last = Math.ceil(outer * dpr);
        for (let i = first; i < last; i++) {
          const d = (i + 0.5) / dpr;
          const original = Math.sqrt((d + soft) * (d + soft) + fall) - soft;
          const u = 0.5 - side * (original - distance) / width;
          const stretch = (d + soft) / (original + soft);
          const bend = (1 - smooth(0.65, 4.8, d / R)) * smooth(0, 0.9 * R, original - d);
          const heat = bend * bend;
          const y = cy - bend * R * (0.65 + 0.42 * smooth(0.4, 1.6, d / R));
          const size = height * stretch * (1 - bend * 0.86);
          const x = side > 0 ? at - i - 1 : at + i;
          const sw = source.width / (width * dpr);
          const sx = u * source.width - sw / 2;
          ctx.globalAlpha = 1 - heat * 0.85;
          ctx.drawImage(source, sx, 0, sw, source.height, x, y - size / 2, 1, size);
          if (heat > 0.01) {
            ctx.globalAlpha = heat;
            ctx.drawImage(heated, sx, 0, sw, heated.height, x, y - size / 2, 1, size);
          }
        }
      }
      ctx.restore();
    }

    window.__startBlackHole = function (patch) {
      let drawLens = null;
      try { drawLens = createLens(lens, patch, dpr, side); } catch { /* The disk also works without WebGL. */ }
      const start = performance.now();
      function frame(now) {
        const t = Math.max(0, now - start);
        const grow = smooth(30, 870, t);
        const fade = smooth(2600, 3280, t);
        const mass = grow * (1 - fade);
        const feed = smooth(1120, 1920, t) * (1 - smooth(2410, 2980, t));
        const r = R * Math.sqrt(mass) * (1 + 0.025 * feed);
        const opacity = smooth(0, 0.38, mass);
        ctx.clearRect(0, 0, W, H);
        if (drawLens) drawLens(now, mass * (0.19 + 0.022 * feed), mass * 0.12);
        if (r > 0) {
          ctx.save();
          ctx.globalAlpha = opacity;
          const shade = ctx.createRadialGradient(hx, hy, r, hx, hy, r * 4.8);
          shade.addColorStop(0, 'rgba(4, 4, 6, 0.98)');
          shade.addColorStop(0.26, 'rgba(10, 8, 10, 0.65)');
          shade.addColorStop(0.6, 'rgba(18, 13, 16, 0.2)');
          shade.addColorStop(1, 'rgba(20, 14, 14, 0)');
          ctx.fillStyle = shade;
          ctx.fillRect(hx - 5 * r, hy - 5 * r, 10 * r, 10 * r);
          ctx.restore();
        }
        drawInfall(t);
        if (r > 0) {
          ctx.save();
          ctx.translate(hx, hy);
          ctx.scale(side, 1);
          ctx.rotate(-0.14);
          ctx.globalAlpha = opacity;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.fillStyle = '#000';
          ctx.fill();
          drawDisk(ctx, r, t, feed);
          ctx.restore();
        }
        if (t < 3280) requestAnimationFrame(frame);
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
