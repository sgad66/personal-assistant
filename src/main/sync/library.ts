import { z } from 'zod'
import { normalizeGoalDraft } from '@shared/goals/schedule'
import { goalCreateInputSchema, memoryCreateInputSchema } from '@shared/schemas'
import type { AppContext } from '../app-context'

const key = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const row = z.object({
  id: key, type: z.enum(['goal', 'memory', 'message']), text: z.string().max(100_000),
  updated: z.number().int().default(0), status: z.string().default('active'),
  pinned: z.boolean().default(false), kind: z.string().default('fact'),
  role: z.enum(['user', 'assistant']).default('assistant'), created: z.number().int().nonnegative().default(0),
  details: z.string().default(''), progress: z.number().int().min(0).max(100).default(0),
  cadence: z.string().default('daily'), hour: z.number().default(9), minute: z.number().default(0),
  weekday: z.number().default(1), intervalMinutes: z.number().default(60), onceAt: z.number().optional()
})
const change = z.object({ before: row.optional(), after: row.optional() })

// Importing old text appends a historical record. It must never dispatch a command to the agent.
export function syncLibrary(ctx: AppContext, raw: unknown): string | undefined {
  const parsed = change.safeParse(raw)
  if (!parsed.success) return '记录格式错误'
  const { before, after } = parsed.data
  const item = before ?? after
  if (!item || (after && (after.id !== item.id || after.type !== item.type))) return '编号不一致'
  const { id, type } = item
  const conflict = '电脑端也改过这条记录'
  const failed = '无法保存，请检查内容或保留手机副本'
  if (type === 'goal') {
    const current = ctx.goals.find(id)
    if (!current) {
      if (!after) return
      if (before) return '电脑已删除'
      const goal = goalCreateInputSchema.safeParse({ ...after, title: after.text, instruction: after.details })
      const status = z.enum(['active', 'paused', 'completed']).safeParse(after.status)
      if (!goal.success || !status.success) return failed
      return ctx.goals.create(goal.data, { goalId: id, progress: after.progress, status: status.data }).ok ? undefined : failed
    }
    // Compare the schedule as stored. Missing or sub-minute times are normalized at creation.
    // Existing goals only support status changes, so reject any other edits.
    const matchesGoal = (value: z.infer<typeof row>) =>
      value.text.trim() === current.title && value.details.trim() === current.instruction &&
      value.cadence === current.cadence && value.hour === current.hour && value.minute === current.minute &&
      value.weekday === current.weekday && value.intervalMinutes === current.intervalMinutes &&
      (value.onceAt === current.onceAt || (current.cadence === 'once' &&
        normalizeGoalDraft(value, current.createdAt).onceAt === current.onceAt))
    if (after?.status === current.status && matchesGoal(after) &&
        (after.progress === current.progress || current.status === 'completed')) return
    if (!before || before.updated !== current.updatedAt || before.status !== current.status ||
        !matchesGoal(before) || before.progress !== current.progress) return conflict
    if (!after) return ctx.goals.remove(id).ok ? undefined : failed
    if (!matchesGoal(after) || (after.progress !== current.progress &&
        !(after.status === 'completed' && after.progress === 100))) return '已有目标仅支持同步状态，请在电脑编辑内容'
    const action = after.status === 'completed' ? 'complete' : after.status === 'paused' ? 'pause' : after.status === 'active' ? 'resume' : null
    return action && ctx.goals.setStatus({ goalId: id, action }).ok ? undefined : failed
  }
  if (type === 'memory') {
    const current = ctx.memories.list().find(m => m.memoryId === id)
    if (!current && !after) return
    if (current && after?.text.trim() === current.content && after.pinned === current.pinned && after.kind === current.kind) return
    if (current ? !before || before.updated !== current.updatedAt || before.text !== current.content ||
        before.pinned !== current.pinned || before.kind !== current.kind : before) return conflict
    if (!after) return ctx.memories.remove(id).ok ? undefined : failed
    const data = memoryCreateInputSchema.safeParse({ content: after.text, kind: after.kind, pinned: after.pinned })
    if (!data.success) return failed
    return (current ? ctx.memories.update(id, data.data) :
      ctx.memories.add(data.data.content, data.data.kind, 'user', after.pinned, id)).ok ? undefined : failed
  }
  const existing = ctx.conversation.history(500).find(m => m.messageId === id)
  if (existing ? after?.text === existing.content && after.role === existing.role && after.created === existing.createdAt : !after) return
  if (existing && (!before || before.text !== existing.content || before.created !== existing.createdAt || before.role !== existing.role)) return conflict
  if (after && (before || !after.text.trim() || after.created > ctx.clock() + 86400000)) return failed
  const saved = after ? ctx.conversationRepo.appendMessage({
    messageId: id, content: after.text, role: after.role, modality: 'text',
    createdAt: after.created, status: 'parsed', sourceLabel: '手机历史'
  }) : ctx.conversation.removeMessage(id)
  if (!saved.ok) return failed
  ctx.events.emit('conversation-changed', { revision: ctx.store.revision })
  return undefined
}
