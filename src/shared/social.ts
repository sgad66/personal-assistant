import { z } from 'zod'

const id = z.string().uuid()
const time = z.number().int().nonnegative().max(8640000000000000)
const text = (max: number) => z.string().min(1).max(max).regex(/\S/u)
const pubkey = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const signature = z.string().regex(/^[A-Za-z0-9_-]{86}$/)
const interval = { start: time, end: time }
const ordered = (x: { start: number; end: number }) => x.end > x.start
const windowSchema = z.object(interval).strict().refine(ordered)
const invite = z.object({
  ...interval, title: text(50), location: text(100).optional(), note: text(2000).optional()
}).strict().refine(x => ordered(x) && x.start % 60000 === 0 && x.end % 60000 === 0,
  '起止时间须对齐到分钟，结束须晚于开始')
const capsule = z.object({
  title: text(150), summary: text(4000), points: z.array(text(1000)).max(24),
  code: text(16000).optional(), tags: z.array(text(50)).max(16), source: text(500)
}).strict()
const skill = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('prompt'), name: text(80), template: text(8000) }).strict(),
  z.object({ kind: z.literal('filter'), name: text(80), contains: text(200),
    action: z.enum(['mute','highlight']) }).strict(),
  z.object({ kind: z.literal('parser'), name: text(80), language: z.enum(['js','python']),
    script: text(16000) }).strict()
])
const pomodoro = { session_id: id, started_at: time, duration_sec: z.number().int().min(1).max(14400) }
const item = { list_id: id, item_id: id, updated_at: time }
export const focusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['focus','dnd']), until: time }).strict(),
  z.object({ status: z.literal('available'), until: z.literal(0) }).strict()
])
const header = {
  msg_id: id, sender_pubkey: pubkey, recipient_pubkey: pubkey, timestamp: time, signature
}
function message<K extends string, P extends z.ZodTypeAny>(type: K, payload: P) {
  return z.object({ ...header, type: z.literal(type), payload }).strict()
}

export const envelopeSchema = z.discriminatedUnion('type', [
  message('chat', z.object({ text: text(4000), reply_to: id.optional(), urgent: z.boolean().optional(),
    file: z.object({ name: text(160).regex(/^[^\\/\x00-\x1f]+$/), data: z.string().min(4).max(109228)
      .regex(/^[a-zA-Z0-9+/]+={0,2}$/).refine(s => s.length % 4 === 0) }).strict().optional()
  }).strict()),
  message('reaction', z.object({ target_id: id, emoji: text(32).regex(/\p{Extended_Pictographic}|\p{Regional_Indicator}/u) }).strict()),
  message('schedule_invite', invite),
  message('schedule_reply', z.object({ invite_id: id, status: z.enum(['accepted','declined']) }).strict()),
  message('availability_query', z.object(interval).strict().refine(x => ordered(x) && x.end-x.start <= 7*86400000)),
  message('availability_response', z.object({ query_id: id, windows: z.array(windowSchema).max(512) }).strict()),
  message('focus_status', focusSchema),
  message('knowledge_capsule', capsule),
  message('pomodoro_sync', z.discriminatedUnion('action', [
    z.object({ ...pomodoro, action: z.literal('start') }).strict(),
    z.object({ ...pomodoro, action: z.literal('join') }).strict(),
    z.object({ ...pomodoro, action: z.literal('end'), checkin: text(300) }).strict()
  ])),
  message('skill_config', skill),
  message('checklist_sync', z.discriminatedUnion('action', [
    z.object({ ...item, action: z.literal('upsert'), text: text(300), checked: z.boolean() }).strict(),
    z.object({ ...item, action: z.literal('delete') }).strict()
  ])),
  message('meetup_card', z.discriminatedUnion('action', [
    z.object({ action: z.literal('create'), location: text(300), note: text(500).optional(), expires_at: time }).strict(),
    z.object({ action: z.literal('on_way'), card_id: id }).strict()
  ]))
])
export const presenceSchema = z.object({
  state: z.enum(['online','busy','away']), bio: z.string().max(80), typing: z.boolean(), read: id.optional()
}).strict()
export const pingSchema = message('ping', z.object({ presence: z.literal(true).optional() }).strict())
export const ackSchema = message('ack', z.object({ for_signature: signature, presence: presenceSchema.optional() }).strict())
export const cardSchema = z.object({ nickname: text(40), pubkey, address: text(80), signature }).strict()
export type Card = z.infer<typeof cardSchema>
export type Envelope = z.infer<typeof envelopeSchema>
export type Packet = Envelope | z.infer<typeof pingSchema>
export type Ack = z.infer<typeof ackSchema>
export type Payload<K extends Envelope['type']> = Extract<Envelope, { type: K }>['payload']
export type Draft = { [K in Envelope['type']]: { type: K; payload: Payload<K> } }[Envelope['type']]
export type Interval = z.infer<typeof windowSchema>
export type Friend = Pick<Card, 'nickname' | 'address' | 'pubkey'> & { focus_until: number }
export type Presence = z.infer<typeof presenceSchema>
export const preferencesSchema = z.object({
  remark: z.string().trim().max(40), tags: z.array(text(24)).max(12),
  pinned: z.boolean(), muted: z.boolean()
}).strict()
export type ContactPrefs = z.infer<typeof preferencesSchema>
export type Contact = Friend & ContactPrefs & {
  avatar?: string
  state: Presence['state'] | 'offline'
  bio: string
  typing: boolean
  unread: number
  latest?: Envelope
  readThrough: number
}
export interface HistoryOptions { peer: string; before?: number; query?: string; shared?: boolean }
export interface Entry {
  seq: number
  message: Envelope
  incoming: boolean
  pending: boolean
  conflict: boolean
  status?: 'pending' | 'accepted' | 'declined'
  imported: boolean
  onWay: boolean
  currentItem?: boolean
  timerState?: string
}
export type SocialAction =
  | { op: 'view' }
  | { op: 'inbox'; peer?: string }
  | { op: 'history'; options: HistoryOptions }
  | { op: 'seen'; peer: string; seq: number }
  | { op: 'typing'; peer: string; active: boolean }
  | { op: 'preferences'; peer: string; prefs: ContactPrefs }
  | { op: 'avatar'; peer: string; photo: string | null }
  | { op: 'status'; state: Presence['state']; bio: string }
  | { op: 'start'; nickname: string; address: string }
  | { op: 'stop' }
  | { op: 'add'; card: string; prefs?: Partial<ContactPrefs> }
  | { op: 'remove'; peer: string }
  | { op: 'send'; peer: string; draft: Draft }
  | { op: 'focus'; payload: Payload<'focus_status'> }
  | { op: 'decide'; id: string; accept: boolean }
  | { op: 'import'; id: string }
  | { op: 'search'; query: string }
export interface SocialView {
  online: boolean
  card: string
  me: Friend
  friends: Contact[]
  state: Presence['state']
  bio: string
  selected?: string
  more?: boolean
  history: Entry[]
  matches?: Payload<'knowledge_capsule'>[]
  error?: string
}
