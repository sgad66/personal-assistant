// This runs in the isolated overlay. A fixed camera lets us trace each ray just
// once, then animate the gas in disk coordinates even on machines without WebGL.
export const BLACK_HOLE_DISK_SCRIPT = `
  function createDisk(radius, dpr) {
    const unit = Math.round(radius * Math.max(1.5, dpr));
    const disk = document.createElement('canvas');
    const w = disk.width = 9 * unit;
    const h = disk.height = 5 * unit;
    const g = disk.getContext('2d');
    const pixels = g.createImageData(w, h);
    const rgba = pixels.data;

    // In units of the shadow radius (3 sqrt(3) M), integrate the Schwarzschild
    // light orbit u = b/r, u'' = -u + 3 M u²/b, starting at the distant camera.
    // Rays with the same impact parameter b share a path up to a rotation.
    const steps = 192;
    const step = Math.PI / steps;
    const stride = steps * 2 + 2;
    const rays = new Float32Array(stride * (5 * steps + 1));
    for (let i = 1; i <= 5 * steps; i++) {
      const b = i / steps;
      let u = 0;
      let velocity = 1;
      for (let j = 1; j < stride; j++) {
        u += step * velocity;
        if (u <= 0) break;
        if (u > 2.598 * b) {
          // Clamp captured rays so interpolation cannot put gas inside the shadow.
          rays.fill(2.598, i * stride + j, (i + 1) * stride);
          break;
        }
        rays[i * stride + j] = u / b;
        velocity += step * u * (u / (Math.sqrt(3) * b) - 1);
      }
    }
    function inverseRadius(b, phi) {
      const i = Math.floor(b), j = Math.floor(phi);
      const k = i * stride + j, m = k + stride;
      const a = rays[k] + (rays[k + 1] - rays[k]) * (phi - j);
      const c = rays[m] + (rays[m + 1] - rays[m]) * (phi - j);
      return a + (c - a) * (b - i);
    }

    // A tile of long, irregular filaments. Different radii advect at different
    // angular speeds, including in the faint, inverted image below the shadow.
    const texture = new Float32Array(256 * 256);
    for (let row = 0; row < 256; row++) {
      const ripple = row * 0.26 + Math.sin(row * 0.55);
      for (let col = 0; col < 256; col++) {
        const a = col * Math.PI / 128;
        const cloud = Math.sin(a * 3 + ripple * 0.37) * Math.cos(a * 2 - row * 0.43);
        const strand = Math.sin(ripple * 2 + Math.sin(a * 4 + row * 0.12) + cloud);
        const grain = Math.sin(row * 2.73 + a * 7 + Math.sin(5 * a + ripple));
        const swell = Math.sin(a * 2 + Math.sin(a * 3) + row * 0.17);
        texture[row * 256 + col] = Math.exp(0.64 * cloud + 0.46 * strand + 0.2 * grain + 0.38 * swell);
      }
    }

    const samples = [];
    const inclination = 0.094;
    for (let py = 0; py < h; py++) {
      const y = (py + 0.5 - h / 2) / unit;
      for (let px = 0; px < w; px++) {
        const x = (px + 0.5 - w / 2) / unit;
        const b = Math.sqrt(x * x + y * y);
        if (b < 0.1 || b > 4.45) continue;
        const phi = Math.atan2(inclination * b, y) / step;
        let inv = inverseRadius(b * steps, phi);
        // The near side occludes the second disk crossing.
        const secondary = inv > 0.87 || inv < 0.24;
        if (secondary) {
          if (b < 1 || y < 0) continue;
          inv = inverseRadius(b * steps, phi + steps);
        }
        if (inv > 0.87 || inv < 0.24) continue;
        const r = 1 / inv;
        const angle = Math.atan2(y / inclination, x) + (secondary ? Math.PI : 0);
        const speed = inv * Math.sqrt(inv);
        const beam = 1 / (1 + 0.45 * x * speed);
        const flux = smooth(1.15, 1.37, r) * (1 - smooth(2.2, 4.15, r))
          * speed * speed * beam * beam * beam * (secondary ? 0.86 : 4.0);
        const row = Math.floor(80 * (r - 1.15));
        samples.push((py * w + px) * 4, row * 256, angle * 128 / Math.PI, speed * 0.12, flux);
      }
    }
    const map = new Float32Array(samples);
    function expose(time, feed) {
      for (let k = 0; k < map.length; k += 5) {
        const i = map[k];
        const row = map[k + 1];
        const a = map[k + 2] - time * map[k + 3];
        const col = Math.floor(a);
        const v = texture[row + (col & 255)];
        const cell = v + (texture[row + ((col + 1) & 255)] - v) * (a - col);
        const light = cell * map[k + 4] * (1 + 0.24 * feed);
        // Compress highlights gradually from copper to warm white.
        rgba[i] = 255;
        rgba[i + 1] = 83 + 172 * light / (light + 0.52);
        rgba[i + 2] = 26 + 229 * light / (light + 1.26);
        rgba[i + 3] = 255 * (1 - 1 / (1 + light * 2.4));
      }
      g.putImageData(pixels, 0, 0);
    }

    // Cache a diffuse exposure for optical bloom instead of blurring every frame.
    expose(0, 0);
    const bloom = document.createElement('canvas');
    bloom.width = w;
    bloom.height = h;
    const bg = bloom.getContext('2d');
    bg.filter = 'blur(' + unit * 0.21 + 'px)';
    bg.drawImage(disk, 0, 0);
    bg.filter = 'blur(' + unit * 0.055 + 'px)';
    bg.globalAlpha = 0.34;
    bg.drawImage(disk, 0, 0);

    return function drawDisk(ctx, r, time, feed) {
      expose(time, feed);
      ctx.drawImage(disk, -4.5 * r, -2.5 * r, 9 * r, 5 * r);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha *= 0.77 + 0.16 * feed;
      ctx.drawImage(bloom, -4.5 * r, -2.5 * r, 9 * r, 5 * r);
    };
  }
`
