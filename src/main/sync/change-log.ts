import type { ChangeKind, ChangeRecord, SyncState } from '@shared/sync/types'
import { SYNC_LIMITS } from '@shared/sync/protocol'

export interface AppendChangeInput {
  eventId: string
  revision: number
  kind: ChangeKind
  originDevice: string
}

export function appendChange(
  state: SyncState,
  input: AppendChangeInput,
  now: number
): { state: SyncState; seq: number } {
  const seq = state.changeSeq + 1
  const record: ChangeRecord = { ...input, seq, at: now }
  return {
    state: { ...state, changeSeq: seq, changeLog: [...state.changeLog, record] },
    seq
  }
}

export function changesSince(
  state: SyncState,
  since: number,
  limit: number,
  excludeDeviceId?: string
): ChangeRecord[] {
  const capped = Math.min(Math.max(limit, 0), SYNC_LIMITS.batchEvents)
  return state.changeLog
    .filter((record) => record.seq > since)
    .filter((record) => (excludeDeviceId === undefined ? true : record.originDevice !== excludeDeviceId))
    .sort((left, right) => left.seq - right.seq)
    .slice(0, capped)
}

export function trimChangeLog(
  state: SyncState,
  deviceCursors: readonly number[],
  now: number
): SyncState {
  const cutoff = now - SYNC_LIMITS.conflictRetentionMs
  const minCursor = Math.min(...deviceCursors)
  const ordered = [...state.changeLog].sort((left, right) => left.seq - right.seq)
  const tailStart = Math.max(ordered.length - SYNC_LIMITS.changeLogMinRetain, 0)
  const keep = ordered.filter((record, index) => {
    const fresh = record.at >= cutoff
    const recent = index >= tailStart
    const needed = record.seq > minCursor
    return fresh || recent || needed
  })

  return {
    ...state,
    changeLog: keep.filter((record, index) =>
      index >= keep.length - SYNC_LIMITS.changeLogMinRetain || record.seq > minCursor
    )
  }
}

export function isCursorExpired(state: SyncState, cursor: number): boolean {
  const first = state.changeLog[0]
  if (!first) return cursor < state.changeSeq
  return cursor < first.seq - 1
}
