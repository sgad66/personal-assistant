import { randomUUID } from 'node:crypto'
import { ackSchema, type Envelope, type Friend, type Packet } from '@shared/social'
import { validSignature, type Identity } from './identity'
import type { SocialStore } from './store'
import type { Transport } from './transport'

type Job = { seq: number; envelope: string; next_try: number; attempts: number; expires_at: number | null }

export class OutboxWorker {
  private timer?: NodeJS.Timeout
  private running = new Map<string, Promise<void>>()

  constructor(private db: SocialStore, private identity: Identity, private transport: Transport,
    private tickMs: number, private now: () => number, private notify: () => void) {}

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
    await Promise.all(this.running.values())
  }

  tick(): void {
    if (!this.timer) return
    this.notify()
    const friends = this.db.rows<Friend>(`SELECT * FROM friends WHERE trusted=1 AND
      EXISTS(SELECT 1 FROM outbox WHERE peer=pubkey)`)
    for (const friend of friends) {
      const peer = friend.pubkey
      if (this.running.has(peer)) continue
      this.running.set(peer, this.drain(friend)
        .catch(error => console.warn('社交发件箱写入失败', error))
        .finally(() => this.running.delete(peer)))
    }
  }

  private async exchange(friend: Friend, packet: Packet): Promise<void> {
    const ack = ackSchema.parse(await this.transport.send(friend.address, packet))
    if (ack.sender_pubkey !== friend.pubkey || ack.recipient_pubkey !== this.identity.pubkey ||
        ack.payload.for_signature !== packet.signature || !validSignature(friend.pubkey, ack)) {
      throw new Error('无效回执')
    }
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
