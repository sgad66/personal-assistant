import { randomUUID } from 'node:crypto'
import { ackSchema, type Ack, type Envelope, type Friend, type Packet } from '@shared/social'
import type { Contacts } from './contacts'
import { validSignature, type Identity } from './identity'
import type { SocialStore } from './store'
import type { Transport } from './transport'

type Job = { seq: number; envelope: string; next_try: number; attempts: number; expires_at: number | null }

export class OutboxWorker {
  private timer?: NodeJS.Timeout
  private running = new Map<string, Promise<void>>()
  private probes = new Map<string, Promise<void>>()
  private lastProbe = new Map<string, number>()

  constructor(private db: SocialStore, private identity: Identity, private transport: Transport,
    private tickMs: number, private now: () => number, private notify: () => void, private contacts: Contacts) {}

  start(): void {
    this.timer = setInterval(() => {
      try { this.tick() }
      catch (error) { console.warn('社交队列暂不可用', error) }
    }, this.tickMs)
    this.tick()
  }

  async stop(): Promise<void> {
    clearInterval(this.timer)
    this.timer = undefined
    await this.transport.stop()
    await Promise.all([...this.running.values(), ...this.probes.values()])
    this.lastProbe.clear()
    this.contacts.reset()
  }

  tick(): void {
    if (!this.timer) return
    this.notify()
    const friends = this.db.rows<Friend & { pending: number }>(`SELECT *,
      EXISTS(SELECT 1 FROM outbox WHERE peer=pubkey) AS pending FROM friends WHERE trusted=1`)
    for (const friend of friends) {
      const peer = friend.pubkey
      // A slow presence request must never hold up chat delivery.
      if (!this.probes.has(peer) && this.now() - (this.lastProbe.get(peer) ?? -Infinity) >= 2500) {
        this.lastProbe.set(peer, this.now())
        this.probes.set(peer, this.probe(friend).finally(() => this.probes.delete(peer)))
      }
      if (!friend.pending || this.running.has(peer)) continue
      this.running.set(peer, this.drain(friend)
        .catch(error => console.warn('社交发件箱写入失败', error))
        .finally(() => this.running.delete(peer)))
    }
  }

  private async probe(friend: Friend): Promise<void> {
    try {
      const ack = await this.exchange(friend, this.identity.seal({
        type: 'ping' as const, timestamp: this.now(), msg_id: randomUUID(),
        sender_pubkey: this.identity.pubkey, recipient_pubkey: friend.pubkey, payload: { presence: true as const }
      }))
      if (this.timer && ack.payload.presence && this.db.one(
        'SELECT 1 FROM friends WHERE pubkey=? AND trusted=1 AND address=?', friend.pubkey, friend.address)) {
        this.contacts.observe(friend.pubkey, ack.payload.presence)
      }
    } catch {
      // Failed probes expire naturally. Never persist an online flag across restarts.
    }
  }

  private async exchange(friend: Friend, packet: Packet): Promise<Ack> {
    const ack = ackSchema.parse(await this.transport.send(friend.address, packet))
    if (ack.sender_pubkey !== friend.pubkey || ack.recipient_pubkey !== this.identity.pubkey ||
        ack.payload.for_signature !== packet.signature || !validSignature(friend.pubkey, ack)) {
      throw new Error('无效回执')
    }
    return ack
  }

  private head(friend: Friend): Job | undefined {
    return this.db.one<Job>(`SELECT o.seq,m.envelope,o.next_try,o.attempts,m.expires_at
      FROM outbox o JOIN messages m ON m.seq=o.seq JOIN friends f ON f.pubkey=o.peer
      WHERE o.peer=? AND f.trusted=1 AND f.address=?
      AND (o.urgent=1 OR f.focus_until<=? OR m.expires_at<=?)
      ORDER BY o.seq LIMIT 1`, friend.pubkey, friend.address, this.now(), this.now())
  }

  private async drain(friend: Friend): Promise<void> {
    let probed = false
    while (this.timer) {
      const job = this.head(friend)
      if (!job) return
      if (job.expires_at !== null && job.expires_at <= this.now()) {
        this.db.transaction(() => this.db.run('DELETE FROM outbox WHERE seq=?', job.seq))
        continue
      }
      if (job.next_try > this.now()) return
      try {
        if (!probed) {
          await this.exchange(friend, this.identity.seal({
            type: 'ping' as const, timestamp: this.now(), msg_id: randomUUID(),
            sender_pubkey: this.identity.pubkey, recipient_pubkey: friend.pubkey, payload: {}
          }))
          probed = true
          continue // re-check focus, address, revocation and TTL after the network await
        }
        await this.exchange(friend, JSON.parse(job.envelope) as Envelope)
      } catch {
        if (!this.timer) return
        const retry = this.now() + Math.min(15000, this.tickMs * 2 ** Math.min(6, job.attempts))
        this.db.transaction(() => this.db.run(
          'UPDATE outbox SET next_try=?,attempts=attempts+1 WHERE seq=?', retry, job.seq))
        return
      }
      this.db.transaction(() => this.db.run('DELETE FROM outbox WHERE seq=?', job.seq))
    }
  }
}
