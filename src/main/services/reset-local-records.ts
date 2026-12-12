import { normalizeConcierge } from '../concierge/inbox'
import { createCareState } from '@shared/care/schedule'
import type { ResetLocalRecordsResult } from '@shared/ipc-contracts'
import { ok, type Result } from '@shared/result'
import type { AppContext } from '../app-context'
import { createSession } from '../storage/data-store'

export function resetLocalRecords(ctx: AppContext): Result<ResetLocalRecordsResult> {
  const now = ctx.clock()
  const dbResult = ctx.store.write((draft) => {
    const archivedMessages = (draft.conversations ?? []).reduce(
      (sum, item) => sum + item.messages.length,
      0
    )
    const counts = {
      clearedEvents: draft.events.length,
      clearedMessages: draft.messages.length + archivedMessages,
      clearedReminders: draft.reminders.length,
      clearedGoals: draft.goals.length,
      clearedMemories: draft.memories.length
    }
    draft.events = []
    if (draft.concierge) {
      const { enabled, vip, keywords, aliases } = draft.concierge
      draft.concierge = normalizeConcierge({ enabled, vip, keywords, aliases })
    }
    draft.messages = []
    draft.conversations = []
    delete draft.activeConversationId
    draft.session = createSession(now)
    draft.reminders = []
    draft.goals = []
    draft.memories = []
    delete draft.summary
    draft.careState = createCareState(now)
    if (draft.sync) {
      draft.sync.changeSeq += 1
      draft.sync.changeLog = []
      draft.sync.conflicts = []
      draft.sync.processedOps = []
    }
    return counts
  })

  if (!dbResult.ok) return dbResult

  const { fragments: clearedMindFragments } = ctx.mind.clearRecords()
  const { logs: clearedMonitorLogs } = ctx.monitor?.clearRecords() ?? { logs: 0 }
  const clearedScreenshots = ctx.screenshots.clearAll()
  const clearedChatMedia = ctx.chatMedia.clearAll()
  ctx.tempFiles.clearAll()
  ctx.proactive.clearRecords()
  ctx.aiDiagnostics.clear()
  ctx.scheduler.clearQueue()
  ctx.recommendations.clearCache()

  ctx.logger.log({
    eventType: 'app.local_records_reset',
    resultStatus: 'success',
    durationMs: 0
  })

  ctx.events.emit('schedule-changed', { revision: ctx.store.revision, affectedWeekStarts: [] })
  ctx.events.emit('conversation-changed', { revision: ctx.store.revision })
  ctx.events.emit('goal-changed', { revision: ctx.store.revision, reason: 'updated' })
  ctx.events.emit('memory-changed', { revision: ctx.store.revision, memories: [] })
  ctx.events.emit('local-records-reset')

  return ok({
    ...dbResult.data,
    clearedMindFragments,
    clearedScreenshots,
    clearedChatMedia,
    clearedMonitorLogs
  })
}
