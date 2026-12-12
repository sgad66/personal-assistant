import { randomUUID } from 'node:crypto'
import { cardSchema, envelopeSchema, focusSchema, pingSchema, presenceSchema, type ContactPrefs, type HistoryOptions,
  type Presence, type Ack, type Draft, type Entry, type Envelope,
  type Friend, type Payload, type SocialView } from '@shared/social'
import { decodeCard, endpoint, loadIdentity, validSignature, type Identity, type SecretBox } from './identity'
import { Dispatcher, urgent, type Calendar } from './dispatcher'
import { SocialStore } from './store'
import { HttpTransport, maxBytes, type Transport } from './transport'
import { OutboxWorker } from './worker'
import { Contacts } from './contacts'

export interface SocialOptions {
  file?: string
  nickname: string
  address: string
  calendar: Calendar
  box?: SecretBox
  transport?: Transport
  tickMs?: number
  now?: () => number
  onMessage?: (message: Envelope) => void | Promise<void>
}

export class SocialNode {
  private readonly identity: Identity
  private readonly worker: OutboxWorker
  private readonly contacts: Contacts
  private readonly dispatcher: Dispatcher
  private readonly transport: Transport
  private readonly now: () => number
  private online = false

  static async open(options: SocialOptions): Promise<SocialNode> {
    const db = await SocialStore.open(options.file)
    try {
      return new SocialNode(db, options)
    } catch (error) {
      db.close()
      throw error
    }
  }

  private constructor(private db: SocialStore, private options: SocialOptions) {
    this.identity = loadIdentity(db, options.nickname, options.address, options.box)
    this.now = options.now ?? Date.now
    this.dispatcher = new Dispatcher(db, options.calendar)
    this.transport = options.transport ?? new HttpTransport()
    this.contacts = new Contacts(db, this.now)
    this.worker = new OutboxWorker(db, this.identity, this.transport, options.tickMs ?? 1000,
      this.now, () => this.notify(), this.contacts)
    // Repair the crash window between committing data.json and persisting the signed reply.
    if (options.calendar.wasAccepted) {
      const pending = db.rows<{ msg_id: string }>(`SELECT i.msg_id FROM invitations i
        JOIN messages m USING(msg_id) JOIN friends f ON m.peer=f.pubkey
        WHERE i.status='pending' AND m.incoming=1 AND f.trusted=1`)
      for (const { msg_id } of pending) {
        if (options.calendar.wasAccepted(msg_id)) this.decide(msg_id, true)
      }
    }
  }

  get pubkey(): string { return this.identity.pubkey }
  get card(): string { return this.identity.card() }
  get me(): Friend { return this.db.one<Friend>('SELECT pubkey,nickname,address,focus_until FROM identity')! }
  get enabled(): boolean { return !!this.db.one<{ enabled: number }>('SELECT enabled FROM identity')?.enabled }
  get friends(): Friend[] { return this.db.rows<Friend>('SELECT pubkey,nickname,address,focus_until FROM friends WHERE trusted=1') }

  async start(nickname = this.me.nickname, address = this.me.address): Promise<void> {
    cardSchema.pick({ nickname: true }).parse({ nickname })
    endpoint(address)
    if (this.online) throw new Error('请先关闭再修改地址')
    await this.transport.start(address, raw => this.receive(raw))
    try {
      this.db.transaction(() => this.db.run('UPDATE identity SET nickname=?,address=?,enabled=1', nickname, address))
      this.online = true
      this.worker.start()
    } catch (error) {
      this.online = false
      await this.worker.stop()
      throw error
    }
  }

  async stop(disable = true): Promise<void> {
    this.online = false
    await this.worker.stop()
    if (disable) this.db.transaction(() => this.db.run('UPDATE identity SET enabled=0'))
  }

  async close(): Promise<void> {
    await this.stop(false)
    this.db.close()
  }

  addFriend(encoded: string, prefs: Partial<ContactPrefs> = {}): string {
    const { pubkey, address, nickname } = decodeCard(encoded.trim())
    if (pubkey === this.pubkey) throw new Error('不能添加自己')
    this.db.transaction(() => {
      this.db.run(`INSERT INTO friends(pubkey,nickname,address) VALUES(?,?,?)
        ON CONFLICT(pubkey) DO UPDATE SET nickname=excluded.nickname,address=excluded.address,trusted=1`,
        pubkey, nickname, address)
      this.contacts.save(pubkey, prefs)
    })
    this.contacts.reset(pubkey)
    return pubkey
  }

  preferences(peer: string, prefs: ContactPrefs): void {
    if (!this.trusted(peer)) throw new Error('找不到好友')
    this.db.transaction(() => this.contacts.save(peer, prefs))
  }

  seen(peer: string, seq: number): void {
    if (this.trusted(peer)) this.contacts.markSeen(peer, seq)
  }

  avatar(peer: string, photo: string | null): void {
    if (!this.trusted(peer)) throw new Error('找不到好友')
    this.contacts.setAvatar(peer, photo)
  }

  typing(peer: string, active: boolean): void {
    if (this.trusted(peer)) this.contacts.setTyping(peer, active)
  }

  setStatus(state: Presence['state'], bio: string): void {
    presenceSchema.parse({ state, bio, typing: false })
    this.db.transaction(() => {
      this.db.run('UPDATE my_status SET away=?,bio=?', Number(state === 'away'), bio)
      if (this.contacts.self().state === 'busy' && state !== 'busy') this.focus({ status: 'available', until: 0 })
      if (state === 'busy' && this.me.focus_until <= this.now()) this.focus({ status: 'dnd', until: this.now()+1500000 })
    })
  }

  removeFriend(peer: string): void {
    this.contacts.reset(peer)
    this.db.transaction(() => {
      this.db.run('UPDATE friends SET trusted=0,focus_until=0 WHERE pubkey=?', peer)
      this.db.run('DELETE FROM outbox WHERE peer=?', peer)
    })
  }

  private trusted(peer: string): boolean {
    return !!this.db.one('SELECT 1 FROM friends WHERE pubkey=? AND trusted=1', peer)
  }

  receive(raw: unknown): Ack {
    if (!this.online) throw new Error('离线')
    const packet = (raw as { type?: unknown })?.type === 'ping' ? pingSchema.parse(raw) : envelopeSchema.parse(raw)
    const { sender_pubkey: peer, msg_id: id, timestamp } = packet
    if (packet.recipient_pubkey !== this.pubkey || !this.trusted(peer) ||
        timestamp > this.now() + 300000 || !validSignature(peer, packet)) throw new Error('拒收')
    if (packet.type !== 'ping') {
      const prior = this.db.one<{ envelope: string }>('SELECT envelope FROM messages WHERE msg_id=?', id)
      if (prior) {
        if (JSON.parse(prior.envelope).signature !== packet.signature) throw new Error('消息 ID 冲突')
      } else {
        this.db.transaction(() => this.record(peer, packet, true))
      }
    }
    return this.identity.seal({
      type: 'ack' as const, msg_id: randomUUID(), timestamp: this.now(), sender_pubkey: this.pubkey,
      recipient_pubkey: peer, payload: { for_signature: packet.signature,
        ...(packet.type === 'ping' && packet.payload.presence ? { presence: this.contacts.reply(peer) } : {}) }
    })
  }

  private record(peer: string, m: Envelope, incoming: boolean): void {
    const expires = this.dispatcher.expiration(peer, m, incoming)
    if (expires !== null && expires <= this.now()) {
      if (incoming) return
      throw new Error('碰头卡已过期')
    }
    const wire = JSON.stringify(m)
    if (Buffer.byteLength(wire) > maxBytes) throw new Error('消息过大')
    this.db.run(`INSERT INTO messages(msg_id,peer,incoming,type,envelope,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?)`, m.msg_id, peer, Number(incoming), m.type, wire, this.now(), expires)
    if (!incoming) this.db.run('INSERT INTO outbox(seq,peer,urgent) VALUES(last_insert_rowid(),?,?)',
      peer, Number(urgent(m)))
    this.dispatcher.apply(peer, m, incoming, draft => this.enqueue(peer, draft))
  }

  private enqueue(peer: string, draft: Draft): Envelope {
    if (!this.trusted(peer)) throw new Error('请先互换名片')
    const body = { type: draft.type, payload: draft.payload, sender_pubkey: this.pubkey,
      recipient_pubkey: peer, timestamp: this.now(), msg_id: randomUUID() }
    const message = envelopeSchema.parse(this.identity.seal(body))
    // An urgent quote cannot overtake an unsubmitted message it depends on.
    if (message.type === 'chat' && message.payload.urgent && message.payload.reply_to &&
        this.db.one('SELECT 1 FROM messages JOIN outbox USING(seq) WHERE msg_id=?', message.payload.reply_to)) {
      throw new Error('等待原消息送达后再紧急引用')
    }
    this.record(peer, message, false)
    return message
  }

  send(peer: string, draft: Draft): Envelope {
    if (['schedule_reply','availability_response','focus_status'].includes(draft.type)) {
      throw new Error('请使用确认、自动回复或专注操作')
    }
    return this.db.transaction(() => this.enqueue(peer, draft))
  }

  broadcastFocus(payload: Payload<'focus_status'>): void {
    const checked = focusSchema.parse(payload)
    if (checked.status !== 'available' && (checked.until <= this.now() || checked.until > this.now() + 86400000)) {
      throw new Error('专注须在未来 24 小时内结束')
    }
    this.db.transaction(() => this.focus(checked))
  }

  private focus(payload: Payload<'focus_status'>): void {
    this.db.run('UPDATE identity SET focus_until=?', payload.until)
    for (const friend of this.friends) this.enqueue(friend.pubkey, { type: 'focus_status', payload })
  }

  private incoming(id: string): Envelope {
    const row = this.db.one<{ envelope: string }>(`SELECT envelope FROM messages m
      JOIN friends f ON f.pubkey=m.peer WHERE msg_id=? AND incoming=1 AND trusted=1`, id)
    if (!row) throw new Error('找不到好友消息')
    return JSON.parse(row.envelope)
  }

  decide(id: string, accept: boolean): Envelope {
    const m = this.incoming(id)
    if (typeof accept !== 'boolean' || m.type !== 'schedule_invite' ||
        !this.db.one("SELECT 1 FROM invitations WHERE msg_id=? AND status='pending'", id)) {
      throw new Error('邀请无效或已处理')
    }
    if (accept && !this.options.calendar.wasAccepted?.(id)) {
      const conflict = this.options.calendar.busy(m.payload).length > 0
      if (conflict && this.db.one('SELECT 1 FROM invitations WHERE msg_id=? AND conflict=0', id)) {
        this.db.transaction(() => this.db.run('UPDATE invitations SET conflict=1 WHERE msg_id=?', id))
        throw new Error('日历中出现新冲突，请检查后重新确认')
      }
      this.options.calendar.accept(id, m.payload)
    }
    return this.db.transaction(() => this.enqueue(m.sender_pubkey, {
      type: 'schedule_reply', payload: { invite_id: id, status: accept ? 'accepted' : 'declined' }
    }))
  }

  importSkill(id: string): Payload<'skill_config'> {
    const m = this.incoming(id)
    if (m.type !== 'skill_config') throw new Error('无效配置')
    this.db.transaction(() => this.db.run('INSERT OR IGNORE INTO skills VALUES(?,?)', id, JSON.stringify(m.payload)))
    return m.payload
  }

  importedSkills(): Payload<'skill_config'>[] {
    return this.db.rows<{ config: string }>('SELECT config FROM skills ORDER BY rowid DESC')
      .map(row => JSON.parse(row.config))
  }

  search(query: string): Payload<'knowledge_capsule'>[] {
    return this.db.rows<{ capsule: string }>(`SELECT capsule FROM knowledge
      WHERE instr(lower(capsule),lower(?))>0 ORDER BY rowid DESC LIMIT 50`, query)
      .map(row => JSON.parse(row.capsule))
  }

  checklist(peer: string, listId: string) {
    return this.db.rows<{ item_id: string; text: string; checked: number }>(
      'SELECT item_id,text,checked FROM checklist WHERE peer=? AND list_id=? AND deleted=0 ORDER BY item_id', peer, listId)
  }

  pomodoro(peer: string, session: string) {
    const row = this.db.one<{ state: string; ends_at: number; checkin: string | null }>(
      'SELECT state,ends_at,checkin FROM pomodoros WHERE peer=? AND session_id=?', peer, session)
    return row && { ...row, remainingMs: row.state === 'end' ? 0 : Math.max(0, row.ends_at - this.now()) }
  }

  view(options?: HistoryOptions | 'inbox'): SocialView {
    const friends = this.friends.map(friend => this.contacts.describe(friend))
      .sort((a,b) => Number(b.pinned) - Number(a.pinned) || (b.latest?.timestamp ?? 0) - (a.latest?.timestamp ?? 0))
    const request = options === 'inbox' ? { peer: friends[0]?.pubkey ?? '' } : options
    const limit = request ? 40 : 200
    const clauses: string[] = []
    const args: (string | number)[] = [this.now()]
    if (request) {
      clauses.push('m.peer=?')
      args.push(request.peer)
      if (request.before !== undefined) {
        clauses.push('m.seq<?')
        args.push(request.before)
      }
      if (request.query?.trim()) {
        clauses.push(`instr(lower(coalesce(json_extract(m.envelope,'$.payload.text'),json_extract(m.envelope,'$.payload'))
          || ' ' || coalesce(json_extract(m.envelope,'$.payload.file.name'),'')),lower(?))>0`)
        args.push(request.query.trim())
      }
      if (request.shared) clauses.push(`(m.type IN ('knowledge_capsule','skill_config') OR
        json_extract(m.envelope,'$.payload.file.name') IS NOT NULL)`)
    }
    const rows = this.db.rows<{ seq: number; envelope: string; incoming: number; pending: number; conflict: number;
      status: Entry['status'] | null; imported: string; on_way: number; current_item: number; timer_state: string }>(`
      SELECT m.seq,m.envelope,m.incoming,o.seq AS pending,i.conflict,i.status,s.msg_id AS imported,c.on_way,
        EXISTS(SELECT 1 FROM checklist l WHERE l.peer=m.peer AND l.deleted=0
          AND substr(l.version,-36)=m.msg_id) AS current_item,
        (SELECT state FROM pomodoros p WHERE p.peer=m.peer
          AND p.session_id=json_extract(m.envelope,'$.payload.session_id')) AS timer_state
      FROM messages m JOIN friends f ON m.peer=f.pubkey LEFT JOIN outbox o ON o.seq=m.seq
      LEFT JOIN invitations i ON i.msg_id=m.msg_id LEFT JOIN skills s ON s.msg_id=m.msg_id
      LEFT JOIN meetups c ON c.msg_id=m.msg_id WHERE f.trusted=1 AND (m.expires_at IS NULL OR m.expires_at>?)
      ${clauses.map(c => 'AND ' + c).join(' ')}
      ORDER BY m.seq DESC LIMIT ?`, ...args, limit + 1)
    return { online: this.online, me: this.me, card: this.card, friends, ...this.contacts.self(),
      more: rows.length > limit, selected: request?.peer,
      history: rows.slice(0,limit).reverse().map(r => ({
        seq: r.seq, message: JSON.parse(r.envelope), incoming: !!r.incoming, pending: !!r.pending,
        conflict: !!r.conflict, status: r.status ?? undefined, imported: !!r.imported, onWay: !!r.on_way,
        currentItem: !!r.current_item, timerState: r.timer_state ?? undefined
      })) }
  }

  private notify(): void {
    const hook = this.options.onMessage
    if (!hook) return
    const rows = this.db.rows<{ envelope: string; muted: number }>(`SELECT envelope,muted FROM messages
      JOIN friends ON messages.peer=pubkey LEFT JOIN contact_settings USING(peer)
      WHERE incoming=1 AND notified=0 AND trusted=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY seq`, this.now())
    if (!rows.length) return
    const focus = this.me.focus_until > this.now()
    const ready = rows.map(r => JSON.parse(r.envelope) as Envelope).filter(m => !focus || urgent(m))
    if (!ready.length) return
    this.db.transaction(() => {
      for (const m of ready) this.db.run('UPDATE messages SET notified=1 WHERE msg_id=?', m.msg_id)
    })
    const muted = new Set(rows.filter(r => r.muted).map(r => JSON.parse(r.envelope).msg_id))
    for (const m of ready) if (!muted.has(m.msg_id)) {
      void Promise.resolve().then(() => hook(m)).catch(error => console.warn('社交通知失败', error))
    }
  }
}
