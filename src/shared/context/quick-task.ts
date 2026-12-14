import type { Errand } from './travel'
import { inferPlace } from './travel'
import { MINUTE_MS, normalizeTimeText, parseDurationMs } from '../time-kit'

interface TaskWindow {
  readonly minutes: number
  readonly phoneOnly: boolean
}

export interface QuickTask {
  readonly title: string
  readonly step: string
  readonly minutes: number
}

export function quickTaskWindow(input: string): TaskWindow | undefined {
  const text = normalizeTimeText(input.trim().replace(/^[「“]|[」”]$/g, ''))
  const phoneOnly = /(?:只有|仅有|只能用|只带了|手边只有|手头只有|仅用)(?:一[部台]|\s)*(?:手机|平板)|(?:手机|平板)(?:上|能(?:做|办))|没(?:有|带)电脑/.test(text)
  const freeTime = /(?:还有|还剩|剩下|只有|仅有|有空|空出|腾出|有|给我)\s*(?:一[个段]?\s*)?(?:[零〇一二两三四五六七八九十半\d]|一刻钟)|空档|空闲|之内|以内/
  const taskQuestion = /待办|做[点一]?什[么麼]|做[哪那]|挑一|选一|推荐|能推进|先做|能(?:做|办)什么|可以做/
  if (!freeTime.test(text) || (!phoneOnly && !taskQuestion.test(text))) return undefined
  const duration = parseDurationMs(text.replace(/一刻钟/g, '15分钟'))
  const minutes = Math.floor((duration ?? 0) / MINUTE_MS)
  return minutes > 0 ? { minutes, phoneOnly } : undefined
}

const inPerson = /线下|当面|现场|取件|取快递|寄快递|去(?:教室|实验室|开会|答辩)|签字|盖章|领取|缴交纸质/
const desktop = /电脑|台式机|PC端|命令行|本地文件|编译|代码|MATLAB|AutoCAD|Photoshop|仿真|建模|剪辑|排版|制图|跑程序/i
const blocked = /等.{0,20}(?:回复|结果|发来|通过)后|尚未发|暂缓|暂停|不可用|完成后再/

function suggestedStep(text: string, phoneOnly: boolean): Omit<QuickTask, 'title'> | undefined {
  if (inPerson.test(text) || blocked.test(text) || (phoneOnly && desktop.test(text))) return undefined
  if (/回(?:复|邮件|消息|信)|给.{1,16}发(?:邮件|消息)|联系|询问|问一下|催.{0,10}(?:回复|确认)/.test(text)) {
    return { minutes: 5, step: '打开对应的邮件或聊天，写好要回复或询问的那句话。' }
  }
  if (/确认.{0,20}(?:时间|地点|名单|人数|分工|安排)|核对.{0,20}(?:时间|地点|名单|人数)/.test(text)) {
    return { minutes: 5, step: '打开相关通知，核对安排，记下还需确认的一项。' }
  }
  if (/填写|报名|登记/.test(text) && /线上|在线|表单|问卷|报名/.test(text)) {
    return { minutes: 8, step: '打开报名或表单页面，先填已有信息，记下还缺的材料。' }
  }
  if (/阅读|读完|看一下|查阅|看.{0,6}(?:资料|通知|讲义|文献)|复习/.test(text)) {
    return { minutes: 8, step: '打开对应资料，读第一小节，记下一个要点。' }
  }
  if (/准备.{0,15}(?:答辩|发言|提纲)|写.{0,15}(?:报告|论文|提纲|大纲|草稿)|(?:整理|列出).{0,15}(?:清单|提纲)/.test(text)) {
    return { minutes: 10, step: '打开备忘录，先列出三个要点。' }
  }
  return undefined
}

export function chooseQuickTask(window: TaskWindow, tasks: readonly Errand[],
  nextSteps: ReadonlyMap<string, string>): QuickTask | undefined {
  let chosen: QuickTask | undefined
  let chosenDue = Infinity
  for (const task of tasks) {
    if (task.done || task.location?.trim() || inferPlace(task.title) || inPerson.test(task.title) ||
      blocked.test(task.title) || (window.phoneOnly && desktop.test(task.title))) continue
    const saved = nextSteps.get(task.id)?.trim()
    const continuation = saved ? suggestedStep(saved, window.phoneOnly) : undefined
    const step = continuation ? { ...continuation, step: saved! } : suggestedStep(task.title, window.phoneOnly)
    if (!step || step.minutes > window.minutes) continue
    const due = task.due ? Date.parse(task.due) : Infinity
    if (chosen && (due > chosenDue || due === chosenDue && step.minutes >= chosen.minutes)) continue
    chosenDue = due
    chosen = { title: task.title, ...step }
  }
  return chosen
}
