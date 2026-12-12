import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  CareSettings,
  CareState,
  ConversationSession,
  ConversationMessage,
  ConversationSummary,
  ConversationThread,
  Goal,
  MemoryItem,
  ReminderRecord,
  ScheduleEvent
} from '@shared/domain/types'
import { messageKeyOf } from '@shared/error-catalog'
import { fail, ok, type Result } from '@shared/result'
import { DEFAULT_CARE_SETTINGS, createCareState } from '@shared/care/schedule'
import {
  normalizeCareSettingsValue,
  normalizeCareStateValue,
  normalizeConversationSummary,
  normalizeConversationThread,
  normalizeGoal,
  normalizeMemory,
  normalizeSyncState
} from '@shared/storage/normalize'
import type { SyncState } from '@shared/sync/types'
import { recalcConflictFlags } from '@shared/schedule-conflicts'

import { normalizeConcierge, type ConciergeState } from '../concierge/inbox'

export const SCHEMA_VERSION = 3

export interface DbShape {
  schemaVersion: number
  revision: number
  events: ScheduleEvent[]
  messages: ConversationMessage[]
  activeConversationId?: string
  conversations?: ConversationThread[]
  session: ConversationSession
  reminders: ReminderRecord[]
  goals: Goal[]
  memories: MemoryItem[]
  summary?: ConversationSummary
  careSettings: CareSettings
  careState: CareState
  sync?: SyncState
  concierge?: ConciergeState
}

export function createSession(now: number): ConversationSession {
  return { state: 'idle', updatedAt: now }
}

export function createEmptyDb(now = Date.now()): DbShape {
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    events: [],
    messages: [],
    conversations: [],
    session: createSession(now),
    reminders: [],
    goals: [],
    memories: [],
    careSettings: { ...DEFAULT_CARE_SETTINGS },
    careState: createCareState(now)
  }
}

function normalizeDb(raw: unknown, now: number): DbShape {
  const base = createEmptyDb(now)
  if (typeof raw !== 'object' || raw === null) return base
  const value = raw as Partial<DbShape>
  let session: ConversationSession = createSession(now)
  if (typeof value.session === 'object' && value.session !== null) {
    session = { ...session, ...value.session }
  }
  const events = Array.isArray(value.events) ? value.events : []
  recalcConflictFlags(events)
  const activeConversationId =
    typeof value.activeConversationId === 'string' && value.activeConversationId.trim().length > 0
      ? value.activeConversationId.trim().slice(0, 80)
      : undefined
  const seenConversationIds = new Set<string>()
  const conversations = Array.isArray(value.conversations)
    ? value.conversations
        .map((item) => normalizeConversationThread(item))
        .filter((item): item is ConversationThread => {
          if (
            !item ||
            item.conversationId === activeConversationId ||
            seenConversationIds.has(item.conversationId)
          ) {
            return false
          }
          seenConversationIds.add(item.conversationId)
          return true
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 50)
    : []
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: typeof value.revision === 'number' ? value.revision : 0,
    events,
    ...(value.concierge ? { concierge: normalizeConcierge(value.concierge) } : {}),
    messages: Array.isArray(value.messages) ? value.messages : [],
    ...(activeConversationId ? { activeConversationId } : {}),
    conversations,
    session,
    reminders: Array.isArray(value.reminders) ? value.reminders : [],
    goals: Array.isArray(value.goals)
      ? value.goals.map((item) => normalizeGoal(item)).filter((item): item is Goal => item !== undefined)
      : [],
    memories: Array.isArray(value.memories)
      ? value.memories
          .map((item, index) => normalizeMemory(item, index))
          .filter((item): item is MemoryItem => item !== undefined)
      : [],
    ...(value.summary === undefined
      ? {}
      : (() => {
          const summary = normalizeConversationSummary(value.summary)
          return summary ? { summary } : {}
        })()),
    careSettings: normalizeCareSettingsValue(value.careSettings),
    careState: normalizeCareStateValue(value.careState, now),
    ...(value.sync === undefined ? {} : { sync: normalizeSyncState(value.sync, now) })
  }
}

export class DataStore {
  private data: DbShape
  private readonly filePath: string | null
  private readonly clock: () => number
  loadFailed = false

  constructor(options?: { filePath?: string; clock?: () => number; initial?: DbShape }) {
    this.filePath = options?.filePath ?? null
    this.clock = options?.clock ?? (() => Date.now())
    this.data = options?.initial ? normalizeDb(options.initial, this.clock()) : createEmptyDb(this.clock())
    if (this.filePath) {
      this.load()
    }
  }

  private load(): void {
    if (!this.filePath || !existsSync(this.filePath)) {
      this.persistOrThrow()
      return
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as unknown
      this.data = normalizeDb(raw, this.clock())
    } catch {
      this.loadFailed = true
      if (this.filePath) {
        try {
          copyFileSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`)
        } catch {
          // 备份失败不影响空库启动
        }
      }
      this.data = createEmptyDb(this.clock())
    }
  }

  private persistOrThrow(): void {
    if (!this.filePath) return
    const dir = dirname(this.filePath)
    mkdirSync(dir, { recursive: true })
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data), 'utf-8')
    renameSync(tmp, this.filePath)
  }

  snapshot(): DbShape {
    return structuredClone(this.data)
  }

  snapshotSyncDevices(): SyncState['devices'] {
    return structuredClone(this.data.sync?.devices ?? [])
  }

  noteSyncDeviceSeen(deviceId: string, now: number): void {
    const device = this.data.sync?.devices.find((item) => item.deviceId === deviceId)
    if (device && (device.lastSeenAt === undefined || now - device.lastSeenAt >= 60_000)) {
      // Presence is metadata. Persist it only alongside the next regular write.
      device.lastSeenAt = now
    }
  }

  read<T>(work: (db: DbShape) => T): Result<T> {
    try {
      return ok(work(structuredClone(this.data)))
    } catch (error) {
      return fail('E_STORE_READ_FAIL', messageKeyOf('E_STORE_READ_FAIL'), true, {
        details: { reason: error instanceof Error ? error.message : 'unknown' }
      })
    }
  }

  /**
   * 原子写入：在副本上执行全部变更，持久化成功后才替换内存状态；任一环节失败整体回滚。
   */
  write<T>(work: (draft: DbShape) => T): Result<T> {
    const draft = structuredClone(this.data)
    let result: T
    try {
      result = work(draft)
    } catch (error) {
      return fail('E_STORE_WRITE_FAIL', messageKeyOf('E_STORE_WRITE_FAIL'), true, {
        details: { reason: error instanceof Error ? error.message : 'unknown' }
      })
    }
    draft.revision = this.data.revision + 1
    const previous = this.data
    this.data = draft
    try {
      this.persistOrThrow()
    } catch (error) {
      this.data = previous
      return fail('E_STORE_WRITE_FAIL', messageKeyOf('E_STORE_WRITE_FAIL'), true, {
        details: { reason: error instanceof Error ? error.message : 'unknown' }
      })
    }
    return ok(result)
  }

  get revision(): number {
    return this.data.revision
  }

  now(): number {
    return this.clock()
  }

  get session(): ConversationSession {
    return this.data.session
  }

  close(): void {
    if (!this.filePath) return
    try {
      this.persistOrThrow()
    } catch {
      // 关闭时持久化失败不抛出
    }
  }
}

export function memoryStore(clock?: () => number): DataStore {
  return new DataStore({ clock })
}
