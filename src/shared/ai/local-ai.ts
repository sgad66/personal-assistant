export type LocalAiTier = 'lite' | 'vl'

export type LocalVisionMode = 'ocr_then_lite' | 'auto_vl' | 'always_vl'

export interface LocalAiSettings {
  readonly enabled: boolean
  readonly visionMode: LocalVisionMode
  readonly idleUnloadMinutes: number
  readonly maxImageEdgePx: number
  readonly cpuThreadLimit: number
  readonly lowPriority: boolean
}

export interface LocalModelFileSpec {
  readonly fileName: string
  readonly minBytes: number
  readonly approxBytes: number
  readonly urls: readonly string[]
}

export interface LocalModelCatalogEntry {
  readonly tier: LocalAiTier
  readonly modelId: string
  readonly displayName: string
  readonly summary: string
  readonly subDir: string
  readonly approxDiskMb: number
  readonly approxRamMb: number
  readonly files: readonly LocalModelFileSpec[]
}

export type LocalModelDownloadStatus = 'not_installed' | 'downloading' | 'installed' | 'error'

export interface LocalModelState {
  readonly tier: LocalAiTier
  readonly modelId: string
  readonly displayName: string
  readonly summary: string
  readonly approxDiskMb: number
  readonly approxRamMb: number
  readonly status: LocalModelDownloadStatus
  readonly installedBytes: number
  readonly progressPercent: number
  readonly downloadedBytes: number
  readonly totalBytes: number
  readonly stageText?: string
  readonly errorText?: string
}

export type LocalEngineStatus = 'stopped' | 'starting' | 'running' | 'error'

export interface LocalEngineRuntimeState {
  readonly status: LocalEngineStatus
  readonly activeTier: LocalAiTier | null
  readonly runtimeInstalled: boolean
  readonly port?: number
  readonly idleDeadlineAt?: number
  readonly activeRequests: number
  readonly lastError?: string
}

export interface LocalAiHardwareInfo {
  readonly totalMemoryGb: number
  readonly cpuCores: number
  readonly recommendedThreads: number
  readonly vlRecommended: boolean
}

export interface LocalAiStatusView {
  readonly settings: LocalAiSettings
  readonly engine: LocalEngineRuntimeState
  readonly hardware: LocalAiHardwareInfo
  readonly modelsDir: string
  readonly models: readonly LocalModelState[]
}

export const DEFAULT_LOCAL_AI_SETTINGS: LocalAiSettings = {
  enabled: true,
  visionMode: 'ocr_then_lite',
  idleUnloadMinutes: 4,
  maxImageEdgePx: 896,
  cpuThreadLimit: 0,
  lowPriority: true
}

export const LOCAL_AI_CATALOG: Readonly<Record<LocalAiTier, LocalModelCatalogEntry>> = {
  lite: {
    tier: 'lite',
    modelId: 'qwen2.5-1.5b',
    displayName: 'Qwen2.5-1.5B-Instruct（轻量档）',
    summary: '默认推荐：中英文对话、问答、日程与 OCR/语音文本整理，约 1.1 GB 磁盘 / 1.5 GB 内存',
    subDir: 'llm/qwen2.5-1.5b',
    approxDiskMb: 1120,
    approxRamMb: 1500,
    files: [
      {
        fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
        minBytes: 500 * 1024 * 1024,
        approxBytes: 1120 * 1024 * 1024,
        urls: [
          'https://www.modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf',
          'https://www.modelscope.cn/models/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
          'https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
          'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf'
        ]
      }
    ]
  },
  vl: {
    tier: 'vl',
    modelId: 'qwen2.5-vl-3b',
    displayName: 'Qwen2.5-VL-3B-Instruct（深度识图档）',
    summary: '可选增强：看懂无字照片与复杂图表（含视觉投影），约 2.6 GB 磁盘 / 3.5 GB 内存',
    subDir: 'llm/qwen2.5-vl-3b',
    approxDiskMb: 2650,
    approxRamMb: 3500,
    files: [
      {
        fileName: 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
        minBytes: 900 * 1024 * 1024,
        approxBytes: 1930 * 1024 * 1024,
        urls: [
          'https://www.modelscope.cn/models/unsloth/Qwen2.5-VL-3B-Instruct-GGUF/resolve/master/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
          'https://www.modelscope.cn/models/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/master/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
          'https://hf-mirror.com/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
          'https://hf-mirror.com/unsloth/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
          'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf'
        ]
      },
      {
        fileName: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        minBytes: 200 * 1024 * 1024,
        approxBytes: 720 * 1024 * 1024,
        urls: [
          'https://www.modelscope.cn/models/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/master/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
          'https://www.modelscope.cn/models/unsloth/Qwen2.5-VL-3B-Instruct-GGUF/resolve/master/mmproj-F16.gguf',
          'https://hf-mirror.com/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
          'https://hf-mirror.com/unsloth/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/mmproj-F16.gguf',
          'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf'
        ]
      }
    ]
  }
}

export function recommendedCpuThreads(cores: number): number {
  const safeCores = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 4
  return Math.max(2, Math.floor(safeCores / 2))
}

export function normalizeLocalAiSettings(raw: unknown): LocalAiSettings {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const visionMode: LocalVisionMode =
    rec.visionMode === 'auto_vl' || rec.visionMode === 'always_vl' ? rec.visionMode : 'ocr_then_lite'
  const rawIdle = typeof rec.idleUnloadMinutes === 'number' ? rec.idleUnloadMinutes : DEFAULT_LOCAL_AI_SETTINGS.idleUnloadMinutes
  const idleUnloadMinutes = Math.max(3, Math.min(5, Math.round(rawIdle)))
  const rawEdge = typeof rec.maxImageEdgePx === 'number' ? rec.maxImageEdgePx : DEFAULT_LOCAL_AI_SETTINGS.maxImageEdgePx
  const maxImageEdgePx = Math.max(768, Math.min(1024, Math.round(rawEdge)))
  const rawThreads = typeof rec.cpuThreadLimit === 'number' ? rec.cpuThreadLimit : 0
  const cpuThreadLimit = Number.isFinite(rawThreads) && rawThreads > 0 ? Math.min(32, Math.max(1, Math.round(rawThreads))) : 0

  return {
    enabled: rec.enabled !== false,
    visionMode,
    idleUnloadMinutes,
    maxImageEdgePx,
    cpuThreadLimit,
    lowPriority: rec.lowPriority !== false
  }
}

export function computeImageResizeTarget(
  width: number,
  height: number,
  maxEdgePx: number
): { readonly resized: boolean; readonly width: number; readonly height: number } {
  const safeW = Math.max(1, Math.round(width))
  const safeH = Math.max(1, Math.round(height))
  const cap = Math.max(256, Math.round(maxEdgePx))
  const longEdge = Math.max(safeW, safeH)
  if (longEdge <= cap) {
    return { resized: false, width: safeW, height: safeH }
  }
  const scale = cap / longEdge
  return {
    resized: true,
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale))
  }
}
