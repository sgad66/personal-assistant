import { findPreset, type AiChannelKind, type PresetId } from './preset-catalog'

// Only the API base belongs in settings. Accept the complete URL commonly copied from examples.
export function apiBaseUrl(raw: string): string | undefined {
  if (typeof raw !== 'string') return
  const value = raw.trim()
  if (!/^https:\/\/[^/]/i.test(value) || /[\s?#\\]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return
    return url.href.replace(/\/+$/, '').replace(/\/(?:chat\/completions|audio\/transcriptions|messages|models)$/i, '')
  } catch {
    return
  }
}

export function apiOrigin(endpoint: string): string {
  const base = apiBaseUrl(endpoint)
  return base ? new URL(base).origin : ''
}

// Old records without an origin can only match the preset's own address. Never infer it
// from a new, untrusted test request.
export function keyId(presetId: PresetId, endpoint?: string): string {
  return presetId + '@' + apiOrigin(endpoint ?? findPreset(presetId)?.endpoint ?? '')
}

export function isOpenSpeech(endpoint: string): boolean {
  return apiOrigin(endpoint) === 'https://openspeech.bytedance.com'
}

export const DEEPSEEK_OFFICIAL_HOSTS: readonly string[] = ['api.deepseek.com']

export interface EndpointGuardInput {
  readonly channel: AiChannelKind
  readonly presetId: PresetId
  readonly endpoint: string
}

export interface EndpointRisk {
  readonly kind: 'custom_official_media'
  readonly channel: AiChannelKind
  readonly host: string
  readonly confirmKey: 'ai.fail.endpointConfirm'
}

export function detectEndpointRisk(input: EndpointGuardInput): EndpointRisk | undefined {
  if (input.presetId !== 'custom') return undefined
  if (input.channel === 'text') return undefined
  let host: string
  try {
    host = new URL(input.endpoint).hostname
  } catch {
    return undefined
  }
  if (!DEEPSEEK_OFFICIAL_HOSTS.includes(host)) return undefined
  return { kind: 'custom_official_media', channel: input.channel, host, confirmKey: 'ai.fail.endpointConfirm' }
}
