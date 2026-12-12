import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS, type SubmitEnvelope } from '@shared/ipc-contracts'
import { errorText } from '@shared/message-catalog'
import { LIMITS } from '@shared/schemas'
import { createAppContext } from '@main/app-context'
import { registerIpcHandlers } from '@main/ipc/handlers'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false }
}))

const sender = { isDestroyed: () => false, send: vi.fn() }
const validationError = errorText('E_VALIDATION_FAILED')

async function invoke(channel: string, input: unknown): Promise<unknown> {
  const registered = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)
  if (!registered) throw new Error(`未注册 IPC 处理器 ${channel}`)
  const listener = registered[1]
  return listener({ sender } as unknown as Parameters<typeof listener>[0], input)
}

describe('媒体路径验证', () => {
  const roots: string[] = []

  function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'pa-media-validation-'))
    roots.push(dir)
    return createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
  }

  afterEach(() => {
    vi.clearAllMocks()
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('IPC 校验组合输入中的所有媒体，并允许灵感库使用已暂存的附件', async () => {
    const ctx = setup()
    registerIpcHandlers(ctx)
    const tempFilePath = join(ctx.tempFiles.directory, 'fixture.webm')
    writeFileSync(tempFilePath, 'fixture')
    const staged = ctx.tempFiles.stageBytes('fixture.png', Buffer.from('fixture'), 'image')
    const submit = vi.spyOn(ctx.conversation, 'submit')
    const drop = vi.spyOn(ctx.mind, 'dropFragment')
    const envelope: SubmitEnvelope = {
      clientMessageId: 'fixture-message',
      modality: 'composite',
      parts: [
        { kind: 'image', tempFilePath: staged, mimeType: 'image/png', byteSize: 7 },
        { kind: 'voice', tempFilePath, durationMs: 1000 }
      ]
    }
    await expect(invoke(IPC_CHANNELS.agentSubmit, envelope)).rejects.toThrow(validationError)
    await expect(invoke(IPC_CHANNELS.mindDropFragment, { tempFilePath, mimeType: 'audio/webm' }))
      .rejects.toThrow(validationError)
    expect(submit).not.toHaveBeenCalled()
    expect(drop).not.toHaveBeenCalled()
    expect(existsSync(tempFilePath)).toBe(true)

    await expect(invoke(IPC_CHANNELS.mindDropFragment, { tempFilePath: staged, mimeType: 'image/png' }))
      .resolves.toMatchObject({ fragment: expect.any(Object) })
    expect(existsSync(staged)).toBe(false)
  })

  it('直接调用服务也会在归档和解析前拒绝未暂存的附件', async () => {
    const ctx = setup()
    const tempFilePath = join(ctx.tempFiles.directory, 'fixture.png')
    writeFileSync(tempFilePath, 'fixture')
    const archive = vi.spyOn(ctx.screenshots, 'saveFromFile')
    const envelope: SubmitEnvelope = {
      clientMessageId: 'fixture-message',
      modality: 'image',
      parts: [{ kind: 'image', tempFilePath, mimeType: 'image/png', byteSize: 7 }]
    }
    const validationFailure = { ok: false, error: { code: 'E_VALIDATION_FAILED' } }
    await expect(ctx.conversation.submit(envelope)).resolves.toMatchObject(validationFailure)
    await expect(ctx.parser.parse(envelope, { referenceTime: ctx.clock(), timeZone: ctx.timeZone }))
      .resolves.toMatchObject(validationFailure)
    await expect(ctx.mind.dropFragment({ tempFilePath, mimeType: 'image/png' })).rejects.toThrow(validationError)
    expect(archive).not.toHaveBeenCalled()
    expect(existsSync(tempFilePath)).toBe(true)
  })

  it('IPC 拒绝超限语音且不会创建暂存文件', async () => {
    const ctx = setup()
    registerIpcHandlers(ctx)
    const voice = { mimeType: 'audio/webm', fileName: 'recording.webm' }
    await expect(invoke(IPC_CHANNELS.stageTempFile, { ...voice, bytes: new ArrayBuffer(LIMITS.voiceBytes + 1) }))
      .rejects.toThrow('输入超出限制')
    expect(ctx.tempFiles.isEmpty()).toBe(true)
    await expect(invoke(IPC_CHANNELS.stageTempFile, { ...voice, bytes: new ArrayBuffer(LIMITS.voiceBytes) }))
      .resolves.toMatchObject({ tempFilePath: expect.any(String) })
    expect(ctx.tempFiles.isEmpty()).toBe(false)
  })

  it('IPC 拒绝无效 AI 入参，并保留有效版本配置和旧版配置契约', async () => {
    const ctx = setup()
    const save = vi.spyOn(ctx, 'saveAiConfig').mockResolvedValue({ ok: true })
    const test = vi.spyOn(ctx, 'testAiConnection').mockResolvedValue({ channel: 'asr', resultStatus: 'success', durationMs: 1 })
    registerIpcHandlers(ctx)
    await expect(invoke(IPC_CHANNELS.aiConfigSet, { channels: {} })).rejects.toThrow('AI 配置参数有误')
    await expect(invoke(IPC_CHANNELS.aiTestConnection, { channel: 'invalid' })).rejects.toThrow('AI 连接测试参数有误')
    expect(save).not.toHaveBeenCalled()
    expect(test).not.toHaveBeenCalled()

    const binding = {
      enabled: true, mode: 'ai', presetId: 'groq', endpoint: 'https://example.com/v1',
      model: 'test-model', source: 'preset_default'
    }
    const config = {
      expectedVersion: 2, channels: { text: binding, vision: binding, asr: binding }, keyOps: [], solution: 'groq_free'
    }
    const legacy = { baseUrl: 'https://example.com/v1', apiKey: '', model: 'm', visionModel: 'm', asrModel: 'm' }
    await invoke(IPC_CHANNELS.aiConfigSet, config)
    await invoke(IPC_CHANNELS.aiConfigSet, legacy)
    expect(save.mock.calls).toEqual([[config], [legacy]])
    const testRequest = { channel: 'asr', binding, secret: 'test-key' }
    await invoke(IPC_CHANNELS.aiTestConnection, testRequest)
    expect(test).toHaveBeenCalledWith(testRequest)
  })

  it('desktop:open-external 透传 opened 并等待系统处理结果', async () => {
    const ctx = setup()
    const url = 'https://example.com/'
    vi.spyOn(ctx.web, 'openUrl')
      .mockResolvedValueOnce({ ok: true, url })
      .mockResolvedValueOnce({ ok: false, url, error: '打开浏览器失败' })
    registerIpcHandlers(ctx)
    await expect(invoke(IPC_CHANNELS.desktopOpenExternal, { url })).resolves.toMatchObject({ opened: true, url })
    await expect(invoke(IPC_CHANNELS.desktopOpenExternal, { url })).resolves.toEqual({
      opened: false, url, error: '打开浏览器失败'
    })
    await expect(invoke(IPC_CHANNELS.desktopOpenExternal, {})).resolves.toMatchObject({ opened: false })
  })
})

it('memory:create 透传 pinned 并持久化，同时为已存在的相同记忆置顶', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-memory-ipc-'))
  try {
    const ctx = createAppContext({ userDataDir: dir, modelsDir: join(dir, 'models') })
    vi.clearAllMocks()
    registerIpcHandlers(ctx)
    const content = '每天提前准备会议资料'
    await invoke(IPC_CHANNELS.memoryCreate, { content })
    await expect(invoke(IPC_CHANNELS.memoryCreate, { content, pinned: true }))
      .resolves.toMatchObject({ content, pinned: true })
    expect(ctx.store.snapshot().memories).toMatchObject([{ content, pinned: true }])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
