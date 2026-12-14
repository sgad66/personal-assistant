import React, { useEffect, useState } from 'react'
import type { AiChannelKind, PresetId } from '@shared/ipc-contracts'
import { findPreset, orderedPresets, supportsChannel } from '@shared/ai/preset-catalog'
import { translate } from '@shared/message-catalog'
import { useAiSettingsStore } from '../../stores/ai-settings-store'
import Icon from '../Icon'
import PageHelp from '../PageHelp'

interface AiSettingsDialogProps {
  readonly onClose: () => void
}

const DOUBAO_ARK_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3'
const DOUBAO_DEFAULT_MODEL = 'doubao-seed-2-1-lite-260915'
const DOUBAO_OPENSPEECH_ENDPOINT = 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash'
const DOUBAO_OPENSPEECH_RESOURCE = 'volc.bigasr.auc_turbo'

function isOpenSpeechEndpoint(endpoint: string): boolean {
  const lower = endpoint.toLowerCase()
  return lower.includes('openspeech.bytedance.com') || lower.includes('/auc/bigmodel/recognize')
}

export default function AiSettingsDialog({
  onClose
}: AiSettingsDialogProps): React.ReactElement {
  const {
    draft,
    catalog,
    loading,
    saving,
    dirty,
    issues,
    saveError,
    loadError,
    hydrate,
    pickPreset,
    changeMode,
    setPrivacySandbox,
    overrideBinding,
    setKey,
    save
  } = useAiSettingsStore()

  const [confirmClose, setConfirmClose] = useState(false)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  const requestClose = (): void => {
    if (saving) return
    if (dirty) {
      setConfirmClose(true)
      return
    }
    onClose()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const keyOf = (presetId: PresetId) => draft?.keyDrafts.find((item) => item.presetId === presetId)

  const selectTextMode = (mode: 'local' | 'deepseek' | 'doubao'): void => {
    if (mode === 'local') {
      changeMode('text', 'local')
      return
    }
    pickPreset('text', mode)
    changeMode('text', 'ai')
  }

  const selectVisionMode = (mode: 'local' | 'doubao' | 'other'): void => {
    if (mode === 'local') {
      changeMode('vision', 'local')
      return
    }
    if (mode === 'doubao') {
      pickPreset('vision', 'doubao')
      changeMode('vision', 'ai')
      return
    }
    const currentPreset = draft?.bindings.vision.presetId
    const fallbackPreset: PresetId =
      currentPreset && currentPreset !== 'doubao' && currentPreset !== 'deepseek' ? currentPreset : 'custom'
    pickPreset('vision', fallbackPreset)
    changeMode('vision', 'ai')
  }

  const selectAsrMode = (mode: 'local' | 'doubao' | 'other'): void => {
    if (mode === 'local') {
      changeMode('asr', 'local')
      return
    }
    if (mode === 'doubao') {
      pickPreset('asr', 'doubao')
      changeMode('asr', 'ai')
      return
    }
    const current = draft?.bindings.asr
    const currentPreset = current?.presetId
    const fromOpenSpeech = current !== undefined && isOpenSpeechEndpoint(current.endpoint)
    const fallbackPreset: PresetId =
      currentPreset && currentPreset !== 'doubao' && currentPreset !== 'deepseek' && !fromOpenSpeech
        ? currentPreset
        : findPreset('groq', catalog) ? 'groq' : 'custom'
    pickPreset('asr', fallbackPreset)
    if (fromOpenSpeech && fallbackPreset === 'custom') overrideBinding('asr', { endpoint: '', model: '' })
    changeMode('asr', 'ai')
  }

  const switchDoubaoAsrBackend = (backend: 'ark' | 'openspeech'): void => {
    const doubao = findPreset('doubao', catalog)
    if (backend === 'ark') {
      pickPreset('asr', 'doubao')
      changeMode('asr', 'ai')
      overrideBinding('asr', {
        endpoint: doubao?.endpoint ?? DOUBAO_ARK_ENDPOINT,
        model: doubao?.models.asr ?? DOUBAO_DEFAULT_MODEL
      })
      return
    }
    // 使用 custom 通道存放独立的 OpenSpeech API Key / AppID:AccessToken，避免覆盖方舟 Key
    pickPreset('asr', 'custom')
    changeMode('asr', 'ai')
    overrideBinding('asr', {
      endpoint: DOUBAO_OPENSPEECH_ENDPOINT,
      model: DOUBAO_OPENSPEECH_RESOURCE
    })
  }

  const applyDoubaoAllChannels = (): void => {
    const doubao = findPreset('doubao', catalog)
    const endpoint = doubao?.endpoint ?? DOUBAO_ARK_ENDPOINT
    const model = doubao?.models.text ?? DOUBAO_DEFAULT_MODEL
    for (const ch of ['text', 'vision', 'asr'] as const) {
      pickPreset(ch, 'doubao')
      changeMode(ch, 'ai')
      overrideBinding(ch, { endpoint, model })
    }
  }

  const doSave = async (): Promise<void> => {
    const success = await save()
    if (success) onClose()
  }

  const renderKeyInput = (
    presetId: PresetId,
    label: string,
    placeholderEmpty: string,
    hint?: string
  ): React.ReactElement => {
    const item = keyOf(presetId)
    const saved = Boolean(item?.hasStoredKey && !item.cleared)
    return (
      <div className="settings-connection">
        <label className="field">
          <span className="settings-key-label">
            <span>{label}</span>
            {saved && (
              <span className="settings-key-saved">
                <Icon name="check" size={14} />已保存（{item?.storedMask || '••••'}）
              </span>
            )}
          </span>
          <input
            type="password"
            autoComplete="off"
            value={item?.secret ?? ''}
            placeholder={
              saved
                ? `已保存密钥（${item?.storedMask || '••••'}），留空即保持不变，输入新值可替换`
                : placeholderEmpty
            }
            onChange={(event) => setKey(presetId, event.target.value)}
          />
        </label>
        {hint && <p>{hint}</p>}
      </div>
    )
  }

  const textBinding = draft?.bindings.text
  const visionBinding = draft?.bindings.vision
  const asrBinding = draft?.bindings.asr

  const textMode: 'local' | 'deepseek' | 'doubao' =
    textBinding?.mode !== 'ai'
      ? 'local'
      : textBinding.presetId === 'doubao'
        ? 'doubao'
        : 'deepseek'

  const visionMode: 'local' | 'doubao' | 'other' =
    visionBinding?.mode === 'local' || !visionBinding?.enabled
      ? 'local'
      : visionBinding.presetId === 'doubao'
        ? 'doubao'
        : 'other'

  const asrUsesOpenSpeech = Boolean(asrBinding && isOpenSpeechEndpoint(asrBinding.endpoint))
  const asrMode: 'local' | 'doubao' | 'other' =
    asrBinding?.mode === 'local' || !asrBinding?.enabled
      ? 'local'
      : asrBinding.presetId === 'doubao' || asrUsesOpenSpeech
        ? 'doubao'
        : 'other'

  const visionPresets = orderedPresets(catalog).filter(
    (entry) => entry.presetId === 'custom' || (entry.presetId !== 'doubao' && supportsChannel(entry, 'vision'))
  )
  const asrPresets = orderedPresets(catalog).filter(
    (entry) => entry.presetId === 'custom' || (entry.presetId !== 'doubao' && supportsChannel(entry, 'asr'))
  )

  const handleOtherPreset = (channel: AiChannelKind, presetId: PresetId): void => {
    pickPreset(channel, presetId)
    changeMode(channel, 'ai')
  }

  return (
    <div className="modal-layer" onClick={requestClose}>
      <div
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="连接设置"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="settings-head">
          <h2>AI 服务连接设置</h2>
          <PageHelp topic="connection"/>
          <button type="button" className="icon-button" onClick={requestClose} aria-label="关闭设置" disabled={saving}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="settings-body">
          {loading && !draft && (
            <div className="settings-loading" aria-label="正在读取设置">
              <span />
            </div>
          )}
          {loadError && (
            <div className="banner banner-warn">
              <Icon name="alert" size={18} />
              <span>{translate('error.configReadFail')}</span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => void hydrate()}>
                重新读取
              </button>
            </div>
          )}

          {draft && (
            <>
              <fieldset className="settings-modes" disabled={saving}>
                <legend>隐私沙盒</legend>
                <label className="settings-option">
                  <input type="checkbox" checked={draft.privacySandbox !== false}
                    onChange={(event) => setPrivacySandbox(event.currentTarget.checked)} />
                  <span>
                    <strong>在本机处理截图、录音和敏感消息</strong>
                    <small>优先使用本地识别和小模型，未安装小模型时用规则解析。识别失败不会上传原件。</small>
                  </span>
                </label>
                {draft.privacySandbox === false ? (
                  <p role="alert" className="settings-note is-danger">关闭并保存后，原始截图、录音、消息和历史上下文可能发送到下方配置的云服务。</p>
                ) : (
                  <p className="settings-note">开启时优先于下方云端媒体配置。其他文字和历史上下文发给云模型前会遮盖常见取件码、订单号、电话和邮箱。规则可能漏识别，机密内容请同时选择本地文字解析。</p>
                )}
              </fieldset>
              <div className="settings-service-preset">
                <span>可为三个通道预设火山方舟的 <strong>Doubao-Seed-2.1-lite</strong>。开启沙盒时图片和语音仍留在本机。</span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={saving}
                  onClick={applyDoubaoAllChannels}
                >
                  预设豆包
                </button>
              </div>

              <fieldset className="settings-modes" disabled={saving}>
                <legend>文字理解</legend>
                <div className="settings-options">
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="textMode"
                      checked={textMode === 'local'}
                      onChange={() => selectTextMode('local')}
                    />
                    <span>
                      <strong>本地解析</strong>
                      <small>离线提取日程，无需密钥</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="textMode"
                      checked={textMode === 'deepseek'}
                      onChange={() => selectTextMode('deepseek')}
                    />
                    <span>
                      <strong>DeepSeek API</strong>
                      <small>使用自己的密钥联网回答</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="textMode"
                      checked={textMode === 'doubao'}
                      onChange={() => selectTextMode('doubao')}
                    />
                    <span>
                      <strong>豆包 / 火山方舟</strong>
                      <small>文字可与视觉共用方舟 Key</small>
                    </span>
                  </label>
                </div>

                {textMode === 'deepseek' &&
                  renderKeyInput(
                    'deepseek',
                    'DeepSeek API Key',
                    '输入 DeepSeek API Key',
                    '文字理解会发送至 DeepSeek，费用按你的 API 账户计费。'
                  )}

                {textMode === 'doubao' && (
                  <div className="settings-connection">
                    {renderKeyInput(
                      'doubao',
                      '豆包 / 火山方舟 API Key',
                      '输入火山方舟 API Key',
                      '同一把方舟 Key 可同时用于豆包文字、视觉识图与多模态语音识别。'
                    )}
                    <div className="field-grid settings-subgrid">
                      <label className="field">
                        <span>模型 / 接入点 ID（Model）</span>
                        <input
                          value={textBinding?.model ?? ''}
                          onChange={(event) => overrideBinding('text', { model: event.target.value })}
                          placeholder="doubao-seed-2-1-lite-260915 或 ep-xxxx"
                          spellCheck={false}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </fieldset>

              <fieldset className="settings-modes" disabled={saving}>
                <legend>图片与截图识别</legend>
                <div className="settings-options">
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="visionMode"
                      checked={visionMode === 'local'}
                      onChange={() => selectVisionMode('local')}
                    />
                    <span>
                      <strong>本机 PP-OCRv4</strong>
                      <small>离线提取图片中的文字</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="visionMode"
                      checked={visionMode === 'doubao'}
                      onChange={() => selectVisionMode('doubao')}
                    />
                    <span>
                      <strong>豆包视觉 API</strong>
                      <small>识别图像、文字与排版</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="visionMode"
                      checked={visionMode === 'other'}
                      onChange={() => selectVisionMode('other')}
                    />
                    <span>
                      <strong>其他视觉服务</strong>
                      <small>Groq / 智谱 GLM / 自定义接口</small>
                    </span>
                  </label>
                </div>

                {visionMode === 'doubao' && (
                  <div className="settings-connection">
                    {renderKeyInput(
                      'doubao',
                      '豆包视觉 API Key（火山方舟）',
                      '输入火山方舟 API Key',
                      translate('aiAdvancedHint.doubao')
                    )}
                    <div className="field-grid settings-subgrid">
                      <label className="field">
                        <span>视觉模型 / 接入点 ID（ep- 开头或模型名）</span>
                        <input
                          value={visionBinding?.model ?? ''}
                          onChange={(event) => overrideBinding('vision', { model: event.target.value })}
                          placeholder={DOUBAO_DEFAULT_MODEL}
                          spellCheck={false}
                        />
                      </label>
                      <label className="field">
                        <span>方舟 API 地址（Base URL）</span>
                        <input
                          value={visionBinding?.endpoint ?? DOUBAO_ARK_ENDPOINT}
                          onChange={(event) => overrideBinding('vision', { endpoint: event.target.value })}
                          placeholder={DOUBAO_ARK_ENDPOINT}
                          spellCheck={false}
                        />
                      </label>
                    </div>
                  </div>
                )}

                {visionMode === 'other' && visionBinding && (
                  <div className="settings-connection">
                    <label className="field">
                      <span>视觉服务商</span>
                      <select
                        value={visionBinding.presetId}
                        onChange={(event) => handleOtherPreset('vision', event.target.value as PresetId)}
                      >
                        {visionPresets.map((entry) => (
                          <option key={entry.presetId} value={entry.presetId}>
                            {entry.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    {renderKeyInput(
                      visionBinding.presetId,
                      `${findPreset(visionBinding.presetId, catalog)?.displayName ?? '视觉服务'} API Key`,
                      '输入对应服务 API Key'
                    )}
                    <div className="field-grid settings-subgrid">
                      <label className="field">
                        <span>Endpoint</span>
                        <input
                          value={visionBinding.endpoint}
                          onChange={(event) => overrideBinding('vision', { endpoint: event.target.value })}
                          spellCheck={false}
                        />
                      </label>
                      <label className="field">
                        <span>视觉模型</span>
                        <input
                          value={visionBinding.model}
                          onChange={(event) => overrideBinding('vision', { model: event.target.value })}
                          spellCheck={false}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </fieldset>

              <fieldset className="settings-modes" disabled={saving}>
                <legend>语音转写</legend>
                <div className="settings-options">
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="asrMode"
                      checked={asrMode === 'local'}
                      onChange={() => selectAsrMode('local')}
                    />
                    <span>
                      <strong>本机 SenseVoice</strong>
                      <small>在本机离线转写语音</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="asrMode"
                      checked={asrMode === 'doubao'}
                      onChange={() => selectAsrMode('doubao')}
                    />
                    <span>
                      <strong>豆包语音识别 API</strong>
                      <small>火山方舟或火山语音极速版</small>
                    </span>
                  </label>
                  <label className="settings-option">
                    <input
                      type="radio"
                      name="asrMode"
                      checked={asrMode === 'other'}
                      onChange={() => selectAsrMode('other')}
                    />
                    <span>
                      <strong>其他语音服务</strong>
                      <small>Groq Whisper / 自定义接口</small>
                    </span>
                  </label>
                </div>

                {asrMode === 'doubao' && asrBinding && (
                  <div className="settings-connection">
                    <div className="segmented settings-subtabs" role="group" aria-label="豆包语音接入协议">
                      <button
                        type="button"
                        className={!asrUsesOpenSpeech ? 'is-active' : ''}
                        onClick={() => switchDoubaoAsrBackend('ark')}
                      >
                        火山方舟多模态模型
                      </button>
                      <button
                        type="button"
                        className={asrUsesOpenSpeech ? 'is-active' : ''}
                        onClick={() => switchDoubaoAsrBackend('openspeech')}
                      >
                        火山语音极速版（OpenSpeech）
                      </button>
                    </div>

                    {!asrUsesOpenSpeech ? (
                      <>
                        {renderKeyInput(
                          'doubao',
                          '豆包方舟 API Key（与视觉共用）',
                          '输入火山方舟 API Key',
                          '使用方舟多模态音频输入接口，支持填写模型 ID（如 doubao-seed-2-1-lite-260915）或 ep- 推理接入点。'
                        )}
                        <div className="field-grid settings-subgrid">
                          <label className="field">
                            <span>语音/多模态模型或接入点 ID</span>
                            <input
                              value={asrBinding.model}
                              onChange={(event) => overrideBinding('asr', { model: event.target.value })}
                              placeholder={DOUBAO_DEFAULT_MODEL}
                              spellCheck={false}
                            />
                          </label>
                          <label className="field">
                            <span>方舟 API 地址（Base URL）</span>
                            <input
                              value={asrBinding.endpoint}
                              onChange={(event) => overrideBinding('asr', { endpoint: event.target.value })}
                              placeholder={DOUBAO_ARK_ENDPOINT}
                              spellCheck={false}
                            />
                          </label>
                        </div>
                      </>
                    ) : (
                      <>
                        {renderKeyInput(
                          asrBinding.presetId,
                          '火山语音极速版 API Key（或 AppID:AccessToken）',
                          '单密钥填 X-Api-Key；旧控制台填 AppID:AccessToken',
                          '单密钥走 X-Api-Key，填「AppID:AccessToken」时自动拆分为 X-Api-App-Key 与 X-Api-Access-Key。'
                        )}
                        <div className="field-grid settings-subgrid">
                          <label className="field">
                            <span>资源 ID（X-Api-Resource-Id）</span>
                            <input
                              value={asrBinding.model}
                              onChange={(event) => overrideBinding('asr', { model: event.target.value })}
                              placeholder={DOUBAO_OPENSPEECH_RESOURCE}
                              spellCheck={false}
                            />
                          </label>
                          <label className="field">
                            <span>极速识别接口地址</span>
                            <input
                              value={asrBinding.endpoint}
                              onChange={(event) => overrideBinding('asr', { endpoint: event.target.value })}
                              placeholder={DOUBAO_OPENSPEECH_ENDPOINT}
                              spellCheck={false}
                            />
                          </label>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {asrMode === 'other' && asrBinding && (
                  <div className="settings-connection">
                    <label className="field">
                      <span>语音服务商</span>
                      <select
                        value={asrBinding.presetId}
                        onChange={(event) => handleOtherPreset('asr', event.target.value as PresetId)}
                      >
                        {asrPresets.map((entry) => (
                          <option key={entry.presetId} value={entry.presetId}>
                            {entry.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    {renderKeyInput(
                      asrBinding.presetId,
                      `${findPreset(asrBinding.presetId, catalog)?.displayName ?? '语音服务'} API Key`,
                      '输入对应服务 API Key'
                    )}
                    <div className="field-grid settings-subgrid">
                      <label className="field">
                        <span>Endpoint</span>
                        <input
                          value={asrBinding.endpoint}
                          onChange={(event) => overrideBinding('asr', { endpoint: event.target.value })}
                          spellCheck={false}
                        />
                      </label>
                      <label className="field">
                        <span>语音模型</span>
                        <input
                          value={asrBinding.model}
                          onChange={(event) => overrideBinding('asr', { model: event.target.value })}
                          spellCheck={false}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </fieldset>

              {(issues.length > 0 || saveError) && (
                <p className="banner banner-danger" role="alert">
                  {translate(issues[0]?.messageKey ?? 'error.configWriteFail')}
                </p>
              )}
            </>
          )}
        </div>

        <footer className="settings-footer">
          <button type="button" className="btn btn-quiet" onClick={requestClose} disabled={saving}>
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!draft || !dirty || saving}
            onClick={() => void doSave()}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>

        {confirmClose && (
          <div className="confirm-layer" role="alertdialog">
            <div className="confirm-card">
              <h3>有未保存的更改</h3>
              <p>放弃后本次修改不会生效，已保存的连接保持不变。</p>
              <div className="confirm-actions">
                <button type="button" className="btn btn-quiet" onClick={() => setConfirmClose(false)}>
                  继续编辑
                </button>
                <button type="button" className="btn btn-danger" onClick={onClose}>
                  放弃更改
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
