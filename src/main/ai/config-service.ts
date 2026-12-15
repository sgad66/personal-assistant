import type {
  AiConfigChangedNotice,
  AiConfigInput,
  AiConfigLoadOutcome,
  AiConfigSaveOutcome,
  AiConnectionTestRequest,
  AiConnectionTestResult,
  AiModelListResult
} from '@shared/ipc-contracts'
import { CONTRACT_VERSION } from '@shared/ipc-contracts'
import {
  CONFIG_VERSION,
  configFromV1Input,
  deriveAvailability,
  deriveStatus,
  effectiveChannels,
  isV1Input,
  projectView,
  validateChannels,
  type AccessStatus,
  type AiAccessConfig,
  type AiAccessConfigInput,
  type AiAccessConfigView,
  type AiConfigWarning,
  type AiFailureClass,
  type ChannelAvailability,
  type ChannelBinding
} from '@shared/ai/access-config'
import { AI_CHANNELS, findPreset, supportsChannel, type AiChannelKind, type PresetId } from '@shared/ai/preset-catalog'
import type { PresetCatalog } from '@shared/ai/preset-catalog'
import { disabled, invalidEndpoint, mapFailure, notConfigured, unsupported, type AiErrorDto } from '@shared/ai/failure'
import { apiBaseUrl, apiOrigin, keyId } from '@shared/ai/endpoint-guard'
import type { ProviderConfig } from '../providers/types'
import { fetchModelList, probeModel } from './connection-test'
import { messageKeyOf } from '@shared/error-catalog'
import type { Logger } from '../observability/logger'
import type { AiFailureDiagnosticsSink } from '../observability/ai-diagnostics'
import type { VersionedConfigStore } from './config-store'
import type { ICredentialVault } from './credential-vault'
import type { ProviderRegistry } from './provider-registry'
import type { LocalAiManager } from './local-ai-manager'
import { resolveAccess } from './provider-resolver'

export interface AiConfigServiceDeps {
  readonly store: VersionedConfigStore
  readonly vault: ICredentialVault
  readonly catalog: PresetCatalog
  readonly catalogState: 'ok' | 'degraded'
  readonly clock: () => number
  readonly logger: Logger
  readonly registry: ProviderRegistry
  readonly localAi?: LocalAiManager
  readonly emit: (notice: AiConfigChangedNotice) => void
  readonly diagnostics?: AiFailureDiagnosticsSink
}

export class AiConfigService {
  private saveQueue: Promise<void> = Promise.resolve()
  private warnings: readonly AiConfigWarning[] = []

  constructor(private readonly deps: AiConfigServiceDeps) {}

  initialize(): AiConfigLoadOutcome {
    const outcome = this.load()
    const access = resolveAccess(this.deps.store.current(), 1, {
      catalog: this.deps.catalog,
      vault: this.deps.vault,
      logger: this.deps.logger,
      ...(this.deps.localAi ? { localAi: this.deps.localAi } : {})
    })
    this.deps.registry.publish(access)
    return outcome
  }

  load(): AiConfigLoadOutcome {
    const loaded = this.deps.store.read()
    this.warnings = loaded.warnings
    const view = this.project(loaded.config)
    if (loaded.loadError) {
      return {
        ok: false,
        view,
        error: {
          code: 'E_CONFIG_READ_FAIL',
          messageKey: messageKeyOf('E_CONFIG_READ_FAIL'),
          retryable: true,
          failureClass: 'service_error' as AiFailureClass
        }
      }
    }
    return { ok: true, view }
  }

  async save(raw: unknown): Promise<AiConfigSaveOutcome> {
    const next = this.saveQueue.then(() => this.doSave(raw))
    this.saveQueue = next.then(() => undefined, () => undefined)
    return next
  }

  private async doSave(raw: unknown): Promise<AiConfigSaveOutcome> {
    const current = this.deps.store.current()
    const input: AiAccessConfigInput = isV1Input(raw)
      ? configFromV1Input(raw as AiConfigInput)
      : (raw as AiAccessConfigInput)
    const keys = new Map(current.keys.map(key => [keyId(key.presetId, key.origin), key]))
    const pending = new Map<string, { presetId: PresetId; origin: string; secret: string }>()
    for (const op of input.keyOps) {
      if (op.op === 'keep') continue
      // Older callers send one operation per provider. Resolve it only for a unique target.
      const targets = new Set(Object.values(input.channels)
        .filter(b => b.enabled && b.mode === 'ai' && b.presetId === op.presetId)
        .map(b => apiOrigin(b.endpoint)).filter(Boolean))
      const origin = op.origin ?? (targets.size === 1 ? [...targets][0] : apiOrigin(findPreset(op.presetId)?.endpoint ?? ''))
      if (!origin) continue
      const id = keyId(op.presetId, origin)
      if (op.op === 'clear') keys.delete(id)
      else if (op.secret.trim()) pending.set(id, { presetId: op.presetId, origin, secret: op.secret.trim() })
    }
    const hasKey = (presetId: PresetId, endpoint: string): boolean => {
      const id = keyId(presetId, endpoint)
      const record = keys.get(id)
      return pending.has(id) || Boolean(record && this.deps.vault.open(record))
    }
    const issues = validateChannels(input, this.deps.catalog, hasKey)
    if (issues.length) {
      const first = issues[0]!
      return { ok: false, issues, error: { code: first.code, messageKey: first.messageKey, retryable: false, actions: ['open_settings'] } }
    }

    const entries = new Map(this.deps.catalog.entries.map(entry => [entry.presetId, entry]))
    for (const [id, { presetId, origin, secret }] of pending) {
      const sealed = this.deps.vault.seal(presetId, secret)
      keys.set(id, {
        ...keys.get(id), presetId, origin, keyMask: sealed.masked,
        sealed: sealed.sealed, vault: sealed.vault, updatedAt: sealed.updatedAt
      })
    }

    const channels = {} as Record<AiChannelKind, ChannelBinding>
    for (const channel of AI_CHANNELS) {
      const binding = input.channels[channel]
      const { presetId, source } = binding
      const endpoint = apiBaseUrl(binding.endpoint) ?? binding.endpoint.trim()
      const model = binding.model.trim()
      const availability = deriveAvailability(
        { ...binding, channel, endpoint, model }, entries.get(presetId), hasKey(presetId, endpoint), entries
      )
      channels[channel] = { ...binding, channel, endpoint, model, availability }
      const id = keyId(presetId, endpoint)
      const key = keys.get(id)
      if (key && binding.mode === 'ai' && binding.enabled) {
        keys.set(id, { ...key, profiles: { ...key.profiles, [channel]: { endpoint, model, source } } })
      }
    }
    const status = deriveStatus(channels, entries, hasKey)
    const timeoutPrefs = input.timeouts !== undefined
      ? { relaxed: input.timeouts.relaxed === true }
      : current.timeouts
    const next: AiAccessConfig = {
      version: CONFIG_VERSION,
      channels,
      keys: [...keys.values()],
      status,
      lastSavedAt: this.deps.clock(),
      ...(input.solution ? { solution: input.solution } : {}),
      ...(input.confirmations ? { confirmations: input.confirmations.slice(-20) } : {}),
      ...(timeoutPrefs ? { timeouts: timeoutPrefs } : {}),
      privacySandbox: input.privacySandbox ?? current.privacySandbox ?? true,
      ...(current.legacy ? { legacy: current.legacy } : {})
    }

    return this.commit(next)
  }

  // Apply only this preference on the same queue as settings saves. Never round-trip keys or channels.
  async setRelaxedTimeout(relaxed: boolean): Promise<void> {
    const update = this.saveQueue.then(() => {
      const { config, loadError } = this.deps.store.read()
      if (loadError) throw new Error('无法读取模型设置，未应用超时偏好')
      if (relaxed === (config.timeouts?.relaxed ?? false)) return
      const result = this.commit({ ...config, timeouts: { relaxed }, lastSavedAt: this.deps.clock() })
      if (!result.ok) throw new Error('超时偏好保存失败')
    })
    this.saveQueue = update.catch(() => {})
    return update
  }

  private commit(next: AiAccessConfig): AiConfigSaveOutcome {
    const { status } = next
    const committed = this.deps.store.commit(next)
    if (!committed.ok) {
      return {
        ok: false,
        error: {
          code: 'E_CONFIG_WRITE_FAIL',
          messageKey: messageKeyOf('E_CONFIG_WRITE_FAIL'),
          retryable: true,
          failureClass: 'service_error' as AiFailureClass
        }
      }
    }

    const access = resolveAccess(next, this.deps.registry.current().revision + 1, {
      catalog: this.deps.catalog,
      vault: this.deps.vault,
      logger: this.deps.logger,
      ...(this.deps.localAi ? { localAi: this.deps.localAi } : {})
    })
    this.deps.registry.publish(access)
    this.warnings = []
    const view = this.project(next)
    this.deps.emit({
      revision: this.deps.registry.current().revision,
      privacySandbox: next.privacySandbox !== false,
      status,
      channelStates: effectiveChannels(view).aiChannelStates
    })
    return { ok: true, view }
  }

  private connection(request: AiConnectionTestRequest, listing = false): ProviderConfig | AiErrorDto {
    const { binding, channel } = request
    const baseUrl = apiBaseUrl(binding.endpoint)
    if (!baseUrl) return invalidEndpoint()
    const entry = findPreset(binding.presetId, this.deps.catalog)
    if (!entry || !supportsChannel(entry, channel)) {
      return channel === 'text' ? mapFailure({ category: 'modelUnavailable' }, channel) : unsupported(channel)
    }
    if (!binding.enabled || binding.mode !== 'ai') return disabled(channel)
    const model = binding.model.trim()
    if (!listing && !model) {
      return { code: 'E_VALIDATION_FAILED', messageKey: messageKeyOf('E_VALIDATION_FAILED'), retryable: false }
    }
    const id = keyId(binding.presetId, baseUrl)
    const stored = this.deps.store.current().keys.find(key => keyId(key.presetId, key.origin) === id)
    const publicCatalog = listing && binding.presetId === 'openrouter' && baseUrl === entry.endpoint
    const secret = publicCatalog ? '' : request.secret?.trim() ?? (stored && this.deps.vault.open(stored))
    if (!secret && !publicCatalog) return notConfigured(channel)
    return { baseUrl, apiKey: secret ?? '', model, visionModel: model, asrModel: model, presetId: binding.presetId }
  }

  async listModels(request: AiConnectionTestRequest): Promise<AiModelListResult> {
    const config = this.connection(request, true)
    if ('code' in config) return { ok: false, error: config }
    return fetchModelList(config, request.channel)
  }

  async testConnection(request: AiConnectionTestRequest): Promise<AiConnectionTestResult> {
    const started = this.deps.clock()
    const channel = request.channel
    const config = this.connection(request)
    const error = 'code' in config ? config : await probeModel(config, channel, this.deps.store.current().timeouts)
    const durationMs = Math.max(0, this.deps.clock() - started)
    return error ? { channel, durationMs, resultStatus: 'failure', error } : { channel, durationMs, resultStatus: 'success' }
  }

  refreshResolvedAccess(): void {
    const access = resolveAccess(this.deps.store.current(), this.deps.registry.current().revision + 1, {
      catalog: this.deps.catalog,
      vault: this.deps.vault,
      logger: this.deps.logger,
      ...(this.deps.localAi ? { localAi: this.deps.localAi } : {})
    })
    this.deps.registry.publish(access)
  }

  current(): AiAccessConfig {
    return this.deps.store.current()
  }

  currentView(): AiAccessConfigView {
    return this.project(this.deps.store.current())
  }

  currentChannelStates(): Readonly<Record<AiChannelKind, ChannelAvailability>> {
    return effectiveChannels(this.currentView()).aiChannelStates
  }

  currentStatus(): AccessStatus {
    return this.deps.store.current().status
  }

  private project(config: AiAccessConfig): AiAccessConfigView {
    const diagnostics = this.deps.diagnostics
    return { ...projectView(config, {
      contractVersion: CONTRACT_VERSION,
      catalog: this.deps.catalog,
      catalogState: this.deps.catalogState,
      warnings: this.warnings,
      ...(diagnostics
        ? {
            diagnostics: {
              records: diagnostics.list(20).map((record) => ({ ...record })),
              readError: diagnostics.readFailed()
            }
          }
        : {})
    }), keyStorage: this.deps.vault.kind }
  }
}
