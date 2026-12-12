import { preferencesSchema, type Contact, type ContactPrefs, type Friend, type Presence } from '@shared/social'
import type { SocialStore } from './store'

interface LocalProfile {
  remark: string
  tags: string
  pinned: number
  muted: number
  seen: number
  read_through: number
  bio: string
}

export class Contacts {
  private readonly live = new Map<string, { at: number; presence: Presence }>()
  private readonly typingUntil = new Map<string, number>()

  constructor(private db: SocialStore, private now: () => number) {}

  reset(peer?: string): void {
    if (peer) {
      this.live.delete(peer)
      this.typingUntil.delete(peer)
    } else {
      this.live.clear()
      this.typingUntil.clear()
    }
  }

  private local(peer: string) {
    return this.db.one<LocalProfile>('SELECT * FROM contact_settings WHERE peer=?', peer)
  }

  private ensure(peer: string): void {
    this.db.run('INSERT OR IGNORE INTO contact_settings(peer) VALUES(?)', peer)
  }

  // Called in the add/update transaction. Re-importing a card preserves local preferences.
  save(peer: string, patch: Partial<ContactPrefs>): void {
    this.ensure(peer)
    const old = this.local(peer)!
    const prefs = preferencesSchema.parse({
      remark: old.remark, tags: JSON.parse(old.tags), pinned: !!old.pinned, muted: !!old.muted, ...patch
    })
    this.db.run('UPDATE contact_settings SET remark=?,tags=?,pinned=?,muted=? WHERE peer=?',
      prefs.remark, JSON.stringify(prefs.tags), Number(prefs.pinned), Number(prefs.muted), peer)
  }

  markSeen(peer: string, seq: number): void {
    const current = this.local(peer)?.seen ?? 0
    if (seq <= current || !this.db.one('SELECT 1 FROM messages WHERE peer=? AND seq=? AND incoming=1', peer, seq)) return
    this.db.transaction(() => {
      this.ensure(peer)
      this.db.run('UPDATE contact_settings SET seen=? WHERE peer=?', seq, peer)
    })
  }

  setTyping(peer: string, active: boolean): void {
    if (active) this.typingUntil.set(peer, this.now() + 5000)
    else this.typingUntil.delete(peer)
  }

  setAvatar(peer: string, photo: string | null): void {
    if (photo !== null && (photo.length > 65536 || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(photo))) {
      throw new Error('头像格式无效')
    }
    this.db.transaction(() => {
      if (photo) this.db.run('INSERT OR REPLACE INTO contact_avatars VALUES(?,?)', peer, photo)
      else this.db.run('DELETE FROM contact_avatars WHERE peer=?', peer)
    })
  }

  self(): Pick<Presence, 'state' | 'bio'> {
    const row = this.db.one<{ away: number; bio: string; focus_until: number }>(
      'SELECT away,bio,focus_until FROM my_status JOIN identity USING(id)')!
    return { state: row.focus_until > this.now() ? 'busy' : row.away ? 'away' : 'online', bio: row.bio }
  }

  reply(peer: string): Presence {
    const read = this.db.one<{ msg_id: string }>(`SELECT msg_id FROM messages m JOIN contact_settings c
      ON m.peer=c.peer AND m.seq=c.seen WHERE m.peer=? AND m.incoming=1`, peer)
    return { ...this.self(), typing: (this.typingUntil.get(peer) ?? 0) > this.now(),
      ...(read ? { read: read.msg_id } : {}) }
  }

  // Only an authenticated response to a fresh nonce reaches this method.
  observe(peer: string, presence: Presence): void {
    this.live.set(peer, { at: this.now(), presence })
    const local = this.local(peer)
    const read = presence.read && this.db.one<{ seq: number }>(
      'SELECT seq FROM messages WHERE peer=? AND incoming=0 AND msg_id=?', peer, presence.read)
    const through = read ? read.seq : 0
    if ((local?.bio ?? '') === presence.bio && through <= (local?.read_through ?? 0)) return
    this.db.transaction(() => {
      this.ensure(peer)
      this.db.run('UPDATE contact_settings SET bio=?,read_through=max(read_through,?) WHERE peer=?',
        presence.bio, through, peer)
    })
  }

  describe(friend: Friend): Contact {
    const peer = friend.pubkey
    const local = this.local(peer)
    const last = this.live.get(peer)
    const presence = last && this.now() - last.at < 9000 ? last.presence : undefined
    const unread = this.db.one<{ n: number }>(`SELECT count(*) AS n FROM messages
      WHERE peer=? AND seq>? AND incoming=1 AND (expires_at IS NULL OR expires_at>?)`,
      peer, local?.seen ?? 0, this.now())!.n
    const latest = this.db.one<{ envelope: string }>(`SELECT envelope FROM messages
      WHERE peer=? AND (expires_at IS NULL OR expires_at>?) ORDER BY seq DESC LIMIT 1`, peer, this.now())
    return {
      avatar: this.db.one<{ photo: string }>('SELECT photo FROM contact_avatars WHERE peer=?', peer)?.photo,
      ...friend, remark: local?.remark ?? '', tags: JSON.parse(local?.tags ?? '[]'),
      pinned: !!local?.pinned, muted: !!local?.muted, unread,
      readThrough: local?.read_through ?? 0, latest: latest && JSON.parse(latest.envelope),
      state: presence?.state ?? 'offline', typing: !!presence?.typing, bio: presence?.bio ?? local?.bio ?? ''
    }
  }
}
