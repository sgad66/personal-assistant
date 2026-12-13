import type { DeliveryExcerpt, DeliveryNote } from './ipc-contracts'

// A format or a technology on its own says nothing about what the student must hand in.
const submission = /提交|上交|交付|交给|交由|交至|上传至|随附|报告|论文|作业|验收|附件|命名|文件名|打包|压缩包|压缩[成为]|截止|最迟|发至|发送至/
const proof = /截图|截屏|录屏|合照|照片|曲线图|示意图|结果图|记录表|(?:录制|附上|提供|拍摄).{0,12}视频|[：:]\s*视频$/
const coordinator = /(?:^|[，,；;。\n])\s*(?:请|再?由)?(?:各班|本班|各组)?(?:学委|学习委员|班长|课代表|组长|教师|老师|助教)(?=负责|统一|收齐|汇总|收集|整理|打包|将|收到|发送|于)/
const boundary = /[。；;！？\r\n]/
const bullet = /^(?:[（(]?\d+(?:\.\d+)*[.．、)）]|[-*•])\s*/

export function manualEvidence(quote: string): boolean {
  return proof.test(quote) || /配图|附图|签字|签名|手写|盖章|附件|压缩包|压缩[成为]|打包|命名|文件名|上传|交给|交由|交至|邮箱|截止|最迟|回执|现场|答辩|演示|纸质|打印|排版|字号|行距|页边距/.test(quote)
}

function isDeliveryDetail(line: string, sentence: string): boolean {
  if (!line || /(?:[.·…]{2,}|\t)\s*\d+$|^\d+(?:[.．]\d+)+\s*.+\s+\d+$/.test(line)) return false
  if (/^(?:第.{1,5}[章节部分]\s*|[\d.．、\s]*)?(?:目录|实验报告|提交的实验报告|提交要求|注意事项|实验步骤|报告要求|提交材料)[：:]?$/.test(line)) return false
  if (/仅供参考|仅作示例/.test(line)) return false
  if (/提交|上交|报告|论文|作业|验收|附上|要求|请(?:写明|解释|说明|分析)|^(?:分析|说明|解释|比较|对比)/.test(sentence) || proof.test(line)) return true
  if (/工作原理|用于|为了|指的是|压缩编码|封装为|通过.+(?:传输|发送)|(?:设备|芯片|摄像机|系统|服务器).{0,24}(?:自动|负责|将|会|发送|压缩|传输|编码)/.test(sentence)) return false
  if (submission.test(line)) return true
  if (/同一?网段|IP\s*地址|配置|双击|单击|点击|安装|接线|接通电源|连接设备|打开软件|启动程序/i.test(line)) return false
  return true
}

// A quote can start halfway through a sentence about a class representative.
export function personalNotes(source: string, notes: readonly DeliveryNote[]): DeliveryNote[] {
  const result: DeliveryNote[] = []
  const seen = new Set<string>()
  for (const note of notes) {
    const start = source.indexOf(note.quote)
    if (start < 0) continue
    const prefix = source.slice(0, start).split(boundary).pop() ?? ''
    const suffix = source.slice(start + note.quote.length).split(boundary, 1)[0]
    const sentence = (prefix + note.quote + suffix).split(coordinator, 1)[0]
    const personal = sentence.slice(prefix.length, prefix.length + note.quote.length)
    const parts = personal.split(/[，,；;]\s*(?=允许误差|误差范围|误差不得|交给|交由|交至)|(?<=命名)并(?=交给|交由|交至)/)
    for (const part of parts) {
      const quote = part.trim()
      if (!isDeliveryDetail(quote, sentence)) continue
      // A verdict on a combined sentence cannot establish each part separately.
      const item: DeliveryNote = quote === note.quote ? note : note.status ? { quote, status: 'manual' } : { quote }
      const label = noteText(item)
      if (seen.has(label)) continue
      seen.add(label)
      result.push(item)
    }
  }
  return result
}

export function noteText(note: DeliveryExcerpt): string {
  if (note.text && note.text !== note.quote) return note.text
  const content = note.quote.replace(bullet, '')
  const item = /^(.+?)[：:]\s*(截图|截屏|录屏|合照|照片|视频)[。；]?$/.exec(content)
  if (item) return '是否附上了' + item[1] + '的' + item[2] + '？'
  const photo = /^(.+?)合照[，,].*?([一二三四五六七八九十\d]+张)合照/.exec(content)
  if (photo) return '是否补充了' + photo[2] + '同时展示' + photo[1] + '的合照？'
  const tolerance = /^(?:允许误差|误差范围)[：:为\s]*(.+)/.exec(content)
  if (tolerance) return '误差是否在允许范围内（' + tolerance[1] + '）？'
  const filename = /[“"「]([^”"」]+)[”"」](?:的形式|的格式)?命名/.exec(content)
  if (filename) return '文件是否按“' + filename[1] + '”命名？'
  const handoff = /^交(?:给|由|至)(.{1,20}?)(?:收齐|收集|汇总)?[。；]?$/.exec(content)
  if (handoff) return '是否已将材料交给' + handoff[1].replace(/^各班/, '本班') + '？'
  return content
}

export function localNotes(source: string, materials: readonly DeliveryExcerpt[]): DeliveryNote[] {
  const used = new Set(materials.map(item => item.quote))
  const notes: DeliveryNote[] = []
  for (const row of source.split(boundary)) {
    const quote = row.trim()
    if (quote.length < 4 || used.has(quote) || /示例|可选|无[需须]|不[必用需]|不要求/.test(quote)) continue
    if (!submission.test(quote) && !proof.test(quote) && !/允许误差|误差范围/.test(quote)) continue
    if (!/附|含|写明|列出|记录|说明|分析|标注|填写|命名|文件名|打包|压缩包|压缩[成为]|截止|最迟|上传至|发至|交给|交由|不得|禁止|允许误差|误差范围|[：:]\s*(截图|合照|录屏|照片|视频)|提交.{1,60}(报告|源码|代码|压缩包|文件)/.test(quote)) continue
    notes.push({ quote })
  }
  return personalNotes(source, notes).filter(note => !used.has(note.quote)).slice(0, 5)
}
