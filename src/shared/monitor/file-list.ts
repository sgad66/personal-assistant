// Desktop OCR joins distant Explorer columns whenever it sees a clock.
// Work backwards from the metadata so words like “报名” in a filename are harmless.
const SIZE = /\d[\d,.]{0,15}\s*(?:[kmgt]i?b|bytes?|字节)$/i
const TYPE = /(?:应用程序|文件夹|快捷方式|文本文档|压缩文件|[a-z0-9]{1,10}\s*文件|Application|File folder|[a-z0-9]{1,10}\s+file|(?:^|\s)TMP)$/i
const DOCUMENT = /(?:(?:Word|PDF|Excel|PowerPoint)\s*文档|(?:Microsoft|Adobe Acrobat)(?:\s*(?:Word|Excel|PowerPoint|Edge))?(?:\s*(?:文档|工作表|演示文稿|PDF(?: Document)?|Document|PD?\.{2,3}))?)$/i
const MODIFIED = /(?:(?:\d{1,4}[-/.年]\d{1,2}[-/.月]\d{1,4}日?|今天|昨天)\s*)?(?:上午|下午)?\s*\d{1,2}\s*:\s*\d{2}(?::\d{2})?\s*(?:AM|PM)?$/i
const EXTENSION = /\.\s*(?:[a-z][a-z0-9]{0,10}|7z)$/i
const BARE_FILE = /\.\s*(?:exe|msi|tmp|part|crdownload|docx?|xlsx?|pptx?|pdf|zip|rar|7z|txt|md|csv|png|jpe?g|webp|gif|mp[34]|html?)$/i
const REQUEST = /请|务必|记得|提交|上传|发送|填写|完成|下载|安装|打印|整理|查看|打开|截止|截至|[今明后][天日早晚]|周[一二三四五六日]|[一二两三四五六七八九十\d]点|\d{1,2}:\d{2}/
const HEADER = /(?:修改日期|修改时间|date modified)[\s↑↓|^]*(?:类型|大小|type|size)/i

export function isFileListRow(input: string): boolean {
  const line = input.normalize('NFKC').replace(/[\s|]+/g, ' ').trim()
  if (HEADER.test(line)) return true
  const withoutSize = line.replace(SIZE, '').trimEnd()
  const withoutType = withoutSize.replace(TYPE, '').replace(DOCUMENT, '').trimEnd()
  const name = withoutType.replace(MODIFIED, '').trimEnd()
  const hasSize = line !== withoutSize
  const hasType = withoutSize !== withoutType
  const hasTime = withoutType !== name
  if (hasTime && (hasType || hasSize)) return true
  if (hasType && (hasSize || EXTENSION.test(name))) return true
  return (BARE_FILE.test(name) || (hasTime && EXTENSION.test(name))) && !REQUEST.test(name)
}

// Only discard isolated column cells and navigation labels in a file list.
// A real message elsewhere on the same screen must still reach the inbox.
const EXPLORER_UI = /^(?:此电脑|下载|桌面|文档|图片|视频|音乐|主页|名称|修改日期|类型|大小|今天|昨天|上周|本周|上个月|更早|文件资源管理器|此电脑\s*>.*|搜索[“"]?下载[”"]?|\d+\s*个项目.*|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})$/

export function stripFileList(text: string): string {
  const lines = text.split(/\r?\n/)
  const rest = lines.filter(line => !isFileListRow(line))
  if (rest.length === lines.length && !HEADER.test(text)) return text
  return rest.filter(line => {
    const cell = line.normalize('NFKC').trim()
    return !EXPLORER_UI.test(cell) && ![SIZE, TYPE, DOCUMENT, MODIFIED].some(pattern => pattern.exec(cell)?.index === 0)
  }).join('\n').trim()
}
