import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { containsSensitiveText, modelExcerpt } from '@shared/privacy'
import { dirname, join } from 'node:path'
import { dateKey } from '@shared/care/schedule'
import { errorText } from '@shared/message-catalog'
import {
  RESCUE_COOLDOWN_MS,
  buildLocalKickoffPack,
  classifyFragment,
  composeRescueNote,
  createInitialMindState,
  detectCrystals,
  detectDistressSignal,
  extractMicroWinFromText,
  extractSemanticTokens,
  findSerendipitySparks,
  initialOrbPosition,
  isKickoffDue,
  isStruggleText,
  normalizeMindSettings,
  relaxOrbPositions,
  selectRescueWin
} from '@shared/mind/engine'
import type {
  CrystalCard,
  KickoffPack,
  MindDropInput,
  MindEventNotice,
  MindFragment,
  MindSettings,
  MindState,
  MindView,
  RescueNote,
  SerendipitySpark
} from '@shared/mind/types'
import { MINUTE_MS, formatDateLabel, formatTime } from '@shared/time-kit'
import type { ResolvedAccess } from '../ai/provider-resolver'
import type { DataStore } from '../storage/data-store'
import type { TempFileManager } from '../temp-file-manager'
import type {
  IImageToTextProvider,
  ISpeechToTextProvider,
  ITextUnderstandingProvider
} from '../providers/types'

const MAX_FRAGMENTS = 180
const MAX_CRYSTALS = 40
const MAX_SPARKS = 40
const MAX_KICKOFFS = 14
const MAX_WINS = 120
const MAX_RESCUES = 30

function privateFragment(fragment: MindFragment): boolean {
  return !!fragment.localOnly || !!fragment.imageDataUrl || fragment.kind === 'image' || fragment.kind === 'voice' ||
    containsSensitiveText(fragment.content)
}

export interface MindContextDeps {
  readonly store: DataStore
  readonly tempFiles: TempFileManager
  readonly clock: () => number
  aiAccess(): ResolvedAccess
}

export interface MindServiceOptions {
  readonly ctx: MindContextDeps
  readonly userDataDir: string
  readonly onEvent?: (notice: MindEventNotice) => void
}

export class MindService {
  private readonly filePath: string
  private state: MindState
  private sweeping = false
  private kickingOff = false

  constructor(private readonly options: MindServiceOptions) {
    this.filePath = join(options.userDataDir, 'mind-state.json')
    this.state = this.load()
  }

  private load(): MindState {
    if (!existsSync(this.filePath)) return createInitialMindState()
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<MindState>
      const base = createInitialMindState(raw.settings)
      return {
        ...base,
        fragments: Array.isArray(raw.fragments) ? raw.fragments : [],
        crystals: Array.isArray(raw.crystals) ? raw.crystals : [],
        sparks: Array.isArray(raw.sparks) ? raw.sparks : [],
        kickoffPacks: Array.isArray(raw.kickoffPacks) ? raw.kickoffPacks : [],
        wins: Array.isArray(raw.wins) ? raw.wins : [],
        rescues: Array.isArray(raw.rescues) ? raw.rescues : [],
        lastSweepAt: typeof raw.lastSweepAt === 'number' ? raw.lastSweepAt : undefined,
        lastKickoffDateKey: typeof raw.lastKickoffDateKey === 'string' ? raw.lastKickoffDateKey : undefined,
        lastRescueAt: typeof raw.lastRescueAt === 'number' ? raw.lastRescueAt : undefined,
        recentDistressTimestamps: Array.isArray(raw.recentDistressTimestamps)
          ? raw.recentDistressTimestamps
          : []
      }
    } catch {
      return createInitialMindState()
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8')
      renameSync(tmp, this.filePath)
    } catch {
      // Ignore write failures in constrained/temp test dirs
    }
  }

  view(): MindView {
    const activeSparks = this.state.sparks
      .filter((s) => !s.dismissedAt)
      .slice(-6)
      .reverse()
    const latestKickoff = this.state.kickoffPacks[this.state.kickoffPacks.length - 1]
    const activeRescue = [...this.state.rescues]
      .reverse()
      .find((r) => !r.dismissedAt)
    const visibleCrystals = this.state.crystals
      .filter((c) => c.status !== 'archived')
      .slice()
      .reverse()

    return {
      settings: this.state.settings,
      fragments: this.state.fragments,
      crystals: visibleCrystals,
      activeSparks,
      ...(latestKickoff ? { latestKickoff } : {}),
      ...(activeRescue ? { activeRescue } : {}),
      winCount: this.state.wins.length,
      ...(this.state.lastSweepAt !== undefined ? { lastSweepAt: this.state.lastSweepAt } : {})
    }
  }

  updateSettings(patch: Partial<MindSettings>): MindView {
    this.state = {
      ...this.state,
      settings: normalizeMindSettings({ ...this.state.settings, ...patch })
    }
    this.persist()
    return this.view()
  }

  clearRecords(): { readonly fragments: number } {
    const fragments = this.state.fragments.length
    this.state = createInitialMindState(this.state.settings)
    this.persist()
    return { fragments }
  }

  async dropFragment(input: MindDropInput): Promise<{
    readonly view: MindView
    readonly fragment: MindFragment
    readonly emitted: readonly MindEventNotice[]
  }> {
    const { tempFilePath } = input
    if (tempFilePath !== undefined && !this.options.ctx.tempFiles.isManagedPath(tempFilePath)) {
      throw new Error(errorText('E_VALIDATION_FAILED'))
    }
    const now = this.options.ctx.clock()
    let rawText = (input.text ?? '').trim()
    let modalityHint: 'image' | 'voice' | undefined

    try {
      if (tempFilePath) {
        const mime = input.mimeType ?? ''
        const access = this.options.ctx.aiAccess()
        if (mime.startsWith('image/')) {
          modalityHint = 'image'
          if (access.vision.kind === 'ready') {
            const visionProvider = access.vision.provider as IImageToTextProvider
            const ocr = await visionProvider.extract(tempFilePath, mime)
            if (ocr.ok && ocr.data.text.trim().length > 0) {
              rawText = rawText ? `${rawText}\n${ocr.data.text.trim()}` : ocr.data.text.trim()
            }
          }
          if (!rawText) rawText = '随手定格的屏幕瞬间'
        } else {
          modalityHint = 'voice'
          if (access.asr.kind === 'ready') {
            const asrProvider = access.asr.provider as ISpeechToTextProvider
            const tr = await asrProvider.transcribe(tempFilePath, input.durationMs ?? 5_000)
            if (tr.ok && tr.data.text.trim().length > 0) {
              rawText = rawText ? `${rawText}\n${tr.data.text.trim()}` : tr.data.text.trim()
            }
          }
          if (!rawText) rawText = `语音碎片（${Math.max(1, Math.round((input.durationMs ?? 2000) / 1000))}秒）`
        }
      } else if (input.imageDataUrl) {
        modalityHint = 'image'
        if (!rawText) rawText = '随手贴进来的画面'
      }
    } finally {
      if (tempFilePath) {
        this.options.ctx.tempFiles.release(tempFilePath)
      }
    }

    if (!rawText) rawText = '未命名碎片'

    const fragmentId = `frg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const cls = classifyFragment(rawText, modalityHint)
    const tokens = extractSemanticTokens(rawText)
    const pos = initialOrbPosition(fragmentId)

    const fragment: MindFragment = {
      fragmentId,
      kind: cls.kind,
      content: rawText.slice(0, 2000),
      ...(modalityHint ? { localOnly: true } : {}),
      ...(input.imageDataUrl ? { imageDataUrl: input.imageDataUrl } : {}),
      ...(cls.url ? { url: cls.url } : {}),
      tokens,
      polarity: cls.polarity,
      source: 'darkroom',
      createdAt: now,
      x: pos.x,
      y: pos.y,
      hue: cls.hue
    }

    const nextFragments = relaxOrbPositions([...this.state.fragments, fragment].slice(-MAX_FRAGMENTS))
    this.state = { ...this.state, fragments: nextFragments }

    const emitted: MindEventNotice[] = []

    // Silently record micro-win or check distress rescue
    const rescueNotice = this.processWinAndDistress(rawText, 'darkroom', now, input.imageDataUrl)
    if (rescueNotice) {
      emitted.push(rescueNotice)
    }

    // Immediate incremental serendipity / crystallization check
    if (!this.sweeping) {
      this.sweeping = true
      try {
        const sweepNotices = await this.evaluateCollisions(false, now)
        emitted.push(...sweepNotices)
      } finally {
        this.sweeping = false
      }
    }

    this.persist()
    for (const notice of emitted) {
      this.options.onEvent?.(notice)
    }

    const stored = this.state.fragments.find((f) => f.fragmentId === fragmentId) ?? fragment
    return { view: this.view(), fragment: stored, emitted }
  }

  /** Called silently after normal conversation turns without slowing user replies. */
  observeConversationTurn(userText: string, now = this.options.ctx.clock()): void {
    const trimmed = userText.trim()
    if (trimmed.length < 4) return

    const cls = classifyFragment(trimmed)
    // Only record meaningful thoughts/errors/links/wins from chat into the ambient pool
    if (cls.kind === 'error' || cls.kind === 'link' || cls.polarity !== 'neutral' || trimmed.length >= 24) {
      const fragmentId = `frg_c_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      const pos = initialOrbPosition(fragmentId)
      const fragment: MindFragment = {
        fragmentId,
        kind: cls.kind,
        content: trimmed.slice(0, 1200),
        ...(cls.url ? { url: cls.url } : {}),
        tokens: extractSemanticTokens(trimmed),
        polarity: cls.polarity,
        source: 'conversation',
        createdAt: now,
        x: pos.x,
        y: pos.y,
        hue: cls.hue
      }
      this.state = {
        ...this.state,
        fragments: relaxOrbPositions([...this.state.fragments, fragment].slice(-MAX_FRAGMENTS))
      }
    }

    const rescueNotice = this.processWinAndDistress(trimmed, 'conversation', now)
    this.persist()
    if (rescueNotice) {
      this.options.onEvent?.(rescueNotice)
    }
  }

  private processWinAndDistress(
    text: string,
    source: 'conversation' | 'darkroom',
    now: number,
    imageDataUrl?: string
  ): MindEventNotice | undefined {
    if (!this.state.settings.microWinsEnabled) return undefined

    const win = extractMicroWinFromText(text, source, now, imageDataUrl)
    if (win) {
      this.state = {
        ...this.state,
        wins: [...this.state.wins, win].slice(-MAX_WINS)
      }
      // Completely silent when collecting wins — never emit a congratulatory popup!
      return undefined
    }

    const prunedStruggles = this.state.recentDistressTimestamps.filter((ts) => now - ts <= 30 * MINUTE_MS)
    const nextStruggles = isStruggleText(text) ? [...prunedStruggles, now] : prunedStruggles

    const reason = detectDistressSignal(text, prunedStruggles, now)
    this.state = { ...this.state, recentDistressTimestamps: nextStruggles }

    if (!reason) return undefined

    const onCooldown =
      this.state.lastRescueAt !== undefined && now - this.state.lastRescueAt < RESCUE_COOLDOWN_MS
    if (onCooldown) return undefined

    const chosenWin = selectRescueWin(this.state.wins, now)
    if (!chosenWin) return undefined

    const rescue = composeRescueNote(chosenWin, reason, now)
    const updatedWins = this.state.wins.map((w) =>
      w.winId === chosenWin.winId
        ? { ...w, rescueCount: w.rescueCount + 1, lastRescuedAt: now }
        : w
    )
    this.state = {
      ...this.state,
      wins: updatedWins,
      rescues: [...this.state.rescues, rescue].slice(-MAX_RESCUES),
      lastRescueAt: now
    }

    return {
      kind: 'rescue',
      title: '给你的手写急救便签',
      body: rescue.handwrittenNote,
      at: now,
      rescue
    }
  }

  async runCollisionSweep(opts: { force?: boolean } = {}): Promise<{
    readonly view: MindView
    readonly sparksAdded: number
    readonly crystalsAdded: number
  }> {
    if (this.sweeping) {
      return { view: this.view(), sparksAdded: 0, crystalsAdded: 0 }
    }
    this.sweeping = true
    try {
      const now = this.options.ctx.clock()
      const notices = await this.evaluateCollisions(opts.force === true, now)
      this.state = { ...this.state, lastSweepAt: now }
      this.persist()
      for (const notice of notices) {
        this.options.onEvent?.(notice)
      }
      return {
        view: this.view(),
        sparksAdded: notices.filter((n) => n.kind === 'serendipity').length,
        crystalsAdded: notices.filter((n) => n.kind === 'crystal').length
      }
    } finally {
      this.sweeping = false
    }
  }

  private async evaluateCollisions(force: boolean, now: number): Promise<MindEventNotice[]> {
    const emitted: MindEventNotice[] = []
    const textAccess = this.options.ctx.aiAccess().text
    const textProvider =
      textAccess.kind === 'ready' ? (textAccess.provider as ITextUnderstandingProvider) : undefined

    // 1. Serendipity Engine: stitch older ideas/notes to newer errors/struggles
    if (this.state.settings.serendipityEnabled) {
      const rawSparks = findSerendipitySparks(
        this.state.fragments,
        this.state.sparks,
        now,
        force ? { minGapMs: 0, maxNew: 2 } : { maxNew: 1 }
      )
      const enrichedSparks: SerendipitySpark[] = []
      for (const spark of rawSparks) {
        let finalMessage = spark.message
        if (textProvider?.stitchSerendipity) {
          const olderFrag = this.state.fragments.find((f) => f.fragmentId === spark.olderFragmentId)
          const newerFrag = this.state.fragments.find((f) => f.fragmentId === spark.newerFragmentId)
          if (olderFrag && newerFrag && !privateFragment(olderFrag) && !privateFragment(newerFrag)) {
            const res = await textProvider
              .stitchSerendipity({
                older: olderFrag.content.slice(0, 200),
                newer: newerFrag.content.slice(0, 200),
                olderAgeLabel: spark.olderAgeLabel,
                sharedConcepts: spark.sharedConcepts
              })
              .catch(() => undefined)
            if (res?.ok && res.data.message.trim().length > 4) {
              finalMessage = res.data.message.trim()
            }
          }
        }
        const finalSpark: SerendipitySpark = { ...spark, message: finalMessage }
        enrichedSparks.push(finalSpark)
        emitted.push({
          kind: 'serendipity',
          title: '灵感碎片缝合 · 发现跨时关联',
          body: finalMessage,
          at: now,
          spark: finalSpark
        })
      }
      if (enrichedSparks.length > 0) {
        this.state = {
          ...this.state,
          sparks: [...this.state.sparks, ...enrichedSparks].slice(-MAX_SPARKS)
        }
      }
    }

    // 2. Ambient Crystallization: converge 3+ un-crystallized fragments into a revealed card
    if (this.state.settings.crystallizationEnabled) {
      const rawCrystals = detectCrystals(this.state.fragments, this.state.crystals, now)
      if (rawCrystals.length > 0) {
        const revealed: CrystalCard[] = []
        const assignedMap = new Map<string, string>()
        for (const card of rawCrystals) {
          let title = card.title
          let synthesis = card.synthesis
          if (textProvider?.synthesizeCrystal && !this.state.fragments.some(fragment =>
            card.fragmentIds.includes(fragment.fragmentId) && privateFragment(fragment))) {
            const memberTexts = card.fragmentIds
              .map((id) => this.state.fragments.find((f) => f.fragmentId === id)?.content)
              .filter((s): s is string => Boolean(s))
              .slice(0, 5)
            const res = await textProvider
              .synthesizeCrystal({
                fragments: memberTexts,
                keywords: card.keywords
              })
              .catch(() => undefined)
            if (res?.ok) {
              title = res.data.title.trim() || title
              synthesis = res.data.synthesis.trim() || synthesis
            }
          }
          const finalCard: CrystalCard = { ...card, title, synthesis }
          revealed.push(finalCard)
          for (const fid of finalCard.fragmentIds) {
            assignedMap.set(fid, finalCard.crystalId)
          }
          emitted.push({
            kind: 'crystal',
            title: `灵感显影 · ${finalCard.title}`,
            body: finalCard.synthesis,
            at: now,
            crystal: finalCard
          })
        }

        const updatedFragments = this.state.fragments.map((f) => {
          const cid = assignedMap.get(f.fragmentId)
          return cid ? { ...f, crystalId: cid } : f
        })
        this.state = {
          ...this.state,
          fragments: updatedFragments,
          crystals: [...this.state.crystals, ...revealed].slice(-MAX_CRYSTALS)
        }
      }
    }

    return emitted
  }

  async runDueKickoff(now = this.options.ctx.clock()): Promise<boolean> {
    if (this.kickingOff) return false
    if (!isKickoffDue(this.state.settings, this.state.lastKickoffDateKey, now)) return false
    await this.buildAndStoreKickoff(now, true)
    return true
  }

  async generateKickoffNow(): Promise<{ readonly view: MindView; readonly pack: KickoffPack }> {
    const view = this.view()
    if (this.kickingOff && view.latestKickoff) {
      return { view, pack: view.latestKickoff }
    }
    const now = this.options.ctx.clock()
    const pack = await this.buildAndStoreKickoff(now, false)
    return { view: this.view(), pack }
  }

  private async buildAndStoreKickoff(now: number, recordDateKey: boolean): Promise<KickoffPack> {
    this.kickingOff = true
    try {
      const snapshot = this.options.ctx.store.snapshot()
      const currentKey = dateKey(now)
      let pack = buildLocalKickoffPack(
        currentKey,
        snapshot.messages,
        this.state.fragments,
        snapshot.events,
        snapshot.goals,
        now
      )

      const textAccess = this.options.ctx.aiAccess().text
      if (textAccess.kind === 'ready') {
        const textProvider = textAccess.provider as ITextUnderstandingProvider
        if (textProvider.buildKickoffPack) {
          const todayMsgs = snapshot.messages
            .filter((m) => dateKey(m.createdAt) === currentKey)
            .slice(-16)
            .map((m) => `${m.role === 'user' ? '用户' : '助理'}：${modelExcerpt(m, 120)}`)
          const todayFrags = this.state.fragments
            .filter((f) => dateKey(f.createdAt) === currentKey && !privateFragment(f))
            .slice(-12)
            .map((f) => `[${f.kind}] ${f.content.slice(0, 120)}`)
          const nearEvents = snapshot.events
            .filter((e) => e.status === 'active' && Math.abs(e.startAt - now) < 36 * 60 * MINUTE_MS)
            .slice(0, 10)
            .map((e) => `${formatDateLabel(e.startAt)} ${formatTime(e.startAt)} ${e.title}`)
          const activeGoals = snapshot.goals
            .filter((g) => g.status === 'active')
            .slice(0, 5)
            .map((g) => `${g.title}（${g.progress}%${g.nextStep ? `，下一步：${g.nextStep}` : ''}）`)

          const llmRes = await textProvider
            .buildKickoffPack({
              dateKey: currentKey,
              conversationLines: todayMsgs,
              fragmentLines: todayFrags,
              scheduleLines: nearEvents,
              goalLines: activeGoals
            })
            .catch(() => undefined)
          if (llmRes?.ok) {
            pack = {
              ...pack,
              solved: llmRes.data.solved.length > 0 ? llmRes.data.solved : pack.solved,
              stuckAt: llmRes.data.stuckAt.length > 0 ? llmRes.data.stuckAt : pack.stuckAt,
              firstStep: llmRes.data.firstStep || pack.firstStep
            }
          }
        }
      }

      const filteredPacks = this.state.kickoffPacks.filter((p) => p.dateKey !== currentKey)
      this.state = {
        ...this.state,
        kickoffPacks: [...filteredPacks, pack].slice(-MAX_KICKOFFS),
        ...(recordDateKey ? { lastKickoffDateKey: currentKey } : {})
      }
      this.persist()

      this.options.onEvent?.({
        kind: 'kickoff',
        title: '明日启动包已整理好',
        body: `明日第一步：${pack.firstStep}`,
        at: now,
        kickoff: pack
      })

      return pack
    } finally {
      this.kickingOff = false
    }
  }

  deleteFragment(fragmentId: string): MindView {
    const remaining = this.state.fragments.filter((f) => f.fragmentId !== fragmentId)
    const remainingSparks = this.state.sparks.filter(
      (s) => s.olderFragmentId !== fragmentId && s.newerFragmentId !== fragmentId
    )
    this.state = {
      ...this.state,
      fragments: remaining,
      sparks: remainingSparks
    }
    this.persist()
    return this.view()
  }

  archiveCrystal(crystalId: string): MindView {
    const now = this.options.ctx.clock()
    this.state = {
      ...this.state,
      crystals: this.state.crystals.map((c) =>
        c.crystalId === crystalId ? { ...c, status: 'archived', updatedAt: now } : c
      )
    }
    this.persist()
    return this.view()
  }

  dismissSpark(sparkId: string): MindView {
    const now = this.options.ctx.clock()
    this.state = {
      ...this.state,
      sparks: this.state.sparks.map((s) =>
        s.sparkId === sparkId ? { ...s, dismissedAt: now } : s
      )
    }
    this.persist()
    return this.view()
  }

  dismissRescue(rescueId: string): MindView {
    const now = this.options.ctx.clock()
    this.state = {
      ...this.state,
      rescues: this.state.rescues.map((r) =>
        r.rescueId === rescueId ? { ...r, dismissedAt: now } : r
      )
    }
    this.persist()
    return this.view()
  }

  acknowledgeKickoff(packId: string): MindView {
    const now = this.options.ctx.clock()
    this.state = {
      ...this.state,
      kickoffPacks: this.state.kickoffPacks.map((p) =>
        p.packId === packId ? { ...p, acknowledgedAt: now } : p
      )
    }
    this.persist()
    return this.view()
  }

  /** Surfaces an existing real Micro-Win as a gentle rescue note preview (never fabricates fake wins). */
  previewRescueNow(): { readonly view: MindView; readonly rescue?: RescueNote; readonly reason?: string } {
    const now = this.options.ctx.clock()
    const win = selectRescueWin(this.state.wins, now)
    if (!win) {
      return {
        view: this.view(),
        reason: '还没有收集到真实的高光记录。平时完成难题、被夸奖或随手记录美好瞬间时，它会自动悄悄存下证据。'
      }
    }
    const rescue = composeRescueNote(win, 'mood_tone', now)
    this.state = {
      ...this.state,
      rescues: [...this.state.rescues.filter((r) => r.dismissedAt !== undefined), rescue].slice(-MAX_RESCUES)
    }
    this.persist()
    this.options.onEvent?.({
      kind: 'rescue',
      title: '给你的手写急救便签',
      body: rescue.handwrittenNote,
      at: now,
      rescue
    })
    return { view: this.view(), rescue }
  }
}
