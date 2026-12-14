// Inspect structured IMAP errors without exposing server responses, commands or credentials.
export function friendlyImapError(error: unknown): string {
  const data = error && typeof error === 'object' ? error as Record<string, unknown> : {}
  const fields = ['message', 'code', 'responseText', 'responseStatus', 'serverResponseCode']
  const text = fields.map(key => typeof data[key] === 'string' ? data[key] : '').join(' ').toLowerCase()
  if (/certificate|self signed|ssl|tls/.test(text)) return 'SSL 证书或加密方式不匹配，请检查端口（一般是 993）'
  if (/timeout|timedout/.test(text)) return '邮件服务器响应超时，请检查网络后重试'
  if (/econnrefused|enotfound|eai_again|econnreset|enetunreach|ehostunreach/.test(text)) return '连不上邮件服务器，请检查网络或服务器地址'
  if (/\bimap\b[^\r\n.;]{0,60}\b(?:disabled|not enabled|not open)\b|\b(?:disabled|not enabled)\b[^\r\n.;]{0,30}\bimap\b|imap[^\r\n。；]{0,30}(?:关闭|禁用)/.test(text)) return '服务器报告 IMAP 服务未启用或受限，请核对该学校邮箱的客户端权限；已开启时请联系管理员确认'
  if (/rate.?limit|too many|temporar|频繁/.test(text)) return '邮件服务器暂时限制连接，请稍后重试'
  if (/unsafe|security|blocked|risk|安全|风控/.test(text)) return '登录被邮箱安全策略拦截，请在网页版核对安全提示或联系邮箱管理员'
  if (data.authenticationFailed === true || /auth|login|invalid credentials/.test(text)) return '邮箱认证被拒绝，请核对完整邮箱地址、客户端授权码及管理员的客户端登录权限'
  if (/command failed/.test(text)) return '邮件服务器拒绝了 IMAP 操作；可能涉及认证、客户端权限或邮箱访问限制，请在网页版核对或联系管理员'
  return '邮箱连接或读取失败，请检查服务器配置与客户端权限后重试'
}
