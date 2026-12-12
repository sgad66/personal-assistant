// Only theme code is interpolated here. Clipboard content is passed as data
// when the isolated overlay is ready, never as part of its document.
export function captureOverlayHtml(themeScript: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body, #stage {
    margin: 0; width: 100%; height: 100%; overflow: hidden;
    background: transparent; pointer-events: none; user-select: none;
  }
  #stage { position: absolute; inset: 0; display: block; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script>
(function () {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function prepare(scene, imageDataUrl) {
    canvas.width = Math.round(scene.width * dpr);
    canvas.height = Math.round(scene.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!scene.isImage || !imageDataUrl) return null;
    const img = new Image();
    img.src = imageDataUrl;
    try { await img.decode(); return img; } catch { return null; }
  }

  // Resolve when the last frame clears, so the result popup needn't wait
  // for a fixed timer. Reduced motion shows one readable, still exposure.
  function play(duration, stillTime, draw) {
    const start = performance.now();
    let painted = false;
    return new Promise((resolve, reject) => {
      function frame(now) {
        try {
          const t = Math.max(0, now - start);
          if (t >= (reduced ? 1770 : duration)) {
            ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
            document.body.style.opacity = '0';
            resolve();
            return;
          }
          if (!reduced || !painted) {
            ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
            draw(reduced ? stillTime : t, now);
            painted = true;
          }
          if (reduced) canvas.style.opacity = Math.min(1, t / 230, (1770 - t) / 250);
          requestAnimationFrame(frame);
        } catch (error) {
          reject(error);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  ${themeScript}
})();
</script>
</body>
</html>`
}
