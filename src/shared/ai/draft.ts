import type {
  AiAccessConfigInput,
  AiAccessConfigView,
  CapabilityGapConfirmation,
  ChannelBindingInput,
  KeyOp,
  ValidationIssue
} from './access-config'
import { CONFIG_VERSION, validateChannels } from './access-config'
import { apiBaseUrl, apiOrigin, keyId } from './endpoint-guard'
import type { SolutionId } from './solution'
import {
  DEFAULT_TIMEOUT_PREFERENCES,
  effectiveTimeoutPreferences,
  type TimeoutPreferences
} from './timeout-policy'
import {
  AI_CHANNELS,
  defaultModelFor,
  findPreset,
  supportsChannel,
  type AiChannelKind,
  type PresetCatalog,
  type PresetId
} from './preset-catalog'

export const MAX_CONFIRMATIONS = 20

export interface KeyDraft {
  readonly presetId: PresetId
  readonly origin?: string
  readonly storedMask: string
  readonly hasStoredKey: boolean
  readonly secret?: string
  readonly cleared: boolean
}

export interface AiDraft {
  readonly remembered?: Readonly<Record<string, ChannelBindingInput>>
  readonly privacySandbox?: boolean
  readonly expectedVersion: number
  readonly bindings: Readonly<Record<AiChannelKind, ChannelBindingInput>>
  readonly keyDrafts: readonly KeyDraft[]
  readonly touchedChannels: readonly AiChannelKind[]
  readonly advancedChannels: readonly AiChannelKind[]
  readonly solution?: SolutionId
  readonly confirmations?: readonly CapabilityGapConfirmation[]
  readonly timeouts?: TimeoutPreferences
}

function cloneBinding(binding: ChannelBindingInput): ChannelBindingInput {
  return {
    enabled: binding.enabled,
    mode: binding.mode,
    presetId: binding.presetId,
    endpoint: binding.endpoint,
    model: binding.model,
    source: binding.source
  }
}

function uniquePresetIds(view: AiAccessConfigView): PresetId[] {
  const ids: PresetId[] = []
  for (const channel of AI_CHANNELS) {
    const binding = view.channels[channel]
    if (!ids.includes(binding.presetId)) ids.push(binding.presetId)
  }
  if (view.storedKeys) {
    for (const presetId of Object.keys(view.storedKeys) as PresetId[]) {
      if (!ids.includes(presetId)) ids.push(presetId)
    }
  }
  return ids
}

export function createDraft(view: AiAccessConfigView): AiDraft {
  const bindings: Record<AiChannelKind, ChannelBindingInput> = {
    text: cloneBinding(view.channels.text),
    vision: cloneBinding(view.channels.vision),
    asr: cloneBinding(view.channels.asr)
  }
  const remembered: Record<string, ChannelBindingInput> = {}
  const keyDrafts: KeyDraft[] = view.connections?.filter(key => key.origin !== '').map(({ presetId, origin, keyMask, profiles }) => {
    for (const channel of AI_CHANNELS) {
      const profile = profiles?.[channel]
      if (profile && typeof profile.model === 'string' && apiOrigin(profile.endpoint) && keyId(presetId, profile.endpoint) === keyId(presetId, origin)) {
        remembered[channel + ':' + presetId] = { ...profile, enabled: true, mode: 'ai', presetId }
      }
    }
    return { presetId, origin, storedMask: keyMask, hasStoredKey: true, cleared: false }
  }) ?? uniquePresetIds(view).map((presetId) => {
    const channel = AI_CHANNELS.map((kind) => view.channels[kind]).find((item) => item.presetId === presetId)
    const storedMaskFromMap = view.storedKeys?.[presetId]
    const hasStoredKey = (channel?.hasKey ?? false) || storedMaskFromMap !== undefined
    return {
      presetId,
      storedMask: channel?.keyMask || storedMaskFromMap || '',
      hasStoredKey,
      cleared: false
    }
  })
  return {
    expectedVersion: view.version,
    remembered,
    privacySandbox: view.privacySandbox !== false,
    bindings,
    keyDrafts,
    touchedChannels: [],
    advancedChannels: [],
    ...(view.solution ? { solution: view.solution } : {}),
    timeouts: effectiveTimeoutPreferences(view.timeouts)
  }
}

export function keyFor(draft: AiDraft, binding: ChannelBindingInput): KeyDraft | undefined {
  return draft.keyDrafts.find(key => keyId(key.presetId, key.origin) === keyId(binding.presetId, binding.endpoint))
}

function ensureKeyDraft(keyDrafts: readonly KeyDraft[], presetId: PresetId, endpoint?: string): KeyDraft[] {
  if (keyDrafts.some(key => keyId(key.presetId, key.origin) === keyId(presetId, endpoint))) return keyDrafts.slice()
  return [
    ...keyDrafts,
    { presetId, origin: endpoint ? apiOrigin(endpoint) : undefined, storedMask: '', hasStoredKey: false, cleared: false }
  ]
}

function remember(draft: AiDraft, channel: AiChannelKind): AiDraft['remembered'] {
  const current = draft.bindings[channel]
  return current.mode === 'ai' && current.enabled
    ? { ...draft.remembered, [channel + ':' + current.presetId]: current }
    : draft.remembered
}

function markTouched(touched: readonly AiChannelKind[], channel: AiChannelKind): AiChannelKind[] {
  return touched.includes(channel) ? touched.slice() : [...touched, channel]
}

export function selectPreset(
  draft: AiDraft,
  channel: AiChannelKind,
  presetId: PresetId,
  catalog: PresetCatalog
): AiDraft {
  const entry = findPreset(presetId, catalog)
  const current = draft.bindings[channel]
  let endpoint = current.endpoint
  let model = current.model
  let source = current.source
  if (entry && presetId !== 'custom' && supportsChannel(entry, channel)) {
    endpoint = entry.endpoint
    model = defaultModelFor(entry, channel) ?? current.model
    source = 'preset_default'
  } else if (presetId === 'custom') {
    source = 'custom_override'
    endpoint = ''
    model = ''
  }
  const remembered = remember(draft, channel)
  const saved = remembered?.[channel + ':' + presetId]
  const next: ChannelBindingInput = { ...current, presetId, endpoint, model, source, ...saved }
  return {
    ...draft,
    remembered,
    bindings: { ...draft.bindings, [channel]: next },
    keyDrafts: draft.keyDrafts,
    touchedChannels: markTouched(draft.touchedChannels, channel)
  }
}

export function setChannelEnabledWithCatalog(
  draft: AiDraft,
  channel: AiChannelKind,
  enabled: boolean,
  catalog: PresetCatalog
): AiDraft {
  const current = draft.bindings[channel]
  let next: ChannelBindingInput = { ...current, enabled }
  if (enabled && (!current.endpoint.trim() || !current.model.trim())) {
    const entry = findPreset(current.presetId, catalog)
    if (entry && current.presetId !== 'custom') {
      next = {
        ...next,
        endpoint: current.endpoint.trim() || entry.endpoint,
        model: current.model.trim() || defaultModelFor(entry, channel) || ''
      }
    }
  }
  return {
    ...draft,
    bindings: { ...draft.bindings, [channel]: next },
    touchedChannels: markTouched(draft.touchedChannels, channel)
  }
}

export function setChannelEnabled(draft: AiDraft, channel: AiChannelKind, enabled: boolean): AiDraft {
  return setChannelEnabledWithCatalog(draft, channel, enabled, EMPTY_CATALOG)
}

const EMPTY_CATALOG: PresetCatalog = Object.freeze({
  catalogVersion: 1,
  entries: [],
  recommendedPresetId: 'custom' as PresetId
})

export function setChannelMode(draft: AiDraft, channel: AiChannelKind, mode: 'ai' | 'local'): AiDraft {
  const current = draft.bindings[channel]
  if (channel === 'text') {
    return {
      ...draft,
      remembered: remember(draft, channel),
      bindings: {
        ...draft.bindings,
        [channel]: mode === 'local'
          ? { ...current, mode, enabled: true, endpoint: 'local', model: 'local' }
          : { ...current, mode }
      },
      touchedChannels: markTouched(draft.touchedChannels, channel)
    }
  }
  const nextBinding: ChannelBindingInput =
    mode === 'local'
      ? {
          ...current,
          mode: 'local',
          enabled: true,
          endpoint: 'local',
          model: channel === 'vision' ? 'PP-OCRv4' : 'SenseVoiceSmall'
        }
      : {
          ...current,
          mode: 'ai',
          enabled: true
        }
  return {
    ...draft,
    remembered: remember(draft, channel),
    bindings: {
      ...draft.bindings,
      [channel]: nextBinding
    },
    touchedChannels: markTouched(draft.touchedChannels, channel)
  }
}

export function setAdvancedOverride(
  draft: AiDraft,
  channel: AiChannelKind,
  patch: Partial<Pick<ChannelBindingInput, 'endpoint' | 'model'>>
): AiDraft {
  const current = draft.bindings[channel]
  const endpoint = patch.endpoint ?? current.endpoint
  const model = patch.model ?? current.model
  const preset = findPreset(current.presetId)
  const isDefault = preset && current.presetId !== 'custom' && endpoint === preset.endpoint && model === preset.models[channel]
  return {
    ...draft,
    bindings: {
      ...draft.bindings,
      [channel]: {
        ...current,
        endpoint,
        model,
        source: isDefault ? 'preset_default' : 'custom_override'
      }
    },
    touchedChannels: markTouched(draft.touchedChannels, channel),
    advancedChannels: markTouched(draft.advancedChannels, channel)
  }
}

export function stageKey(draft: AiDraft, presetId: PresetId, secret: string, endpoint?: string): AiDraft {
  const keyDrafts = ensureKeyDraft(draft.keyDrafts, presetId, endpoint).map((item) =>
    keyId(item.presetId, item.origin) === keyId(presetId, endpoint)
      ? { ...item, secret: secret.trim() || undefined, cleared: false }
      : item
  )
  return { ...draft, keyDrafts }
}

export function clearKey(draft: AiDraft, presetId: PresetId, endpoint?: string): AiDraft {
  const keyDrafts = ensureKeyDraft(draft.keyDrafts, presetId, endpoint).map((item) =>
    keyId(item.presetId, item.origin) === keyId(presetId, endpoint)
      ? { ...item, secret: undefined, cleared: true }
      : item
  )
  return { ...draft, keyDrafts }
}

export function recommendedDraft(catalog: PresetCatalog, previous: AiDraft): AiDraft {
  const groq = findPreset('groq', catalog)
  const build = (channel: AiChannelKind): ChannelBindingInput => ({
    enabled: true,
    mode: 'ai',
    presetId: 'groq',
    endpoint: groq?.endpoint ?? '',
    model: groq ? (defaultModelFor(groq, channel) ?? '') : '',
    source: 'preset_default'
  })
  const keyDrafts = previous.keyDrafts.map((item) =>
    item.presetId === 'groq'
      ? { ...item, secret: undefined, cleared: false }
      : item
  )
  return {
    expectedVersion: previous.expectedVersion,
    bindings: {
      text: build('text'),
      vision: build('vision'),
      asr: build('asr')
    },
    keyDrafts: ensureKeyDraft(keyDrafts, 'groq'),
    touchedChannels: ['text', 'vision', 'asr'],
    advancedChannels: [],
    solution: 'groq_free',
    timeouts: effectiveTimeoutPreferences(previous.timeouts),
    privacySandbox: previous.privacySandbox,
    ...(previous.confirmations ? { confirmations: previous.confirmations } : {})
  }
}

export function resetToCustom(draft: AiDraft): AiDraft {
  const empty = (channel: AiChannelKind): ChannelBindingInput => ({
    enabled: false,
    mode: channel === 'text' ? 'local' : 'ai',
    presetId: 'custom',
    endpoint: '',
    model: '',
    source: 'custom_override'
  })
  return {
    expectedVersion: draft.expectedVersion,
    bindings: { text: empty('text'), vision: empty('vision'), asr: empty('asr') },
    keyDrafts: draft.keyDrafts.map((item) => ({ ...item, secret: undefined, cleared: true })),
    touchedChannels: ['text', 'vision', 'asr'],
    advancedChannels: [],
    timeouts: effectiveTimeoutPreferences(draft.timeouts)
  }
}

export function hasDraftKey(draft: AiDraft, presetId: PresetId, endpoint?: string): boolean {
  const item = draft.keyDrafts.find(entry => keyId(entry.presetId, entry.origin) === keyId(presetId, endpoint))
  if (!item) return false
  if (item.cleared) return false
  if (item.secret !== undefined && item.secret.length > 0) return true
  return item.hasStoredKey
}

export function validateDraft(draft: AiDraft, catalog: PresetCatalog): readonly ValidationIssue[] {
  return validateChannels(toConfigInput(draft), catalog, (presetId, endpoint) => hasDraftKey(draft, presetId, endpoint))
}

export function toConfigInput(draft: AiDraft): AiAccessConfigInput {
  const keyOps: KeyOp[] = []
  const channels = {} as Record<AiChannelKind, ChannelBindingInput>
  for (const channel of AI_CHANNELS) {
    const binding = draft.bindings[channel]
    channels[channel] = { ...binding, endpoint: apiBaseUrl(binding.endpoint) ?? binding.endpoint.trim(), model: binding.model.trim() }
  }
  for (const item of draft.keyDrafts) {
    const target = { presetId: item.presetId, origin: item.origin }
    if (item.cleared) keyOps.push({ op: 'clear', ...target })
    else if (item.secret && AI_CHANNELS.some(channel => {
      const binding = channels[channel]
      return binding.enabled && binding.mode === 'ai' && keyFor(draft, binding) === item
    })) keyOps.push({ op: 'set', ...target, secret: item.secret })
  }
  return {
    expectedVersion: draft.expectedVersion,
    channels,
    privacySandbox: draft.privacySandbox !== false,
    keyOps,
    timeouts: effectiveTimeoutPreferences(draft.timeouts),
    ...(draft.solution ? { solution: draft.solution } : {}),
    ...(draft.confirmations ? { confirmations: draft.confirmations } : {})
  }
}

export function setRelaxedTimeout(draft: AiDraft, relaxed: boolean): AiDraft {
  return { ...draft, timeouts: { relaxed } }
}

export function appendConfirmation(draft: AiDraft, confirmation: CapabilityGapConfirmation): AiDraft {
  const list = [...(draft.confirmations ?? []), confirmation]
  return { ...draft, confirmations: list.slice(-MAX_CONFIRMATIONS) }
}

export function isDirty(draft: AiDraft, view: AiAccessConfigView): boolean {
  if ((draft.privacySandbox !== false) !== (view.privacySandbox !== false)) return true
  if (draft.solution !== view.solution) return true
  if ((draft.timeouts?.relaxed ?? false) !== view.timeouts.relaxed) return true
  for (const channel of AI_CHANNELS) {
    const a = draft.bindings[channel]
    const b = view.channels[channel]
    if (
      a.enabled !== b.enabled ||
      a.mode !== b.mode ||
      a.presetId !== b.presetId ||
      a.endpoint !== b.endpoint ||
      a.model !== b.model ||
      a.source !== b.source
    ) {
      return true
    }
  }
  return toConfigInput(draft).keyOps.length > 0
}

export function createBlankDraft(catalog: PresetCatalog): AiDraft {
  const custom = findPreset('custom', catalog)
  const build = (channel: AiChannelKind): ChannelBindingInput => ({
    enabled: false,
    mode: 'ai',
    presetId: 'custom',
    endpoint: custom?.endpoint ?? '',
    model: custom ? (defaultModelFor(custom, channel) ?? '') : '',
    source: 'custom_override'
  })
  return {
    expectedVersion: CONFIG_VERSION,
    bindings: { text: build('text'), vision: build('vision'), asr: build('asr') },
    keyDrafts: [{ presetId: 'custom', storedMask: '', hasStoredKey: false, cleared: false }],
    touchedChannels: [],
    advancedChannels: [],
    timeouts: DEFAULT_TIMEOUT_PREFERENCES
  }
}
