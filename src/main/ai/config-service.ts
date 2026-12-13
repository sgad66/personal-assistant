import type {
  AiConfigChangedNotice,
  AiConfigInput,
  AiConfigLoadOutcome,
  AiConfigSaveOutcome,
  AiConnectionTestRequest,
  AiConnectionTestResult
} from '@shared/ipc-contracts'
import { CONTRACT_VERSION } from '@shared/ipc-contracts'
import {
  CONFIG_VERSION,
  configFromV1Input,
  deriveAvailability,
  deriveStatus,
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
  type ChannelBinding,
  type PresetKeyRecord
} from '@shared/ai/access-config'
import { AI_CHANNELS, findPreset, supportsChannel, type AiChannelKind, type PresetId } from '@shared/ai/preset-catalog'
import type { PresetCatalog } from '@shared/ai/preset-catalog'
import { mapFailure } from '@shared/ai/failure'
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
    const access = resolveAccess(outcome.view ? this.deps.store.current() : this.deps.store.current(), 1, {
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
    const keyMap = new Map(current.keys.map((key) => [key.presetId, key]))
    const pendingSecrets = new Map<PresetId, string>()
    const cleared = new Set<PresetId>()
    for (const op of input.keyOps ?? []) {
      if (op.op === 'set' && op.secret.trim().length > 0) pendingSecrets.set(op.presetId, op.secret.trim())
      if (op.op === 'clear') cleared.add(op.presetId)
    }
    const hasKey = (presetId: PresetId): boolean => {
      if (cleared.has(presetId)) return false
      if (pendingSecrets.has(presetId)) return true
      const record = keyMap.get(presetId)
      if (!record) return false
      return this.deps.vault.open(record) !== undefined
    }

    const issues = validateChannels(input, this.deps.catalog, hasKey)
    if (issues.length > 0) {
      const first = issues[0]
      return {
        ok: false,
        issues,
        error: first
          ? {
              code: first.code,
              messageKey: first.messageKey,
              retryable: false,
              actions: ['open_settings']
            }
          : undefined
      }
    }

    const entries = new Map(this.deps.catalog.entries.map((entry) => [entry.presetId, entry]))
    const nextKeys: PresetKeyRecord[] = current.keys
      .filter((key) => !cleared.has(key.presetId))
      .map((key) => ({ ...key }))
    for (const [presetId, secret] of pendingSecrets) {
      const sealed = this.deps.vault.seal(presetId, secret)
      const record: PresetKeyRecord = {
        presetId,
        keyMask: sealed.masked,
        sealed: sealed.sealed,
        vault: sealed.vault,
        updatedAt: sealed.updatedAt
      }
      const index = nextKeys.findIndex((key) => key.presetId === presetId)
      if (index >= 0) nextKeys[index] = record
      else nextKeys.push(record)
    }

    const channels = {} as Record<AiChannelKind, ChannelBinding>
    for (const channel of AI_CHANNELS) {
      const binding = input.channels[channel]
      const availability: ChannelAvailability = deriveAvailability(
        { ...binding, channel },
        entries.get(binding.presetId),
        hasKey(binding.presetId),
        entries
      )
      channels[channel] = { ...binding, channel, availability }
    }
    const status: AccessStatus = deriveStatus(input.channels, entries, hasKey)
    const timeoutPrefs = input.timeouts !== undefined
      ? { relaxed: input.timeouts.relaxed === true }
      : current.timeouts
    const next: AiAccessConfig = {
      version: CONFIG_VERSION,
      channels,
      keys: nextKeys,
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
    this.deps.emit({
      revision: this.deps.registry.current().revision,
      privacySandbox: next.privacySandbox !== false,
      status,
      channelStates: this.channelStatesOf(this.project(next))
    })
    this.warnings = []
    return { ok: true, view: this.project(next) }
  }

  async testConnection(request: AiConnectionTestRequest): Promise<AiConnectionTestResult> {
    const started = this.deps.clock()
    const channel = request.channel
    const binding = request.binding
    if (binding.mode === 'local') {
      return { channel, resultStatus: 'success', durationMs: 0 }
    }
    if (!binding.endpoint.startsWith('https://')) {
      return {
        channel,
        resultStatus: 'failure',
        error: { code: 'E_AI_ENDPOINT_INVALID', messageKey: messageKeyOf('E_AI_ENDPOINT_INVALID'), retryable: false },
        durationMs: this.deps.clock() - started
      }
    }
    const entry = findPreset(binding.presetId, this.deps.catalog)
    if (entry && binding.presetId !== 'custom' && !supportsChannel(entry, channel)) {
      const code = channel === 'asr' ? 'E_ASR_UNSUPPORTED' : 'E_OCR_UNSUPPORTED'
      return {
        channel,
        resultStatus: 'failure',
        error: { code, messageKey: messageKeyOf(code), retryable: false },
        durationMs: this.deps.clock() - started
      }
    }
    if (!binding.enabled) {
      return {
        channel,
        resultStatus: 'failure',
        error: { code: 'E_AI_CHANNEL_DISABLED', messageKey: messageKeyOf('E_AI_CHANNEL_DISABLED'), retryable: false },
        durationMs: this.deps.clock() - started
      }
    }
    if (channel === 'text' && binding.presetId === 'deepseek' && !binding.model.trim()) {
      return {
        channel,
        resultStatus: 'failure',
        error: {
          code: 'E_VALIDATION_FAILED',
          messageKey: messageKeyOf('E_VALIDATION_FAILED'),
          retryable: false
        },
        durationMs: this.deps.clock() - started
      }
    }
    const stored = this.deps.store.current().keys.find((key) => key.presetId === binding.presetId)
    const hasKey =
      (request.secret !== undefined && request.secret.trim().length > 0) ||
      (stored !== undefined && this.deps.vault.open(stored) !== undefined)
    if (!hasKey) {
      return {
        channel,
        resultStatus: 'failure',
        error: mapFailure({ failureClass: 'not_configured' }, channel),
        durationMs: this.deps.clock() - started
      }
    }
    return { channel, resultStatus: 'success', durationMs: this.deps.clock() - started }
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
    return this.channelStatesOf(this.currentView())
  }

  currentStatus(): AccessStatus {
    return this.deps.store.current().status
  }

  private channelStatesOf(view: AiAccessConfigView): Readonly<Record<AiChannelKind, ChannelAvailability>> {
    return {
      text: view.channels.text.availability,
      vision: view.channels.vision.availability,
      asr: view.channels.asr.availability
    }
  }

  private project(config: AiAccessConfig): AiAccessConfigView {
    const diagnostics = this.deps.diagnostics
    return projectView(config, {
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
    })
  }
}
