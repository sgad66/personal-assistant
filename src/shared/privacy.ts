// Keep field names meaningful after masking. Match identifiers before the
// generic number rule to avoid leaving parts of alphanumeric codes behind.
const codeLabel = /(?:取件|提货|取货|提取|自提|取餐|核销|开柜|快递|验证|动态|签收|提箱)码|口令|密码/
const orderLabel = /(?:快递|物流|运|订)单(?:编号|号码?|ID)?|交易(?:单号|流水号)|票号/
const identityLabel = /身份证(?:号)?|银行卡号|手机(?:号)?|电话|微信号|学号|工号/
const englishLabel = /\b(?:OTP|PIN|pass(?:word|code)|order\s*(?:id|no\.?)|tracking\s*(?:id|no\.?))(?![a-z])/
const fieldValue = /[\s:：#为是=【「“"]*(?:\+?[a-z0-9０-９][a-z0-9０-９_.\-–—]*(?:[ \t]+[0-9０-９\-]+)*)/
const labeledIdentifier = new RegExp(
  '(' + [codeLabel, orderLabel, identityLabel, englishLabel].map(label => label.source).join('|') + ')' + fieldValue.source,
  'gi'
)

export function redactSensitiveText(text: string): string {
  return text
    .replace(labeledIdentifier, '$1〔已隐藏〕')
    .replace(/((?:收件|收货|联系|寄件)人|姓名|收货地址|收件地址|详细地址|家庭住址|住址|寄件地址)[：:为是 \t]+[^，,。；;\n\r"<>]+/g, '$1〔已隐藏〕')
    .replace(/[\w.+%-]{1,96}@[\w.-]{1,128}\.[a-z]{2,24}\b/gi, '〔邮箱〕')
    .replace(/(?<!\d)\d{17}[\dxX](?!\d)/g, '〔证件〕')
    .replace(/(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g, '〔手机〕')
    .replace(/(?<!\d)\d{1,3}[-–—]\d{1,3}[-–—]\d{3,8}(?!\d)/g, '〔取件码〕')
    .replace(/(?:\d[ -]?){12,18}\d/g, '〔长编号〕')
    .replace(/(?:sk-|Bearer\s+)[A-Za-z0-9._-]{10,}/gi, '〔凭据〕')
    .replace(/[0-9０-９]{5,}/g, '〔编号〕')
}

export function containsSensitiveText(text: string): boolean {
  return /取件码|取货码|提货码|验证码|订单(?:号|编号)?|运单号|身份证|银行卡|密码|收件人|收货地址/.test(text) ||
    redactSensitiveText(text) !== text
}

/** Withhold transcripts from later turns. Mask before cropping so that a
 * length budget cannot cut an identifier in half and evade recognition. */
export function modelExcerpt(message: {
  modality: string
  content: string
  media?: readonly unknown[]
  sourceLabel?: string
  privateContext?: boolean
}, limit: number): string {
  return !message.privateContext && message.modality === 'text' && !message.media?.length &&
    !/截图|图片识别|语音转写|桌面监听|桌面扫描/.test(message.sourceLabel ?? '')
    ? redactSensitiveText(message.content).slice(0, limit)
    : '〔本机内容已省略〕'
}
