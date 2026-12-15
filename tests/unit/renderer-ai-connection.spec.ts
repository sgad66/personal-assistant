// @vitest-environment jsdom
/// <reference path="../../src/renderer/env.d.ts" />
import { afterEach, expect, it, vi } from 'vitest'
import { useAiSettingsStore as store } from '@renderer/stores/ai-settings-store'
import { effectiveChannels, emptyShellConfig, migrateLegacyConfig, projectView } from '@shared/ai/access-config'
import { createDraft, keyFor, selectPreset, toConfigInput } from '@shared/ai/draft'
import { inputHintOf } from '@shared/ai/capability-gate'
import { findPreset, getPresetCatalog } from '@shared/ai/preset-catalog'

const catalog = getPresetCatalog()
const viewOptions = { catalog, contractVersion: 2 }
const success = { channel: 'text', resultStatus: 'success', durationMs: 12 }
const getState = store.getState

function setup() {
  const view = projectView(emptyShellConfig(1), viewOptions)
  const testConnection = vi.fn().mockResolvedValue(success)
  vi.stubGlobal('pa', { app: { testConnection } })
  store.setState({ view, draft: createDraft(view) })
  return testConnection
}

afterEach(() => {
  store.setState(store.getInitialState(), true)
  vi.unstubAllGlobals()
})

it('忽略已被替换的测试结果，不会覆盖新请求的进度', async () => {
  const testConnection = setup()
  const { pickPreset, setKey, test, overrideBinding } = getState()
  pickPreset('text', 'deepseek')
  setKey('deepseek', 'first')
  let finishOld!: (value: unknown) => void
  let finishNew!: (value: unknown) => void
  testConnection.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve }))
  const old = test('text')
  overrideBinding('text', { model: 'changed' })
  const next = test('text')
  finishOld(success)
  await old
  expect(getState().testing.text).toBe(true)
  expect(getState().testResults.text).toBeUndefined()
  finishNew({ ...success, durationMs: 35 })
  await next
  expect(getState().testResults.text?.durationMs).toBe(35)
})

it('共享密钥替换使关联测试失效，切换其他厂商不发送未选用密钥，退出清空明文', async () => {
  setup()
  const { pickPreset, setKey, test, dismiss } = getState()
  pickPreset('text', 'openai')
  pickPreset('vision', 'openai')
  setKey('openai', ' first ')
  await test('text')
  await test('vision')
  expect(getState().testResults.text).toEqual(success)
  expect(getState().testResults.vision).toEqual(success)
  setKey('openai', 'second')
  expect(getState().testResults).toEqual({})
  pickPreset('text', 'anthropic')
  pickPreset('vision', 'qwen')
  expect(toConfigInput(getState().draft!).keyOps).toHaveLength(0)
  pickPreset('text', 'openai')
  expect(toConfigInput(getState().draft!).keyOps).toMatchObject([{ secret: 'second' }])
  dismiss()
  expect(getState().draft).toBeUndefined()
  expect(getState().testResults).toEqual({})
})

it('本地文字和启用沙盒的图片渠道不误标为云端，全局状态不附带密钥或模型信息', () => {
  const view = projectView(emptyShellConfig(1), viewOptions)
  const channels = { ...view.channels, vision: { ...view.channels.vision, mode: 'ai' as const,
    presetId: 'qwen' as const, endpoint: 'https://example.com/v1', availability: 'missing_key' as const } }
  const { aiBindings, aiChannelStates } = effectiveChannels({ channels })
  expect(aiBindings.text.endpoint).toBe('local')
  expect(aiBindings.vision).toEqual({ presetId: 'qwen', endpoint: 'local' })
  expect(inputHintOf('custom', aiChannelStates, aiBindings)).toContain('本地规则')
  expect(aiChannelStates.vision).toBe('available')
  expect(effectiveChannels({ channels, privacySandbox: false }).aiChannelStates.vision).toBe('missing_key')
})

it('旧 v2 自定义服务保留独立地址和模型，无法确定来源时不复用旧密钥', () => {
  const shell = emptyShellConfig(1)
  const text = { ...shell.channels.text, mode: 'ai', endpoint: 'https://example.com/api/v3', model: 'my-model' }
  const key = { presetId: 'custom', sealed: 'fixture', keyMask: '••••1234', vault: 'plain', updatedAt: 1 }
  const old = { ...shell, channels: { ...shell.channels, text }, keys: [key] }
  const config = migrateLegacyConfig(old, 2, catalog).config
  const draft = createDraft(projectView({ ...config, channels: shell.channels }, viewOptions))
  const restored = selectPreset(draft, 'text', 'custom', catalog)
  expect(restored.bindings.text).toMatchObject({ endpoint: text.endpoint, model: 'my-model' })
  expect(keyFor(restored, restored.bindings.text)?.hasStoredKey).toBe(true)
  const multiple = { ...old, channels: { ...old.channels, vision: { ...text, endpoint: 'https://other.example.com' } } }
  const ambiguous = createDraft(projectView(migrateLegacyConfig(multiple, 2, catalog).config, viewOptions))
  expect(keyFor(ambiguous, ambiguous.bindings.text)).toBeUndefined()
  expect(keyFor(ambiguous, ambiguous.bindings.vision)).toBeUndefined()
})

it('旧极速版密钥只迁移到对应的火山语音地址', () => {
  const shell = emptyShellConfig(1)
  const speech = findPreset('openspeech')!
  const old = { ...shell, channels: { ...shell.channels,
    asr: { ...shell.channels.asr, mode: 'ai', endpoint: speech.endpoint, model: speech.models.asr } },
    keys: [{ presetId: 'custom', sealed: 'fixture', keyMask: '••••1234', vault: 'plain', updatedAt: 1 }] }
  const config = migrateLegacyConfig(old, 2, catalog).config
  expect(config.keys[0]).toMatchObject({ presetId: 'openspeech', origin: 'https://openspeech.bytedance.com' })
  expect(config.channels.asr).toMatchObject({ presetId: 'openspeech', availability: 'available' })
  const corrupted = migrateLegacyConfig({ ...old, keys: [null] }, 2, catalog)
  expect(corrupted.error?.code).toBe('E_CONFIG_READ_FAIL')
})
