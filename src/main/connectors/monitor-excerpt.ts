import { redactSensitiveText } from '@shared/privacy'

const loginField = /密码|口令|密钥|验证码|动态码|登录(?:名|凭据|票据|账号)|用户名|账[号户]|帐号|授权码|令牌|cookie|session|authorization|bearer|token|ticket|secret|password|passcode|api[_ -]?key|samlresponse/i
const credential = /\b(?:otp|sid|jwt|pwd|pass|user(?:name)?|login|auth|code|key)\s*[:=]|[?&][\w.-]+=|[\w.-]{36,}/i

// This boundary applies even when the general AI privacy sandbox is turned off.
// Mask before truncating, and withhold material resembling account or login data.
export function monitorExcerpt(raw: string, limit: number): string | undefined {
  const text = raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/(?:[a-z][\w+.-]{0,15}:\/\/|www\.|\/\/)[^\s，。；、<>]+/gi, '〔链接〕')
  if (loginField.test(text) || credential.test(text)) return
  return redactSensitiveText(text).slice(0, limit).trim() || undefined
}
