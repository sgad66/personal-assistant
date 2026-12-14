import { randomUUID } from 'node:crypto'
import { sourceEvidence } from '../services/source-evidence'
import type { ConversationMessage, PendingIntent, ScheduleEvent } from '@shared/domain/types'
import { errorText } from '@shared/message-catalog'
import { TASK_SOURCE_AGE, taskTopic, type TaskSource, type TaskSourceKind } from '@shared/task-merge'
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  addDays,
  formatTime,
  normalizeExpression,
  parseDurationMs,
  startOfDay
} from '@shared/time-kit'
import type { DataStore, DbShape } from '../storage/data-store'
import type { ScheduleService } from '../services/schedule-service'
import {
  classify,
  digest,
  expandAgenda,
  incomingText,
  markEventDone,
  normalizeConcierge,
  scheduleCard,
  stamp,
  summarize,
  type ConciergeState,
  type InboxItem,
  type Incoming
} from './inbox'
import { reviewChoice, startReview } from './review'

export interface ConciergeNotice {
  title: string
  body: string
  urgent: boolean
  message: ConversationMessage
}
const help =
  '[管家使用说明]\n核心摘要：转发消息、邮件、群聊记录或截图文字，我会提取需要你处理的部分。\n建议动作：可说“开启专注盾牌”“设置VIP：导师、小李”“监控关键词：提交、答辩”“我的群昵称：小陈”。\n也可以说“等小李回复：预算表”“检查点：明天十点，报告初稿”“查看收集箱”或“睡前复盘”。后台转发方式见“管家接入说明”。'
const protectedTitle = /深度工作|专注|上课|课程|开会|会议|周会|例会|研讨会|评审会/
function focusEvents(db: DbShape, now: number) {
  return db.events.filter(
    (e) =>
      e.status === 'active' &&
      !e.isDeadlineOnly &&
      e.startAt <= now &&
      now < e.endAt &&
      protectedTitle.test(e.title)
  )
}
function focused(s: ConciergeState, db: DbShape, now: number) {
  return (
    s.enabled &&
    s.pausedUntil <= now &&
    (s.manualFocusUntil > now || focusEvents(db, now).some((e) => !s.skipFocus.includes(e.eventId)))
  )
}
function micro(title: string): string {
  const step = /报告|论文|材料|文档|方案|初稿|总结|作业/.test(title)
    ? '打开文档，写下标题和第一个小标题。'
    : /考试|复习|阅读/.test(title)
      ? '打开第一份资料，读完第一页并圈出一个疑问。'
      : /回复|联系|沟通|确认/.test(title)
        ? '打开对话框，写下你要对方确认的一个问题。'
        : '打开相关材料，列出第一个要交付的小结果，先写一行。'
  return '[进展督促]\n建议动作：给「' + title + '」设 5 分钟计时。' + step
}
function waiting(text: string) {
  const parts =
    /^(?:我(?:正在|在)?|正在|在)?等(?:待)?\s*(.{1,24}?)\s*(?:的)?(?:回复|答复|反馈)(?:了)?[：:，,\s]*(.*)$/s.exec(
      text
    )
  if (parts) return { person: parts[1].trim(), task: parts[2].trim() }
  const sent =
    /^我(?:已经|刚刚|刚|已)?(?:把(.+?))?发给\s*([^，,。；;：:\s]{1,24}?)(?:了|[：:，,])\s*[：:，,]?(.*)$/s.exec(
      text
    )
  if (sent) return { person: sent[2], task: sent[1] || sent[3] }
  return undefined
}
function brief(e: ScheduleEvent, s: ConciergeState): string {
  const topic = e.title.replace(/(?:项目|准备|参加|会议|开会|出发|日程|讨论会)/g, '').trim()
  const related = s.items
    .filter((i) => !i.buffered && (i.body.includes(e.title) || (topic.length >= 2 && i.body.includes(topic))))
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
  const details = [e.note, ...related.map((i) => i.body)]
    .filter(Boolean)
    .join('\n')
    .split(/[。\n；]/)
  const prepare = details.find((line) => /携带|带上|带好|记得带|需带|待确认|确认|准备/.test(line))
  return (
    '[行前简报] ' +
    formatTime(e.startAt) +
    ' ' +
    e.title +
    (e.location ? ' · ' + e.location : '') +
    '\n核心摘要：' +
    (
      related.map((i) => (i.sender || i.source) + '：' + summarize(i.body)).join('；') ||
      e.note ||
      '暂无关联消息。'
    )
      .replace(/\s+/g, ' ')
      .slice(0, 180) +
    '\n建议动作：' +
    (prepare?.trim().slice(0, 100) || '核对时间和地点。')
  )
}
export class ConciergeService {
  constructor(
    private readonly store: DataStore,
    private readonly schedule: ScheduleService,
    private readonly notify: (notice: ConciergeNotice) => void
  ) {}

  private save(state: ConciergeState, cards: string[] = []) {
    const now = this.store.now()
    const notices = cards.map((content) => {
      const title = content.match(/^\[([^\]]+)\]/)?.[1] ?? '日程管家'
      const message: ConversationMessage = {
        messageId: 'msg_concierge_' + randomUUID(),
        role: 'assistant',
        content,
        createdAt: now,
        modality: 'text',
        status: 'parsed',
        sourceLabel: '日程管家'
      }
      return {
        title,
        body: content.split('\n').slice(1).join('\n'),
        urgent: content.startsWith('[P0'),
        message
      }
    })
    const result = this.store.write((db) => {
      db.concierge = state
      if (notices.length) db.messages = db.messages.concat(notices.map((n) => n.message)).slice(-500)
    })
    if (!result.ok) throw new Error(errorText(result.error.code))
    notices.forEach((n) => this.notify(n))
  }

  keywords(): string[] {
    return (this.store.snapshot().concierge ?? normalizeConcierge()).keywords
  }

  mergeKeywords(words: string[]): void {
    const state = this.store.snapshot().concierge ?? normalizeConcierge()
    state.keywords = [...new Set([...state.keywords, ...words])]
    this.save(state)
  }

  context(now: number): string {
    const db = this.store.snapshot()
    const s = db.concierge ?? normalizeConcierge()
    const current = db.events.filter(
      (e) => e.status === 'active' && !e.isDeadlineOnly && e.startAt <= now && now < e.endAt
    )
    return (
      '你是个人 AI 日程与信息管家。回复简洁，先给结论。事务使用[状态标签]、核心摘要、建议动作和必要的快捷草稿。截止不足24小时或拖延时只给下一步，推进后简短肯定。' +
      '以下为运行状态。只有应用能执行归档、提醒与日程写入。' +
      JSON.stringify({
        current_time: stamp(now),
        focus_shield_enabled: s.enabled && s.pausedUntil <= now,
        current_schedule:
          current.map((e) => e.title).join('、') || (s.manualFocusUntil > now ? '专注' : '空闲'),
        vip_list: s.vip,
        keywords: s.keywords,
        buffered_messages: s.items.filter((i) => i.buffered).length,
        waiting_list: s.items
          .filter((i) => i.kind === '等待回复' && !i.done)
          .map((i) => ({ 对象: i.sender, 事项: i.title, 发出时间: stamp(i.at), 跟进时间: stamp(i.followAt) }))
          .slice(-12)
      })
    )
  }

  // Background sources can only deliver data. They cannot issue user commands.
  receive(text: string, background = true, quiet = false, imageCandidate?: PendingIntent, sourceMediaId?: string): string | undefined {
    const db = this.store.snapshot()
    const s = db.concierge ?? normalizeConcierge()
    const incoming = incomingText(text, s.vip) ??
      (sourceMediaId && taskTopic(text) ? [{ source: '截图文字', sender: '', body: text, group: false }] : undefined)
    if (!incoming) return
    if (sourceMediaId) incoming.forEach(message => { message.sourceMediaId = sourceMediaId })
    if (imageCandidate && incoming.length === 1 && !incoming[0].group) incoming[0].imageCandidate = imageCandidate
    return this.deliver(incoming, db, s, background, undefined, quiet)
  }

  taskSources(): TaskSource[] {
    const cutoff = this.store.now() - TASK_SOURCE_AGE
    const items = this.store.snapshot().concierge?.items ?? []
    return items.filter(item => !item.buffered && item.at >= cutoff).flatMap((item): TaskSource[] => {
      let kind: TaskSourceKind
      if (item.sourceMediaId || item.source === '截图文字') kind = '截图'
      else if (/^(?:电子)?邮件$/.test(item.source)) kind = '邮件'
      else if (item.source === '随手记') kind = '手记'
      else return []
      const body = item.body.slice(0, 32_000)
      if (!taskTopic(item.title) && !taskTopic(body)) return []
      return [{
        id: 'inbox:' + item.id + ':' + item.at, kind, title: item.title, text: body, at: item.at,
        sender: item.sender, mediaId: item.sourceMediaId, region: item.evidence?.region
      }]
    }).slice(-120)
  }

  ingest(message: Incoming, receiptId: string): void {
    const db = this.store.snapshot()
    // The station presents one notification per check, even when several articles arrive.
    this.deliver([message], db, db.concierge ?? normalizeConcierge(), message.source !== '订阅源', receiptId)
  }

  private deliver(
    incoming: Incoming[],
    db: DbShape,
    s: ConciergeState,
    background: boolean,
    receiptId?: string,
    quiet = false
  ): string {
    const now = this.store.now()
    const cards: string[] = []
    const groupLines: string[] = []
    const shield = focused(s, db, now)
    let buffered = false
    let changed = false
    if (receiptId && s.items.some((i) => i.receiptId === receiptId))
      return '[消息简报]\n核心摘要：消息已接收。'
    for (const m of incoming.flatMap(expandAgenda)) {
      // Screen scans may overlap even when the overall image or extracted text changes.
      if (
        background &&
        !receiptId &&
        s.items.some(
          (i) =>
            i.source === m.source && i.sender === m.sender && i.body === m.body && now - i.at < 3 * HOUR_MS
        )
      )
        continue
      const { item, p0, urgent, noise } = classify(m, s, now)
      if (noise) continue
      item.receiptId = receiptId
      item.buffered = shield && !p0 && !['随手记', '收集箱', '灵感', '待办', '参考资料'].includes(m.source)
      const replies = s.items.filter(
        (i) =>
          i.kind === '等待回复' &&
          !i.done &&
          i.sender === m.sender &&
          i.title.length >= 2 &&
          m.body.includes(i.title) &&
          /确认|可以|同意|已|收到|通过|反馈|回复/.test(m.body)
      )
      if (replies.length === 1) replies[0].done = true
      s.nextId++
      s.items.push(item)
      changed = true
      if (item.buffered) {
        buffered = true
        continue
      }
      if (m.group && !p0) {
        if (!quiet) {
          const summary = item.kind === '日程' ? scheduleCard(item) : '#' + item.id + ' ' + summarize(item.body)
          groupLines.push((item.sender ? item.sender + '：' : '') + summary)
        }
      } else if (!quiet || p0) {
        cards.push(this.incomingCard(item, m, p0, urgent, now))
      }
    }
    if (groupLines.length)
      cards.push(
        '[群聊简报]\n核心摘要：\n' +
          groupLines.join('\n') +
          (groupLines.some((line) => line.includes(' | '))
            ? '\n建议动作：回复“确认写入 #编号”安排日程。'
            : '')
      )
    cards.sort((a, b) => Number(b.startsWith('[P0')) - Number(a.startsWith('[P0')))
    if (changed) this.save(s, background ? cards : [])
    if (quiet && !cards.length && !buffered) return ''
    return (
      cards.join('\n\n') ||
      (buffered
        ? '[专注暂存]\n核心摘要：已暂存，专注结束后汇总。'
        : '[消息简报]\n核心摘要：没有新的待处理信息。')
    )
  }

  private incomingCard(i: InboxItem, m: Incoming, p0: boolean, urgent: boolean, now: number) {
    const sender = i.sender ? i.sender + '：' : ''
    const lines = [
      (p0
        ? '[P0 紧急穿透]'
        : i.kind === '日程'
          ? '[日程草案]'
          : m.group
            ? '[群聊简报]'
            : '[' + i.kind + ']') +
        '\n核心摘要：' +
        sender +
        summarize(i.body) +
        (p0 ? (urgent ? '（需立即处理）' : i.reply ? '（需要回复）' : '（无需立即回复）') : '')
    ]
    if (p0)
      lines.push(
        '快捷草稿：' +
          (i.reply || urgent
            ? '收到，我先核对' + (i.location ? '地点和安排' : '具体要求') + '，稍后回复你。'
            : '收到，谢谢告知。')
      )
    if (i.kind === '日程') {
      lines.push('结构化卡片：' + scheduleCard(i))
      lines.push(
        '建议动作：' +
          (i.deadline !== undefined && i.deadline <= now
            ? '已过截止时间，立即核对补交安排。'
            : i.deadline !== undefined && i.deadline - now < DAY_MS
              ? '距截止不足24小时，'
              : '') +
          (i.startAt
            ? '回复“确认写入 #' + i.id + '”。'
            : '回复“确认写入 #' + i.id + ' 明天下午三点”等具体时间。')
      )
    } else if (!p0) lines.push('结构化卡片：#' + i.id + ' | ' + i.kind + ' | ' + i.source)
    return lines.join('\n')
  }

  handle(input: string): string | undefined {
    const text = input.trim().replace(/[。！!]$/, '')
    const db = this.store.snapshot()
    const s = db.concierge ?? normalizeConcierge()
    // Forwarded content always takes the data-only route, even if it quotes a command.
    const capture = /^(?:收集箱|随手记)[：:]\s*(.+)$/s.exec(text)
    if (capture && waiting(capture[1])) {
      const reply = this.command(capture[1], db, s, this.store.now())
      if (reply !== undefined) this.save(s)
      return reply
    }
    const incoming = incomingText(text, s.vip)
    if (incoming) return this.deliver(incoming, db, s, false)
    const now = this.store.now()
    const answer = this.command(text, db, s, now)
    if (answer !== undefined) this.save(s)
    return answer
  }

  private command(text: string, db: DbShape, s: ConciergeState, now: number): string | undefined {
    if (text === '管家接入说明') {
      return '[消息接入]\n核心摘要：设置 → 消息接入里点「连接」就能接入邮箱、飞书和订阅源，不用再自己写脚本或配回调。邮箱填一次授权码即可自动收新邮件；飞书填 App ID / Secret 即可用长连接实时接收消息；订阅源填 RSS 地址即可跟踪公众号推文和博客更新，还能按关键词过滤。\n建议动作：微信 / QQ 没有开放读取接口，可在设置里开启桌面监听，或复制消息后按 Ctrl+Shift+V 直接转发进收件箱。'
    }
    if (/^(管家帮助|日程管家怎么用|管家指令)$/.test(text)) return help
    const choice = reviewChoice(text, s, db, now, this.schedule)
    if (choice) return choice
    const config = /^(?:设置|修改|更新)?\s*(VIP(?:白名单)?|监控关键词|我的群昵称)\s*[:：为]\s*(.+)$/i.exec(
      text
    )
    if (config) {
      const names = [...new Set(config[2].split(/[、，,；;\s]+/).filter(Boolean))]
      const list = names.length === 1 && names[0] === '清空' ? [] : names
      if (/vip/i.test(config[1])) s.vip = list
      else if (config[1] === '监控关键词') s.keywords = list
      else s.aliases = list
      return '[设置已更新]\n核心摘要：' + config[1] + ' · ' + (list.join('、') || '空')
    }
    const toggle =
      /^(?:请|帮我|今天|现在|先|把|将|\s)*(开启|打开|启用|关闭|关掉|停用)(?:一下)?(?:专注盾牌|免打扰)$/.exec(
        text
      )
    const reversedToggle =
      /^(?:请|帮我|今天|现在|先|把|将|\s)*(?:专注盾牌|免打扰)(?:先)?(开启|打开|启用|关闭|关掉|停用)$/.exec(
        text
      )
    const switchAction = toggle?.[1] ?? reversedToggle?.[1]
    if (switchAction) {
      const enable = /开启|打开|启用/.test(switchAction)
      const todayOnly = !enable && text.includes('今天') && s.enabled
      s.pausedUntil = todayOnly ? addDays(startOfDay(now), 1) : 0
      if (!todayOnly) s.enabled = enable
      const drained = !enable && s.items.some((i) => i.buffered) ? '\n' + digest(s) : ''
      return (
        '[专注盾牌]\n核心摘要：' +
        (enable
          ? '已开启，随深度工作、上课和会议日程自动生效。'
          : todayOnly
            ? '今天已关闭，明天恢复。'
            : '已关闭。') +
        drained
      )
    }
    if (
      /^(?:开始专注|进入深度工作|当前(?:日程)?状态[：:]\s*(?:开会|上课|深度工作))(?:\s*(?:\d+|半|[一二三四五六七八九十]+)\s*(?:分钟|小时))?$/.test(
        text
      )
    ) {
      s.manualFocusUntil = now + (parseDurationMs(text) ?? HOUR_MS)
      s.skipFocus = []
      return (
        '[专注状态]\n核心摘要：专注至 ' +
        formatTime(s.manualFocusUntil) +
        (s.enabled && s.pausedUntil <= now ? '，盾牌已生效。' : '。回复“开启专注盾牌”可暂存普通消息。')
      )
    }
    if (/^(?:专注结束|结束专注|退出专注|当前(?:日程)?状态[：:]\s*空闲|看看刚才的消息|专注复盘)$/.test(text)) {
      if (!/看看|复盘/.test(text)) {
        s.manualFocusUntil = 0
        s.skipFocus = focusEvents(db, now).map((e) => e.eventId)
      }
      return digest(s)
    }
    if (/^(?:查看|看看|打开)?(?:收集箱|等待回复清单|等待清单)$/.test(text)) {
      const list = s.items.filter(
        (i) => !i.done && !i.buffered && (!/等待/.test(text) || i.kind === '等待回复')
      )
      return (
        '[收集箱]\n核心摘要：' +
        (list.length
          ? '\n' +
            list
              .map(
                (i) =>
                  '#' +
                  i.id +
                  ' [' +
                  i.kind +
                  '] ' +
                  (i.sender ? i.sender + ' · ' : '') +
                  i.title +
                  (i.followAt ? ' | 跟进 ' + stamp(i.followAt) : '')
              )
              .join('\n')
          : '暂无待处理记录。')
      )
    }
    const tracked = waiting(text)
    if (tracked) {
      const threshold = /(\d+(?:\.\d+)?)\s*(小时|分钟)(?:后)?(?:提醒|跟进|未回)/.exec(tracked.task)
      const delay = threshold
        ? Number(threshold[1]) * (threshold[2] === '小时' ? HOUR_MS : MINUTE_MS)
        : DAY_MS
      const task =
        tracked.task
          .replace(threshold?.[0] ?? /$^/, '')
          .replace(/[，,；;]+$/, '')
          .trim() || '确认上次发出的消息'
      const existing = s.items.find(
        (i) => i.kind === '等待回复' && !i.done && i.sender === tracked.person && i.title === task
      )
      if (existing)
        return (
          '[等待回复]\n核心摘要：已在跟进 #' + existing.id + '，提醒时间 ' + stamp(existing.followAt) + '。'
        )
      const item: InboxItem = {
        kind: '等待回复',
        id: s.nextId++,
        source: '对话',
        sender: tracked.person,
        at: now,
        title: task,
        body: text,
        buffered: false,
        reply: false,
        done: false,
        followAt: now + delay
      }
      s.items.push(item)
      return (
        '[等待回复]\n核心摘要：#' +
        item.id +
        ' ' +
        item.sender +
        ' · ' +
        task +
        '。若未收到回复，将在 ' +
        stamp(item.followAt) +
        ' 提醒。\n建议动作：收到后回复“已回复 #' +
        item.id +
        '”。'
      )
    }
    const completed = /^(已回复|已完成|完成了)\s*[#＃](\d+)$/.exec(text)
    const replied = /^([^，,。:：\s]{1,24}?)(?:已经|已)?回复(?:我)?了$/.exec(text)
    if (completed || replied) {
      const matches = s.items.filter((i) =>
        completed
          ? i.id === Number(completed[2]) && (completed[1] !== '已回复' || i.kind === '等待回复')
          : i.kind === '等待回复' && !i.done && i.sender === replied?.[1]
      )
      if (matches.length !== 1) return '[等待回复]\n建议动作：查看等待清单，用“已回复 #编号”指定事项。'
      const item = matches[0]
      if (!item.done || item.cancelled) item.completedAt = now
      item.done = true
      delete item.cancelled
      if (item.eventId) markEventDone(s, item.eventId, now)
      return '[进展更新]\n核心摘要：「' + matches[0].title + '」已办结，这一步完成了。'
    }
    const checkpoint = /^(?:设置)?(?:检查点|里程碑)[：:]\s*(.+?)[，,；;]\s*(.+)$/.exec(text)
    if (checkpoint) {
      let when = normalizeExpression(checkpoint[1], now).startAt
      let title = checkpoint[2]
      if (!when) {
        when = normalizeExpression(checkpoint[2], now).startAt
        title = checkpoint[1]
      }
      if (!when || when <= now)
        return '[进展督促]\n建议动作：指定未来的检查时间，例如“检查点：明天十点，报告初稿”。'
      s.items.push({
        id: s.nextId++,
        kind: '待办',
        title,
        body: text,
        source: '检查点',
        sender: '',
        at: now,
        startAt: when,
        checkAt: when,
        reply: false,
        done: false,
        buffered: false
      })
      return '[进展督促]\n核心摘要：' + stamp(when) + ' 检查「' + title + '」的进展。'
    }
    const blocked =
      /^(?:(?:我|这个任务)(?:有点|又|还是)?)?(?:卡住了?|不想动|拖延了?)(?:$|[，,:：]\s*.+)/.test(text)
    const namedBlock = /^(.{1,40}?)(?:这项任务|这件事)?(?:卡住了|拖延了)$/.exec(text)
    if (blocked || namedBlock) {
      const title =
        text.split(/[，,:：]/)[1]?.trim() ||
        (!blocked ? namedBlock?.[1] : undefined) ||
        s.currentTask ||
        s.items.filter((i) => !i.done && i.kind === '待办').at(-1)?.title ||
        db.goals.find((g) => g.status === 'active')?.title ||
        '当前任务'
      return micro(title)
    }
    if (
      /^(?:我)?(?:写完了|做完了|完成了|搞定了|已经开始|已开始|我开始动手了)(?:$|[，,：:]?\s*.+)/.test(text)
    ) {
      return (
        '[进展更新]\n核心摘要：' +
        (/开始/.test(text) ? '已经迈出第一步，按这个节奏继续。' : '这一步完成了。') +
        (s.currentTask ? ' 当前跟进「' + s.currentTask + '」。' : '')
      )
    }
    if (/^(?:开始)?睡前复盘$|^当前(?:日程)?状态[：:]\s*睡前复盘$/.test(text)) return startReview(s, db, now)
    const confirm = /^确认(?:写入|安排)(?:日程)?(?:\s*[#＃](\d+))?(?:\s+(.+))?$/.exec(text)
    if (confirm) {
      const drafts = s.items.filter((i) => i.kind === '日程' && !i.done && !i.buffered && !i.eventId)
      const item = confirm[1]
        ? drafts.find((i) => i.id === Number(confirm[1]))
        : drafts.length === 1
          ? drafts[0]
          : undefined
      if (!item) return '[日程草案]\n建议动作：查看收集箱，用“确认写入 #编号”选择一条未安排的草案。'
      const time = confirm[2] ? normalizeExpression(confirm[2], now) : item
      if (!time.startAt)
        return '[日程草案]\n建议动作：回复“确认写入 #' + item.id + ' 明天下午三点”等具体时间。'
      const result = this.schedule.createEvent(
        {
          title: item.title,
          startAt: time.startAt,
          endAt: time.endAt,
          location: item.location,
          note: item.body,
          evidence: item.evidence ?? sourceEvidence(item.body, item.source || '收集箱', item),
          sourceModality: item.evidence ? 'image' : 'text',
          sourceMediaId: item.sourceMediaId,
          importSourceLabel: item.source,
          isDeadlineOnly: item.deadline !== undefined && !/开会|会议|参会|出发/.test(item.body),
          deadlineAt: item.deadline
        },
        { now }
      )
      if (!result.ok)
        return (
          '[日程草案]\n核心摘要：' +
          errorText(result.error.code) +
          '\n建议动作：核对日程或回复“确认写入 #' +
          item.id +
          ' 新时间”。'
        )
      item.eventId = result.data.eventId
      return '[已写入日程]\n核心摘要：' + item.title + ' · ' + stamp(result.data.event.startAt)
    }
    return undefined
  }

  poll(): void {
    const db = this.store.snapshot()
    const s = db.concierge ?? normalizeConcierge()
    const now = this.store.now()
    const shield = focused(s, db, now)
    const cards: string[] = []
    if (!shield && s.items.some((i) => i.buffered)) cards.push(digest(s))
    const once = (key: string, build: () => string) => {
      if (s.sent[key] !== undefined) return
      cards.push(build())
      s.sent[key] = now
    }
    for (const i of s.items) {
      if (i.done || shield) continue
      if (i.followAt !== undefined && i.followAt <= now)
        once(
          'wait:' + i.id,
          () =>
            '[进展督促]\n核心摘要：' +
            i.sender +
            ' 尚未回复「' +
            i.title +
            '」。\n建议动作：跟进 #' +
            i.id +
            '。\n快捷草稿：你好，想确认一下' +
            i.title +
            '的进展，方便时告诉我就好，谢谢。'
        )
      if (i.checkAt !== undefined && i.checkAt <= now)
        once('check:' + i.id + ':' + i.checkAt, () => {
          s.currentTask = i.title
          return (
            '[进展督促]\n核心摘要：「' +
            i.title +
            '」到检查点了。\n建议动作：现在做到哪一步？可回复“卡住了”或“已完成 #' +
            i.id +
            '”。'
          )
        })
    }
    for (const e of db.events.filter((e) => e.status === 'active' && !e.isDeadlineOnly)) {
      const key = e.eventId + ':' + e.startAt
      if (e.startAt > now && e.startAt - now <= 15 * MINUTE_MS && !/睡前复盘/.test(e.title))
        once('brief:' + key, () => brief(e, s))
      if (!shield && e.startAt <= now && e.endAt > now) {
        if (/睡前复盘/.test(e.title)) once('review:' + startOfDay(now), () => startReview(s, db, now))
        else if (/检查点|里程碑/.test(e.title))
          once('milestone:' + key, () => {
            s.currentTask = e.title
            return (
              '[进展督促]\n核心摘要：「' +
              e.title +
              '」到检查点了。\n建议动作：告诉我当前进展，卡住时可以直接说“卡住了”。'
            )
          })
      }
    }
    if (cards.length) this.save(s, cards)
  }
}
