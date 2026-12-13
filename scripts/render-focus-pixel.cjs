// Run manually after npm ci. Supply FFmpeg with libvpx-vp9 on PATH or via
// --ffmpeg <executable>. No native canvas bindings or running app required.
//
// Rebuild all eleven tiles in place:
// node scripts/render-focus-pixel.cjs --out src/renderer/assets/focus/loops/pixel16
// Preview just two activities and their finish clips in another directory:
// node scripts/render-focus-pixel.cjs --out out/pixel-preview cafe studio
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const { pipeline } = require('node:stream/promises')
const { parseArgs } = require('node:util')

const fps = 15
const durations = { library: 18, code: 96, study: 28.8, cafe: 43.2, studio: 18, trail: 18 }

// Bundle the same gesture and sprite functions as the renderer, in memory.
async function loadSprites() {
  const { build } = require('esbuild')
  const result = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/renderer/focus'),
      contents: "export * from './gesture'; export * from './companion'"
    },
    bundle: true, format: 'esm', write: false
  })
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'))
}

// The sprite draws solid, pixel-aligned rectangles from its bottom centre.
// Give each pixel a full 2 × 2 chroma cell to preserve hard colour edges in
// 4:2:0. Unpainted cells stay transparent for the room and lighting layers.
function tile() {
  const rgba = Buffer.alloc(176 * 128 * 4)
  const palette = new Map()
  const brush = {
    fillStyle: '',
    fillRect(x, y, width, height) {
      if (x < -44 || y < -64 || x + width > 44 || y + height > 0) {
        throw new Error('Sprite exceeds the 88 × 64 tile')
      }
      const color = this.fillStyle
      if (!palette.has(color)) palette.set(color, Buffer.from(color.slice(1) + 'ff', 'hex'))
      const pixel = palette.get(color)
      for (let row = 0; row < 2 * height; row++) {
        const offset = ((2 * (y + 64) + row) * 176 + 2 * (x + 44)) * 4
        rgba.fill(pixel, offset, offset + 2 * width * 4)
      }
    }
  }
  return { rgba, brush }
}

async function encode({ ffmpeg, out }, sprites, activity, finish) {
  const { gesture, drawCompanion, pixelSeed, restAfter } = sprites
  const name = activity + (finish ? '-finish' : '') + '.webm'
  const count = Math.round(fps * (finish ? restAfter : durations[activity]))
  function* frames() {
    const { rgba, brush } = tile()
    for (let i = 0; i < count; i++) {
      const time = finish ? 0 : i / fps
      const pose = gesture(activity, time, pixelSeed, finish ? i / fps : 0)
      rgba.fill(0)
      // Keep some writing and colour on the desk. The ambient light and
      // timer progress are composited separately during playback.
      drawCompanion(brush, activity, time, .48, pose)
      yield Buffer.from(rgba)
    }
  }
  const pending = path.join(out, '.' + name + '.' + process.pid + '.tmp')
  const encoder = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-f', 'rawvideo', '-s', '176x128', '-pix_fmt', 'rgba', '-r', String(fps), '-i', 'pipe:0',
    '-an', '-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '4', '-threads', '2',
    '-g', '120', '-pix_fmt', 'yuva420p', '-lossless', '1', '-auto-alt-ref', '0', '-f', 'webm', pending
  ], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true })
  try {
    const [[status]] = await Promise.all([once(encoder, 'close'), pipeline(frames(), encoder.stdin)])
    if (status !== 0) throw new Error('FFmpeg failed for ' + name)
    fs.renameSync(pending, path.join(out, name))
    console.log(name, count, 'frames')
  } finally {
    fs.rmSync(pending, { force: true })
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { out: { type: 'string' }, ffmpeg: { type: 'string', default: 'ffmpeg' }, help: { type: 'boolean' } },
    allowPositionals: true
  })
  const activities = positionals.length ? positionals : Object.keys(durations)
  if (values.help || !values.out || activities.some(name => !Object.hasOwn(durations, name))) {
    console.log('node scripts/render-focus-pixel.cjs --out <directory> [--ffmpeg <executable>] [activity ...]')
    console.log('Activities:', Object.keys(durations).join(', '))
    if (!values.help) process.exitCode = 1
    return
  }
  const sprites = await loadSprites()
  fs.mkdirSync(values.out, { recursive: true })
  for (const activity of activities) {
    await encode(values, sprites, activity, false)
    if (activity !== 'trail') await encode(values, sprites, activity, true)
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
