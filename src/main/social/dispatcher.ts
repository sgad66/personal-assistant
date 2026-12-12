import type { Draft, Envelope, Interval, Payload } from '@shared/social'
import type { SocialStore } from './store'
import type { ScheduleService } from '../services/schedule-service'
import type { DataStore } from '../storage/data-store'

export interface Calendar {
  busy(range: Interval): Interval[]
  accept(id: string, invite: Payload<'schedule_invite'>): void
  wasAccepted?(id: string): boolean
}

export function assistantCalendar(schedule: ScheduleService, store: DataStore): Calendar {
  const wasAccepted = (id: string) => store.snapshot().events.some(event => event.importSourceLabel === '好友邀请 ' + id)
  return {
    wasAccepted,
    busy: ({ start, end }) => schedule.detectConflict({ startAt: start, endAt: end })
      .map(({ startAt, endAt }) => ({ start: startAt, end: endAt })),
    accept(id, invite) {
      // The calendar and social database are separate files. Retrying a confirmed
      // invitation after a failed SQLite save must not schedule it twice.
      const label = '好友邀请 ' + id
      if (wasAccepted(id)) return
      const result = schedule.createEvent({
        title: invite.title, location: invite.location, note: invite.note, sourceModality: 'text',
        startAt: invite.start, endAt: invite.end, importSourceLabel: label
      }, { allowConflict: true })
      if (!result.ok) throw new Error('日程未保存 ' + result.error.code)
    }
  }
}

export function freeWindows(range: Interval, busy: Interval[]): Interval[] {
  const windows: Interval[] = []
  let cursor = range.start
  for (const { start, end } of [...busy].sort((a,b) => a.start - b.start)) {
    if (start >= range.end) break
    if (start > cursor) windows.push({ start: cursor, end: start })
    cursor = Math.max(cursor, end)
  }
  if (cursor < range.end) windows.push({ start: cursor, end: range.end })
  // A conservative subset if the calendar is exceptionally fragmented.
  return windows.slice(0, 512)
}

export function urgent(m: Envelope): boolean {
  return m.type === 'focus_status' || (m.type === 'chat' && m.payload.urgent === true)
}

export class Dispatcher {
  constructor(private db: SocialStore, private calendar: Calendar) {}

  reference(peer: string, id: string, incoming?: boolean): Envelope {
    const row = this.db.one<{ envelope: string; incoming: number }>(
      'SELECT envelope,incoming FROM messages WHERE msg_id=? AND peer=?', id, peer)
    if (!row || (incoming !== undefined && !!row.incoming !== incoming)) throw new Error('找不到对应消息')
    return JSON.parse(row.envelope)
  }

  expiration(peer: string, m: Envelope, incoming: boolean): number | null {
    const target = m.type === 'chat' ? m.payload.reply_to : m.type === 'reaction' ? m.payload.target_id : undefined
    if (target) {
      // Dependent messages cannot outlive an undelivered, expiring card in the queue.
      const row = this.db.one<{ expires_at: number | null }>(
        'SELECT expires_at FROM messages WHERE peer=? AND msg_id=?', peer, target)
      if (!row) throw new Error('找不到引用消息')
      return row.expires_at
    }
    if (m.type !== 'meetup_card') return null
    if (m.payload.action === 'create') {
      const ttl = m.payload.expires_at - m.timestamp
      if (ttl <= 0 || ttl > 86400000) throw new Error('碰头卡有效期须在 24 小时内')
      return m.payload.expires_at
    }
    const card = this.reference(peer, m.payload.card_id, !incoming)
    if (card.type !== 'meetup_card' || card.payload.action !== 'create') throw new Error('无效碰头卡')
    return card.payload.expires_at
  }

  // Runs in the same transaction as the message and any automatic reply.
  apply(peer: string, m: Envelope, incoming: boolean, reply: (draft: Draft) => void): void {
    const db = this.db
    const id = m.msg_id
    switch (m.type) {
      case 'chat':
      case 'reaction':
        break // reference and TTL already checked by expiration()
      case 'schedule_invite': {
        const conflict = incoming && this.calendar.busy(m.payload).length > 0
        db.run("INSERT INTO invitations VALUES(?,?,'pending')", id, Number(conflict))
        break
      }
      case 'schedule_reply': {
        const { invite_id, status } = m.payload
        if (this.reference(peer, invite_id, !incoming).type !== 'schedule_invite') throw new Error('无效邀请')
        db.run("UPDATE invitations SET status=? WHERE msg_id=? AND status='pending'", status, invite_id)
        break
      }
      case 'availability_query':
        if (incoming) reply({ type: 'availability_response', payload: {
          query_id: id, windows: freeWindows(m.payload, this.calendar.busy(m.payload))
        } })
        break
      case 'availability_response': {
        const query = this.reference(peer, m.payload.query_id, !incoming)
        if (query.type !== 'availability_query') throw new Error('无效查询')
        let cursor = query.payload.start
        for (const slot of m.payload.windows) {
          if (slot.start < cursor || slot.end > query.payload.end) throw new Error('空闲区间越界')
          cursor = slot.end
        }
        break
      }
      case 'focus_status':
        if (m.payload.until > m.timestamp + 86400000) throw new Error('专注时间过长')
        if (incoming) {
          const version = String(m.timestamp).padStart(16, '0')
          db.run('UPDATE friends SET focus_until=?,focus_version=? WHERE pubkey=? AND focus_version<=?',
            m.payload.until, version, peer, version)
        }
        break
      case 'knowledge_capsule':
        if (incoming) db.run('INSERT INTO knowledge VALUES(?,?)', id, JSON.stringify(m.payload))
        break
      case 'skill_config':
        // Inert data. Only the local owner can import it.
        break
      case 'checklist_sync': {
        const p = m.payload
        if (p.updated_at > m.timestamp + 60000) throw new Error('清单时间异常')
        const version = String(p.updated_at).padStart(16, '0') + ':' + m.sender_pubkey + ':' + id
        db.run(`INSERT INTO checklist VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(peer,list_id,item_id) DO UPDATE SET version=excluded.version,
          text=excluded.text,checked=excluded.checked,deleted=excluded.deleted
          WHERE excluded.version > checklist.version`, peer, p.list_id, p.item_id, version,
          p.action === 'delete' ? '' : p.text, Number(p.action === 'upsert' && p.checked),
          Number(p.action === 'delete'))
        break
      }
      case 'pomodoro_sync': {
        const p = m.payload
        const ends = p.started_at + p.duration_sec * 1000
        if (p.action === 'start') {
          db.run("INSERT OR IGNORE INTO pomodoros VALUES(?,?,?,?,'start',NULL)", peer, p.session_id, p.started_at, ends)
        } else {
          const session = db.one<{ started_at: number; ends_at: number }>(
            'SELECT * FROM pomodoros WHERE peer=? AND session_id=?', peer, p.session_id)
          if (!session || session.started_at !== p.started_at || session.ends_at !== ends) throw new Error('番茄钟不匹配')
          if (p.action === 'join' && m.timestamp >= ends) throw new Error('番茄钟已结束')
          db.run(`UPDATE pomodoros SET state=?,checkin=? WHERE peer=? AND session_id=? AND state!='end'`,
            p.action, p.action === 'end' ? p.checkin : null, peer, p.session_id)
        }
        break
      }
      case 'meetup_card':
        if (m.payload.action === 'create') db.run('INSERT INTO meetups VALUES(?,?,0)', id, m.payload.expires_at)
        else db.run('UPDATE meetups SET on_way=1 WHERE msg_id=?', m.payload.card_id)
        break
    }
  }
}
