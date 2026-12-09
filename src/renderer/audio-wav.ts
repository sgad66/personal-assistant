export const TARGET_WAV_SAMPLE_RATE = 16_000

/**
 * 将单声道 [-1, 1] 浮点采样编码为 16-bit PCM RIFF/WAVE 字节缓冲区，
 * 以便火山方舟 / 火山语音极速版直接稳定识别。
 */
export function encodePcm16Wav(samples: Float32Array, sampleRate = TARGET_WAV_SAMPLE_RATE): ArrayBuffer {
  const safeRate = Math.max(8_000, Math.round(sampleRate))
  const dataLength = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataLength)
  const view = new DataView(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataLength, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, safeRate, true)
  view.setUint32(28, safeRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataLength, true)

  let offset = 44
  for (let i = 0; i < samples.length; i += 1) {
    const raw = samples[i] ?? 0
    const clamped = Math.max(-1, Math.min(1, raw))
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true)
    offset += 2
  }
  return buffer
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i))
  }
}

interface MinimalAudioBuffer {
  readonly duration: number
  getChannelData(channel: number): Float32Array
}

interface MinimalAudioContext {
  readonly state?: string
  decodeAudioData(audioData: ArrayBuffer): Promise<MinimalAudioBuffer>
  close(): Promise<void>
}

interface MinimalOfflineAudioContext {
  readonly destination: unknown
  createBufferSource(): {
    buffer: MinimalAudioBuffer | null
    connect(destination: unknown): void
    start(when?: number): void
  }
  startRendering(): Promise<MinimalAudioBuffer>
}

interface AudioGlobals {
  readonly AudioContext?: new () => MinimalAudioContext
  readonly webkitAudioContext?: new () => MinimalAudioContext
  readonly OfflineAudioContext?: new (
    numberOfChannels: number,
    length: number,
    sampleRate: number
  ) => MinimalOfflineAudioContext
}

export async function transcodeAudioBlobToWav(
  blob: Blob,
  targetRate = TARGET_WAV_SAMPLE_RATE
): Promise<ArrayBuffer | undefined> {
  const globals = globalThis as unknown as AudioGlobals
  const AudioCtx = globals.AudioContext ?? globals.webkitAudioContext
  const OfflineCtx = globals.OfflineAudioContext
  if (!AudioCtx || !OfflineCtx) return undefined

  let ctx: MinimalAudioContext | undefined
  try {
    const rawBytes = await blob.arrayBuffer()
    ctx = new AudioCtx()
    const decoded = await ctx.decodeAudioData(rawBytes.slice(0))
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate))
    const offline = new OfflineCtx(1, frameCount, targetRate)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start(0)
    const rendered = await offline.startRendering()
    return encodePcm16Wav(rendered.getChannelData(0), targetRate)
  } catch {
    return undefined
  } finally {
    if (ctx && ctx.state !== 'closed') {
      await ctx.close().catch(() => {})
    }
  }
}
