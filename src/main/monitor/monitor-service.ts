import { createHash } from 'node:crypto'
import { sourceEvidence } from '../services/source-evidence'
import type { OcrResult } from '../providers/types'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  ConversationMessage,
  Goal,
  MessageMediaAttachment,
  PendingIntent,
  ScheduleEvent
} from '@shared/domain/types'
import {
  checkinPeriodLabel,
  createMonitorState,
  dueCheckinSlot,
  filterAutoScheduleCandidates,
  nextCheckinSlot,
  normalizeMonitorSettings,
  slotKeyOf,
  type DesktopMonitorSettings,
  type DesktopMonitorState,
  type MonitorActivityItem
} from '@shared/monitor/rules'
import { isFileListRow, stripFileList } from '@shared/monitor/file-list'
import {
  DAY_MS,
  MINUTE_MS,
  formatDateLabel,
  formatRange,
  formatTime,
  isDeadlineExpression,
  normalizeExpression,
  resolveDateOnlyFallback,
  resolveDeadlineAt,
  startOfDay,
  truncateToMinute
} from '@shared/time-kit'
import type { AppContext } from '../app-context'
import type { MonitorViewDto } from '@shared/ipc-contracts'
import { UI_TEXT } from '@shared/message-catalog'
import { LIMITS } from '@shared/schemas'
import type { ProactiveService } from '../proactive/proactive-service'
import type { IImageToTextProvider, ParsedCandidate } from '../providers/types'
import { captureDesktopScreen, type ScreenCaptureFn } from './screen-capture'
import { desktopReviewer, reviewDesktopTasks, reviewedInboxText } from './assistant-review'

const MAX_RECENT_LOGS = 20
const MAX_TRACKED_SLOTS = 30
const MAX_TRACKED_FINGERPRINTS = 200
const TEXT_DEDUP_WINDOW_MS = 180 * MINUTE_MS
const DESKTOP_SCAN_HINTS = [
  `这是一次电脑桌面截图扫描，请忽略「${UI_TEXT.appName}」自身窗口界面以及微信/通讯软件左侧列表的纯消息时间戳（如 14:30、昨天 17:59）。`,
  '文件列表、下载记录中的文件名、修改时间、类型和大小不是待办，不要据此推断安装、提交或报名。只有正文明确要求的事项才可安排，保留正文提到的附件名。',
  '若画面明确显示聊天或邮件，请在 extractedText 首行写可见的平台名与冒号，每条消息按“实际发件人：原文”分行，保留紧急请求和普通通知。不要猜测发件人或平台。',
  '重点提取聊天正文、群公告或网页中需要用户后续完成的未来事项，包括会议、活动、作业、考试、报名、问卷填写或教学评价等截止提醒（如“请同学们于12月18日前完成问卷填写”）。',
  '只要识别到具体待办或截止日期，就必须将 intentKind 设为 "schedule"，在 title 中写明简明事项（如“填写AI基础与应用教学评价问卷”），在 note 中尽量保留画面里可见的完整详细内容、平台/链接、操作步骤、提交要求与注意事项，并在 startExpression 原样保留截止表达（如“12月18日前”，不要省略“前”或“截止”）。'
] as const

export interface MonitorNoticeEvent {
  readonly kind: 'auto_scheduled' | 'detected' | 'checkin'
  readonly title: string
  readonly body: string
  readonly at: number
  readonly message: ConversationMessage
  readonly eventIds?: readonly string[]
}

export type MonitorView = MonitorViewDto

export interface MonitorScanResult {
  readonly status: 'scheduled' | 'detected' | 'unchanged' | 'no_schedule' | 'need_vision' | 'skipped' | 'error'
  readonly summary: string
  readonly createdCount: number
  readonly details?: string
  readonly screenshot?: MessageMediaAttachment
}

interface PersistedMonitorFile {
  settings: DesktopMonitorSettings
  state: DesktopMonitorState
}

export interface DesktopMonitorServiceOptions {
  readonly ctx: AppContext
  readonly userDataDir: string
  readonly proactive?: ProactiveService
  readonly captureScreen?: ScreenCaptureFn
  readonly onNotice?: (notice: MonitorNoticeEvent) => void
}

function hashText(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase()
  return createHash('sha256').update(normalized, 'utf-8').digest('hex')
}

export class DesktopMonitorService {
  private readonly filePath: string
  private readonly captureScreen: ScreenCaptureFn
  private settings: DesktopMonitorSettings
  private state: DesktopMonitorState
  private isBackground = false
  private scanning = false
  private checkingIn = false

  constructor(private readonly options: DesktopMonitorServiceOptions) {
    this.filePath = join(options.userDataDir, 'monitor-state.json')
    this.captureScreen = options.captureScreen ?? captureDesktopScreen
    const loaded = this.loadPersisted()
    this.settings = loaded.settings
    this.state = loaded.state
  }

  private loadPersisted(): PersistedMonitorFile {
    if (!existsSync(this.filePath)) {
      return {
        settings: normalizeMonitorSettings(undefined),
        state: createMonitorState()
      }
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<PersistedMonitorFile>
      const stateRaw = raw.state
      return {
        settings: normalizeMonitorSettings(raw.settings),
        state: {
          ...createMonitorState(),
          ...(stateRaw ?? {}),
          sentCheckinSlots: Array.isArray(stateRaw?.sentCheckinSlots) ? stateRaw.sentCheckinSlots : [],
          scheduledFingerprints: Array.isArray(stateRaw?.scheduledFingerprints) ? stateRaw.scheduledFingerprints : [],
          recentLogs: Array.isArray(stateRaw?.recentLogs) ? stateRaw.recentLogs : []
        }
      }
    } catch {
      return {
        settings: normalizeMonitorSettings(undefined),
        state: createMonitorState()
      }
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      writeFileSync(tmp, JSON.stringify({ settings: this.settings, state: this.state }, null, 2), 'utf-8')
      renameSync(tmp, this.filePath)
    } catch {
      // Ignore write failures in constrained/temp test dirs
    }
  }

  setBackground(background: boolean): void {
    this.isBackground = background
  }

  view(): MonitorView {
    const now = this.options.ctx.clock()
    const access = this.options.ctx.aiAccess()
    const visionReady = access.vision.kind === 'ready'
    const next = nextCheckinSlot(this.settings, this.state, now)
    const nextCheckinLabel = next
      ? `${startOfDay(next.at) === startOfDay(now) ? '今天' : '明天'} ${next.slot}`
      : undefined
    // Review existing items without rewriting them or relying on the 20-entry log.
    const { events, concierge } = this.options.ctx.store.snapshot()
    const completed = new Set(concierge?.completedEvents)
    const fileListEvents = events
      .filter(event => event.status === 'active' && event.importSourceLabel === '桌面监听' &&
        event.sourceModality === 'image' && !completed.has(event.eventId) && isFileListRow(event.title))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ eventId, title, startAt }) => ({ eventId, title, startAt }))
    return {
      settings: this.settings,
      state: this.state,
      fileListEvents,
      reviewModel: desktopReviewer(access.text)?.model,
      isBackground: this.isBackground,
      visionReady,
      ...(nextCheckinLabel ? { nextCheckinLabel } : {})
    }
  }

  updateSettings(patch: Partial<DesktopMonitorSettings>): MonitorView {
    if (patch.assistantReview !== undefined && patch.assistantReview !== this.settings.assistantReview) {
      this.state = { ...this.state, lastImageHash: undefined, lastTextHash: undefined, lastTextHashAt: undefined }
    }
    this.settings = normalizeMonitorSettings({ ...this.settings, ...patch })
    this.persist()
    return this.view()
  }

  clearRecords(): { readonly logs: number } {
    const logs = this.state.recentLogs.length
    this.state = createMonitorState()
    this.persist()
    return { logs }
  }

  private appendLog(entry: MonitorActivityItem): void {
    this.state = {
      ...this.state,
      recentLogs: [entry, ...this.state.recentLogs].slice(0, MAX_RECENT_LOGS)
    }
  }

  pollConcierge(): void {
    try {
      this.options.ctx.concierge.poll()
    } catch {
      this.options.ctx.logger.failure('schedule.write_failed', 'E_STORE_WRITE_FAIL', 0)
    }
  }

  private routeInbox(
    text: string,
    hash: string,
    now: number,
    skipChatAppend?: boolean,
    quiet = false,
    originalText = text
  ): MonitorScanResult | undefined {
    const summary = this.options.ctx.concierge.receive(text, !skipChatAppend, quiet)
    if (!summary) return undefined
    this.state = { ...this.state, lastScanAt: now, lastImageHash: hash, lastTextHash: hashText(originalText),
      lastTextHashAt: now, lastScanSummary: summary, lastStatus: 'watching' }
    this.persist()
    return { status: 'detected', summary, createdCount: 0 }
  }

  pruneScreenshots(): void {
    this.options.ctx.screenshots.prune(
      this.options.ctx.store.snapshot().events,
      this.options.ctx.clock()
    )
  }

  async scanIfDue(): Promise<MonitorScanResult | undefined> {
    if (!this.settings.screenWatchEnabled) return undefined
    if (!this.isBackground) return undefined
    const now = this.options.ctx.clock()
    const proactive = this.options.proactive
    if (proactive && !proactive.canSend(now).allowed) return undefined
    const effectiveInterval = proactive
      ? proactive.effectiveMonitorInterval(this.settings.intervalMinutes)
      : this.settings.intervalMinutes
    const last = this.state.lastScanAt ?? 0
    if (now - last < effectiveInterval * MINUTE_MS) return undefined
    return this.scanNow({ force: false })
  }

  async scanNow(opts: { force?: boolean; skipChatAppend?: boolean } = {}): Promise<MonitorScanResult> {
    if (this.scanning) {
      return { status: 'skipped', summary: '正在扫描中，请稍候', createdCount: 0 }
    }
    this.scanning = true
    const now = this.options.ctx.clock()
    let tempFilePath: string | undefined

    try {
      const access = this.options.ctx.aiAccess()
      const vision = access.vision
      const reviewer = this.settings.assistantReview ? desktopReviewer(access.text) : undefined
      if (vision.kind !== 'ready') {
        const summary = '视觉识别未就绪，请先在「连接设置」中配置视觉模型（如智谱 GLM / Groq）或启用本地识别'
        this.state = {
          ...this.state,
          lastScanAt: now,
          lastStatus: 'need_vision',
          lastScanSummary: summary
        }
        this.persist()
        return { status: 'need_vision', summary, createdCount: 0 }
      }

      const capture = await this.captureScreen()
      if (!capture) {
        const summary = '未能获取当前桌面画面'
        this.state = { ...this.state, lastScanAt: now, lastStatus: 'error', lastScanSummary: summary }
        this.persist()
        return { status: 'error', summary, createdCount: 0 }
      }

      if (!opts.force && this.state.lastImageHash === capture.hash) {
        const summary = '桌面画面无变化，已跳过识别'
        this.state = { ...this.state, lastScanAt: now, lastStatus: 'watching', lastScanSummary: summary }
        this.persist()
        return { status: 'unchanged', summary, createdCount: 0 }
      }

      tempFilePath = this.options.ctx.tempFiles.stageBytes(
        `desktop-${now}.jpg`,
        capture.bytes,
        'image'
      )

      const ocrProvider = vision.provider as IImageToTextProvider
      let rawCandidates: PendingIntent[] | undefined
      let dedupText = ''
      let regions: OcrResult['regions']
      let screened: ReturnType<typeof screenTranscript> | undefined
      let resolvedViaSingleHop = false
      let routedResult: MonitorScanResult | undefined

      if (typeof ocrProvider.understandImage === 'function') {
        const directRes = await ocrProvider.understandImage(tempFilePath, capture.mimeType, {
          description:
            `请扫描这张电脑桌面截图，忽略「${UI_TEXT.appName}」自身界面与侧边栏聊天时间，提取微信/群聊/通知/网页中所有未来需要安排的日程、会议、作业、问卷或截止提醒。`,
          referenceTime: now,
          timeZone: this.options.ctx.timeZone,
          contextHints: [...DESKTOP_SCAN_HINTS]
        })
        const direct = directRes.ok ? directRes.data : undefined
        const transcript = screenTranscript(
          direct?.extractedText?.trim() || direct?.candidates.map(candidateTranscript).join('\n') || direct?.replyText || ''
        )
        regions = direct?.regions
        if (transcript.ignoredFiles) {
          // The model may already have turned a file timestamp into a plausible
          // task. Reparse only the surviving text, without scanning the image again.
          screened = transcript
        } else if (direct) {
          dedupText = transcript.text
          const textDigest = dedupText.length >= 4 ? hashText(dedupText) : undefined
          const recentlySameText =
            textDigest !== undefined &&
            this.state.lastTextHash === textDigest &&
            this.state.lastTextHashAt !== undefined &&
            now - this.state.lastTextHashAt < TEXT_DEDUP_WINDOW_MS
          if (!opts.force && recentlySameText) {
            const summary = '桌面文字与近期扫描一致，已跳过'
            this.state = {
              ...this.state,
              lastScanAt: now,
              lastImageHash: capture.hash,
              lastStatus: 'watching',
              lastScanSummary: summary
            }
            this.persist()
            return { status: 'unchanged', summary, createdCount: 0 }
          }
          const hasSchedule = direct.intentKind === 'schedule' && direct.candidates.length > 0
          // 自动安排开启时静默入箱，避免同一段群消息既出简报又出日程。
          if (!reviewer || !hasSchedule) {
            routedResult = this.routeInbox(dedupText, capture.hash, now, opts.skipChatAppend, hasSchedule && this.settings.autoSchedule)
          }
          // 专注盾牌期间只暂存，不擅自写日程。
          if (routedResult?.summary.startsWith('[专注暂存]')) return routedResult
          if (routedResult && !this.settings.autoSchedule) return routedResult
          if (hasSchedule) {
            rawCandidates = normalizeMonitorCandidates(direct.candidates, dedupText, now, direct.confidence)
            resolvedViaSingleHop = true
            this.state = {
              ...this.state,
              lastScanAt: now,
              lastImageHash: capture.hash,
              ...(textDigest ? { lastTextHash: textDigest, lastTextHashAt: now } : {}),
              lastStatus: 'watching'
            }
          }
        }
      }

      if (!resolvedViaSingleHop) {
        if (!screened) {
          const ocrResult = await ocrProvider.extract(tempFilePath, capture.mimeType)
          if (ocrResult.ok) {
            screened = screenTranscript(ocrResult.data.text)
            regions = ocrResult.data.regions
          }
        }

        const extractedText = screened?.text ?? ''
        if (extractedText.length < 4) {
          const summary = !screened ? '本次桌面文字提取未返回内容'
            : screened.ignoredFiles ? '已忽略文件列表，未发现需要安排的事项' : '桌面未检测到有效文字'
          this.state = {
            ...this.state,
            lastScanAt: now,
            lastImageHash: capture.hash,
            lastStatus: 'watching',
            lastScanSummary: summary
          }
          this.persist()
          return { status: 'no_schedule', summary, createdCount: 0 }
        }

        const textDigest = hashText(extractedText)
        const recentlySameText =
          this.state.lastTextHash === textDigest &&
          this.state.lastTextHashAt !== undefined &&
          now - this.state.lastTextHashAt < TEXT_DEDUP_WINDOW_MS
        if (!opts.force && recentlySameText) {
          const summary = '桌面文字与近期扫描一致，已跳过'
          this.state = {
            ...this.state,
            lastScanAt: now,
            lastImageHash: capture.hash,
            lastStatus: 'watching',
            lastScanSummary: summary
          }
          this.persist()
          return { status: 'unchanged', summary, createdCount: 0 }
        }

        if (!reviewer) routedResult = this.routeInbox(extractedText, capture.hash, now, opts.skipChatAppend)
        if (routedResult?.summary.startsWith('[专注暂存]')) return routedResult
        if (routedResult && !this.settings.autoSchedule) return routedResult
        const snippet = extractedText.slice(0, 2400)
        const parseResult = await this.options.ctx.parser.parse(
          {
            clientMessageId: `monitor_${now}_${Math.random().toString(36).slice(2, 8)}`,
            modality: 'text',
            parts: [{ kind: 'text', text: snippet }]
          },
          {
            fromScreen: true,
            referenceTime: now,
            timeZone: this.options.ctx.timeZone,
            contextHints: [...DESKTOP_SCAN_HINTS]
          }
        )

        this.state = {
          ...this.state,
          lastScanAt: now,
          lastImageHash: capture.hash,
          lastTextHash: textDigest,
          lastTextHashAt: now,
          lastStatus: 'watching'
        }

        if (!parseResult.ok || parseResult.data.intentKind !== 'schedule' || parseResult.data.candidates.length === 0) {
          if (reviewer && !routedResult) {
            routedResult = this.routeInbox(extractedText, capture.hash, now, opts.skipChatAppend)
            if (routedResult) return routedResult
          }
          const summary = '已扫描桌面，未发现需要安排的新日程'
          let fallbackShot: MessageMediaAttachment | undefined
          if (opts.force && extractedText.length >= 4) {
            const saved = this.options.ctx.screenshots.save({
              bytes: capture.bytes,
              mimeType: capture.mimeType,
              fileName: `desktop-${now}.jpg`,
              source: 'scan',
              contentText: extractedText,
              summary: extractedText.replace(/\s+/g, ' ').slice(0, 40),
              now
            })
            fallbackShot = saved.attachment
          }
          this.state = { ...this.state, lastScanSummary: summary }
          this.persist()
          if (routedResult) return routedResult
          return {
            status: 'no_schedule',
            summary,
            createdCount: 0,
            ...(fallbackShot ? { screenshot: fallbackShot } : {})
          }
        }

        dedupText = extractedText
        rawCandidates = enrichDateOnlyCandidates(parseResult.data.candidates, extractedText, now)
      }

      const eligible = () => filterAutoScheduleCandidates(
        rawCandidates ?? [],
        this.options.ctx.store.snapshot().events,
        this.state.scheduledFingerprints,
        this.options.ctx.clock()
      )
      let qualified = eligible()

      if (qualified.length === 0) {
        // 候选被过滤掉（已存在/时间不明确）时，仍把这段群消息收进管家收件箱，避免信息丢失。
        if (!routedResult && dedupText.length >= 4) {
          routedResult = this.routeInbox(dedupText, capture.hash, now, opts.skipChatAppend)
        }
        const summary = '已扫描桌面，发现的事项已存在或缺少明确未来时间'
        let fallbackShot: MessageMediaAttachment | undefined
        if (opts.force && dedupText.length >= 4) {
          const saved = this.options.ctx.screenshots.save({
            bytes: capture.bytes,
            mimeType: capture.mimeType,
            fileName: `desktop-${now}.jpg`,
            source: 'scan',
            contentText: dedupText,
            summary: dedupText.replace(/\s+/g, ' ').slice(0, 40),
            now
          })
          fallbackShot = saved.attachment
        }
        this.state = { ...this.state, lastScanSummary: summary }
        this.persist()
        if (routedResult) return routedResult
        return {
          status: 'no_schedule',
          summary,
          createdCount: 0,
          ...(fallbackShot ? { screenshot: fallbackShot } : {})
        }
      }

      if (reviewer) {
        // Wait for approval before notifying, archiving or sending anything to the inbox.
        const current = () => this.settings.assistantReview && this.options.ctx.aiAccess().revision === access.revision &&
          (opts.force || this.settings.screenWatchEnabled)
        const reviewed = current() ? await reviewDesktopTasks(qualified, reviewer.review) : undefined
        if (!reviewed || !current()) {
          const summary = '助手 AI 复核未完成，本次未添加日程，可重新扫描'
          this.state = { ...this.state, lastStatus: 'error', lastScanSummary: summary,
            lastImageHash: undefined, lastTextHash: undefined, lastTextHashAt: undefined }
          this.persist()
          return { status: 'error', summary, createdCount: 0 }
        }
        // An event may have been added or become stale while the model was running.
        const approved = new Set(reviewed.map(item => item.fingerprint))
        const selected = eligible().filter(item => approved.has(item.fingerprint))
        if (!selected.length) {
          const summary = '助手 AI 复核后，未发现需要安排的新事项'
          this.state = { ...this.state, lastScanSummary: summary }
          this.persist()
          return { status: 'no_schedule', summary, createdCount: 0 }
        }
        const inboxText = reviewedInboxText(dedupText, qualified, selected)
        qualified = selected
        if (inboxText) {
          routedResult = this.routeInbox(inboxText, capture.hash, now, opts.skipChatAppend, this.settings.autoSchedule, dedupText)
          if (routedResult && (!this.settings.autoSchedule || routedResult.summary.startsWith('[专注暂存]'))) return routedResult
        }
      }

      const maxCandidateEndAt = qualified
        .slice(0, 3)
        .reduce((max, item) => Math.max(max, item.endAt), 0)
      const savedShot = this.options.ctx.screenshots.save({
        bytes: capture.bytes,
        mimeType: capture.mimeType,
        fileName: `desktop-${now}.jpg`,
        source: opts.force ? 'scan' : 'monitor',
        contentText: dedupText || qualified.map((item) => item.title).join('\n'),
        summary: qualified
          .slice(0, 2)
          .map((item) => item.title)
          .join(' / '),
        ...(maxCandidateEndAt > now ? { expiresAt: maxCandidateEndAt } : {}),
        now
      })
      const screenshotId = savedShot.record.screenshotId

      const createdLines: string[] = []
      const createdIds: string[] = []
      const newFingerprints: string[] = []

      for (const candidate of qualified.slice(0, 3)) {
        if (this.settings.autoSchedule) {
          const outcome = this.options.ctx.scheduleService.createEvent(
            {
              title: candidate.title,
              startAt: candidate.startAt,
              endAt: candidate.endAt,
              ...(candidate.location ? { location: candidate.location } : {}),
              note: candidate.note ? `${candidate.note}（后台桌面监听自动安排）` : '由后台桌面监听自动识别安排',
              ...(candidate.isDeadlineOnly ? { isDeadlineOnly: true } : {}),
              ...(candidate.deadlineAt !== undefined ? { deadlineAt: candidate.deadlineAt } : {}),
              sourceModality: 'image',
              importSourceLabel: '桌面监听',
              evidence: sourceEvidence(dedupText, '桌面截图', candidate, undefined, savedShot.deduplicated ? undefined : regions),
              sourceMediaId: screenshotId
            },
            { allowConflict: true, allowPast: false, now }
          )
          if (outcome.ok) {
            createdIds.push(outcome.data.eventId)
            newFingerprints.push(candidate.fingerprint)
            const timeDesc = `${formatDateLabel(candidate.startAt)} ${formatRange(candidate.startAt, candidate.endAt)}`
            const locDesc = candidate.location ? ` · ${candidate.location}` : ''
            const conflictDesc = outcome.data.conflicts.length > 0 ? '（注意：与已有安排重叠）' : ''
            createdLines.push(`• ${candidate.title}（${timeDesc}${locDesc}）${conflictDesc}`)
            this.appendLog({
              id: `mon_${now}_${outcome.data.eventId}`,
              at: now,
              kind: 'auto_scheduled',
              summary: `自动安排：${candidate.title}（${timeDesc}）`,
              eventId: outcome.data.eventId,
              screenshotId
            })
          }
        } else {
          newFingerprints.push(candidate.fingerprint)
          const timeDesc = `${formatDateLabel(candidate.startAt)} ${formatRange(candidate.startAt, candidate.endAt)}`
          createdLines.push(`• ${candidate.title}（${timeDesc}）`)
          this.appendLog({
            id: `mon_det_${now}_${Math.random().toString(36).slice(2, 6)}`,
            at: now,
            kind: 'detected',
            summary: `发现待办：${candidate.title}（${timeDesc}）`,
            screenshotId
          })
        }
      }

      if (createdIds.length > 0) {
        this.options.ctx.screenshots.enrich(screenshotId, {
          eventIds: createdIds,
          ...(maxCandidateEndAt > now ? { expiresAt: maxCandidateEndAt } : {}),
          now
        })
      }

      if (createdLines.length === 0) {
        const summary = '已扫描桌面，未写入新日程'
        this.state = { ...this.state, lastScanSummary: summary }
        this.persist()
        return { status: 'no_schedule', summary, createdCount: 0, screenshot: savedShot.attachment }
      }

      this.state = {
        ...this.state,
        scheduledFingerprints: [...this.state.scheduledFingerprints, ...newFingerprints].slice(
          -MAX_TRACKED_FINGERPRINTS
        ),
        lastScanSummary: (reviewer ? '助手 AI 复核后，' : '') + (this.settings.autoSchedule
          ? `已自动安排 ${createdIds.length} 项日程`
          : `发现 ${createdLines.length} 项可安排日程`)
      }
      this.persist()

      const header = this.settings.autoSchedule
        ? `我在后台监听桌面时，发现有需要安排的事情，已自动为你写入日程：\n${createdLines.join('\n')}\n如需修改时间或取消，直接告诉我即可。`
        : `我在后台监听桌面时，发现以下可能需要安排的事情：\n${createdLines.join('\n')}\n回复我即可帮你正式写入日程。`

      const message: ConversationMessage = {
        messageId: `msg_mon_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        role: 'assistant',
        content: header,
        modality: 'image',
        createdAt: now,
        status: 'parsed',
        ...(createdIds[0] ? { relatedEventId: createdIds[0] } : {}),
        sourceLabel: this.settings.autoSchedule ? '桌面监听 · 自动安排' : '桌面监听 · 发现事项',
        media: [savedShot.attachment]
      }
      if (!opts.skipChatAppend) {
        if (!opts.force) {
          this.options.proactive?.recordDelivered('monitor_scan', now)
        }
        this.options.ctx.conversationRepo.appendMessage(message)
        this.options.ctx.events.emit('conversation-changed', { revision: this.options.ctx.store.revision })

        this.options.onNotice?.({
          kind: this.settings.autoSchedule ? 'auto_scheduled' : 'detected',
          title: this.settings.autoSchedule
            ? `桌面监听已自动安排 ${createdIds.length} 项日程`
            : `桌面监听发现 ${createdLines.length} 项待安排事项`,
          body: createdLines[0]?.replace(/^•\s*/, '') ?? header,
          at: now,
          message,
          eventIds: createdIds
        })
      }

      return {
        status: this.settings.autoSchedule ? 'scheduled' : 'detected',
        summary: this.state.lastScanSummary ?? '已完成扫描',
        createdCount: createdIds.length,
        details: createdLines.join('\n'),
        screenshot: savedShot.attachment
      }
    } catch {
      const summary = '本次桌面扫描发生异常，稍后会自动重试'
      this.state = { ...this.state, lastScanAt: now, lastStatus: 'error', lastScanSummary: summary }
      this.persist()
      return { status: 'error', summary, createdCount: 0 }
    } finally {
      if (tempFilePath) {
        this.options.ctx.tempFiles.release(tempFilePath)
      }
      this.scanning = false
    }
  }

  async runDueCheckin(now = this.options.ctx.clock()): Promise<boolean> {
    if (this.checkingIn) return false
    const slot = dueCheckinSlot(this.settings, this.state, now)
    if (!slot) return false
    if (this.options.proactive && !this.options.proactive.tryConsume('monitor_checkin', now)) {
      return false
    }
    await this.triggerCheckin(slot, now, true)
    return true
  }

  async runCheckinNow(slot?: string): Promise<MonitorNoticeEvent> {
    const now = this.options.ctx.clock()
    const effectiveSlot =
      slot ??
      `${String(new Date(now).getHours()).padStart(2, '0')}:${String(new Date(now).getMinutes()).padStart(2, '0')}`
    return this.triggerCheckin(effectiveSlot, now, false)
  }

  private async triggerCheckin(slot: string, now: number, recordSlot: boolean): Promise<MonitorNoticeEvent> {
    this.checkingIn = true
    try {
      const snapshot = this.options.ctx.store.snapshot()
      const content = buildCheckinMessage(slot, snapshot.events, snapshot.goals, now)
      const period = checkinPeriodLabel(slot)

      const message: ConversationMessage = {
        messageId: `msg_checkin_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        role: 'assistant',
        content,
        modality: 'text',
        createdAt: now,
        status: 'parsed',
        sourceLabel: `定时询问 · ${slot}`
      }
      this.options.ctx.conversationRepo.appendMessage(message)
      this.options.ctx.events.emit('conversation-changed', { revision: this.options.ctx.store.revision })

      const key = slotKeyOf(now, slot)
      const nextSlots = recordSlot
        ? Array.from(new Set([...this.state.sentCheckinSlots, key])).slice(-MAX_TRACKED_SLOTS)
        : this.state.sentCheckinSlots

      this.state = {
        ...this.state,
        lastCheckinAt: now,
        sentCheckinSlots: nextSlots
      }
      this.appendLog({
        id: `chk_${now}_${slot}`,
        at: now,
        kind: 'checkin',
        summary: `${period} ${slot} 例行询问已发送`
      })
      this.persist()

      const notice: MonitorNoticeEvent = {
        kind: 'checkin',
        title: `${period}好 · ${slot} 日程例行询问`,
        body: '有新的日程需要添加吗？点击查看最近需要完成的事情并回复。',
        at: now,
        message
      }
      this.options.onNotice?.(notice)
      return notice
    } finally {
      this.checkingIn = false
    }
  }
}

export function buildCheckinMessage(
  slot: string,
  events: readonly ScheduleEvent[],
  goals: readonly Goal[],
  now: number
): string {
  const period = checkinPeriodLabel(slot)
  const greeting =
    period === '上午'
      ? `上午好（${slot}）！现在是例行询问时间：今天或近期有没有新的日程需要我帮你添加？`
      : period === '下午'
        ? `下午好（${slot}）！例行询问一下：下午和明天有没有新的会议、待办或日程需要添加？`
        : `晚上好（${slot}）！晚间例行询问：明天或接下来几天还有新的日程需要提前帮你安排吗？`

  const upcoming = events
    .filter((event) => event.status === 'active' && event.endAt > now && event.startAt <= now + 2 * DAY_MS)
    .sort((a, b) => a.startAt - b.startAt)
    .slice(0, 5)

  const activeGoals = goals
    .filter((goal) => goal.status === 'active')
    .sort((a, b) => a.nextRunAt - b.nextRunAt)
    .slice(0, 3)

  const sections: string[] = [greeting]

  if (upcoming.length > 0) {
    const lines = upcoming.map((event) => {
      const dayLabel = startOfDay(event.startAt) === startOfDay(now) ? '今天' : formatDateLabel(event.startAt)
      const loc = event.location ? ` · ${event.location}` : ''
      return `• ${dayLabel} ${formatTime(event.startAt)} ${event.title}${loc}`
    })
    sections.push(`最近 48 小时需要完成的事情：\n${lines.join('\n')}`)
  } else {
    sections.push('最近 48 小时暂时没有已排定的日程。')
  }

  if (activeGoals.length > 0) {
    const goalLines = activeGoals.map(
      (goal) =>
        `• 「${goal.title}」当前进度 ${goal.progress}%${goal.nextStep ? `（下一步：${goal.nextStep}）` : ''}`
    )
    sections.push(`正在跟进的目标：\n${goalLines.join('\n')}`)
  }

  sections.push('如果有新安排，直接发给我一句话，我立刻帮你记进日程。')
  return sections.join('\n\n')
}

function candidateTranscript({ sourceText, title = '', startExpression = '' }: ParsedCandidate): string {
  // Don't append a second clock to a file row when the model omits extractedText.
  return sourceText || (isFileListRow(title) ? title : [title, startExpression].filter(Boolean).join(' '))
}

function normalizeMonitorCandidates(
  rawCandidates: readonly ParsedCandidate[],
  rawContext: string,
  now: number,
  confidence: number
): PendingIntent[] {
  const preferDayBefore = isDeadlineExpression(rawContext)
  return rawCandidates.map((candidate) => {
    const title = (candidate.title ?? '').trim()
    const startExpr = candidate.startExpression?.trim() ?? ''
    const endExpr = candidate.endExpression?.trim() ?? ''
    const expr =
      startExpr && endExpr && !startExpr.includes(endExpr) ? `${startExpr}到${endExpr}` : startExpr
    const normalized = expr ? normalizeExpression(expr, now) : undefined
    let startAt = normalized?.startAt
    let endAt = normalized?.endAt

    const deadlineHint = preferDayBefore || isDeadlineExpression(startExpr || title || rawContext)
    const isDeadlineOnly =
      !normalized?.explicitEnd && !normalized?.durationFound && (normalized?.isDeadline === true || deadlineHint)
    let deadlineAt = normalized?.deadlineAt

    if (startAt === undefined) {
      const fallback =
        (expr ? resolveDateOnlyFallback(expr, now, deadlineHint) : undefined) ??
        resolveDateOnlyFallback(title, now, deadlineHint) ??
        resolveDateOnlyFallback(rawContext, now, deadlineHint)
      if (fallback) {
        startAt = fallback.startAt
        endAt = fallback.endAt
      }
    }
    if (isDeadlineOnly && deadlineAt === undefined && startAt !== undefined) {
      deadlineAt =
        (expr ? resolveDeadlineAt(expr, now) : undefined) ??
        resolveDeadlineAt(title, now) ??
        resolveDeadlineAt(rawContext, now) ??
        endAt ??
        startAt
    }

    // A 24:00 deadline is stored at the last minute of its stated date.
    if (isDeadlineOnly && startAt !== undefined && deadlineAt !== undefined && startAt > deadlineAt) {
      if (endAt !== undefined) endAt -= startAt - deadlineAt
      startAt = deadlineAt
    }

    return {
      title: title.slice(0, 50),
      ...(startAt !== undefined ? { startAt: truncateToMinute(startAt) } : {}),
      ...(endAt !== undefined ? { endAt: truncateToMinute(endAt) } : {}),
      ...(candidate.location?.trim() ? { location: candidate.location.trim().slice(0, 100) } : {}),
      ...(candidate.note?.trim() ? { note: candidate.note.trim().slice(0, LIMITS.noteChars) } : {}),
      ...(isDeadlineOnly && startAt !== undefined ? { isDeadlineOnly: true } : {}),
      ...(isDeadlineOnly && deadlineAt !== undefined ? { deadlineAt: truncateToMinute(deadlineAt) } : {}),
      sourceModality: 'image',
      originalText: candidate.sourceText || [title, startExpr].filter(Boolean).join(' '),
      missingFields: startAt === undefined ? ['startAt', 'duration'] : [],
      confidence
    }
  })
}

function enrichDateOnlyCandidates(
  candidates: readonly PendingIntent[],
  extractedText: string,
  now: number
): PendingIntent[] {
  const preferDayBefore = isDeadlineExpression(extractedText)
  return candidates.map((candidate) => {
    if (candidate.startAt !== undefined) return candidate
    const deadlineHint = preferDayBefore || isDeadlineExpression(candidate.originalText || candidate.title)
    const fallback =
      resolveDateOnlyFallback(candidate.originalText, now, deadlineHint) ??
      resolveDateOnlyFallback(candidate.title, now, deadlineHint) ??
      resolveDateOnlyFallback(extractedText, now, deadlineHint)
    if (!fallback) return candidate
    const deadlineAt = deadlineHint
      ? (resolveDeadlineAt(candidate.originalText, now) ??
        resolveDeadlineAt(candidate.title, now) ??
        resolveDeadlineAt(extractedText, now) ??
        fallback.endAt)
      : undefined
    return {
      ...candidate,
      startAt: truncateToMinute(fallback.startAt),
      endAt: truncateToMinute(fallback.endAt),
      ...(deadlineHint ? { isDeadlineOnly: true } : {}),
      ...(deadlineAt !== undefined ? { deadlineAt: truncateToMinute(deadlineAt) } : {}),
      missingFields: [],
      confidence: Math.max(candidate.confidence, 0.85)
    }
  })
}

function screenTranscript(input: string) {
  // Restore clocks broken by unread badges (e.g. 24：#5 00) before matching columns.
  const original = input
    .replace(/(\d{1,2})\s*[:：]\s*#\d+\s*(\d{2})/g, '$1:$2')
    .replace(/(^|[\s：:（(【])\s*#\d+\s*/g, '$1')
    .replace(/\s+#\d+(?=\s|$)/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  const text = stripFileList(original)
  return { text, ignoredFiles: text !== original }
}

export function sanitizeScreenText(text: string): string {
  return screenTranscript(text).text
}
