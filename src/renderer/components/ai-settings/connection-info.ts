import type { AiErrorDto } from '@shared/ai/failure'
import type { ChannelBindingInput, ValidationIssue } from '@shared/ai/access-config'
import { sourceDisplayNameOf } from '@shared/ai/failure-text'
import type { AiChannelKind, PresetCatalogEntry, PresetId } from '@shared/ai/preset-catalog'

export const channelInfo = {
  text: {
    label: '文字对话', icon: 'bubble', local: '本机解析',
    detail: '在本机提取日程、查询空档和计算日期，无需 API Key。接入文字模型后，还能回答问题、拆解目标和生成复盘。',
    quick: ['deepseek', 'doubao', 'qwen', 'custom']
  },
  vision: {
    label: '图片识别', icon: 'image', local: '本机 OCR',
    detail: '用本机 OCR 提取截图和照片中的文字。需要理解图片内容时，可在这里接入视觉模型。',
    quick: ['doubao', 'glm', 'qwen', 'custom']
  },
  asr: {
    label: '语音转写', icon: 'mic', local: '本机转写',
    detail: '使用本机 SenseVoice 将录音转成文字。也可以接入多模态模型或专用的转写服务。',
    quick: ['doubao', 'openspeech', 'siliconflow', 'custom']
  }
} as const

export function providerName(preset: PresetCatalogEntry): string {
  if (preset.presetId === 'custom' || preset.presetId === 'openspeech') return preset.displayName
  return preset.displayName.split('（')[0]
}

export function selectionLabel(channel: AiChannelKind, binding: ChannelBindingInput): string {
  if (!binding.enabled) return '未启用'
  if (binding.mode === 'local') return channelInfo[channel].local
  return sourceDisplayNameOf(binding.presetId)
}

export function modelLabel(preset: PresetId): string {
  if (preset === 'openspeech') return '资源 ID'
  if (preset === 'doubao') return '模型或接入点 ID'
  return '模型 ID'
}

export function issueText(issue: ValidationIssue): string {
  switch (issue.field) {
    case 'model': return '请填写模型或接入点 ID。'
    case 'apiKey': return '请填写此地址对应的 API Key。'
    case 'endpoint': return '请填写有效的 HTTPS 地址，去掉账号、查询参数和片段。'
    default: return '该服务不支持此通道，请更换服务商。'
  }
}

export function connectionError(error: AiErrorDto, listing = false): string {
  if (error.code === 'E_AI_ENDPOINT_INVALID') return '请检查 API 地址，需使用 HTTPS。'
  if (error.code === 'E_ASR_UNSUPPORTED') return '当前模型不支持语音转写，请更换模型。'
  if (error.code === 'E_OCR_UNSUPPORTED') return '当前模型不支持图片输入，请更换模型。'
  switch (error.failureClass) {
    case 'unauthorized': return '认证失败，请检查密钥和账号权限。'
    case 'not_configured': return '请先填写当前地址的 API Key。'
    case 'rate_limited': return '额度不足或请求过于频繁，请检查余额或稍后重试。'
    case 'network': return '无法连接，请检查网络、代理和 API 地址。'
    case 'timeout': return '等待服务响应超时，请稍后重试。'
  }
  if (listing) return '未能获取模型列表，可直接填写模型 ID。'
  if (error.failureClass === 'model_unavailable') return '模型不可用，请核对模型 ID 和访问权限。'
  if (error.failureClass === 'unparsable') return '服务已响应，但未正确返回样例结果，请检查模型与接口格式。'
  return '请求未成功，请检查 API 地址、模型和服务状态。'
}
