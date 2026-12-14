import { text as readText } from 'node:stream/consumers'
import type { ImapFlow, MessageStructureObject } from 'imapflow'
import { emailDigest, type EmailUpdate } from '@shared/connectors'
import type { ITextUnderstandingProvider } from '../providers/types'
import { monitorExcerpt } from './monitor-excerpt'

export type EmailAssistant = () => Pick<ITextUnderstandingProvider, 'summarizeEmail'> | undefined
export interface EmailCandidate {
  uid: number
  update: EmailUpdate
  text?: string
}

export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Never descend into a forwarded message or a file, even if it contains text.
function textPart(node: MessageStructureObject, type: string): string | undefined {
  if (node.disposition?.toLowerCase() === 'attachment' || node.dispositionParameters?.filename || node.parameters?.name) return
  if (node.type.toLowerCase() === type) return node.part || '1'
  if (!node.type.toLowerCase().startsWith('multipart/')) return
  for (const child of node.childNodes ?? []) {
    const part = textPart(child, type)
    if (part) return part
  }
  return
}

async function readBody(client: ImapFlow, uid: number): Promise<string> {
  const id = String(uid)
  const message = await client.fetchOne(id, { uid: true, bodyStructure: true }, { uid: true })
  if (!message || !message.bodyStructure || message.uid !== uid) return ''
  const plain = textPart(message.bodyStructure, 'text/plain')
  const part = plain || textPart(message.bodyStructure, 'text/html')
  if (!part || !/^\d+(?:\.\d+)*$/.test(part)) return ''
  const { content, meta } = await client.download(id, part, { uid: true, maxBytes: 64 * 1024 })
  if (!content) return ''
  const text = await readText(content)
  if (meta.filename || meta.disposition === 'attachment') return ''
  return plain ? text : htmlToText(text)
}

interface EmailExcerpt { subject: string; body: string }
type Prepared = { input: EmailExcerpt } | { aiIssue: NonNullable<EmailUpdate['aiIssue']> }
const accessCode = /(?:verification|security|sign[ -]?in|one[ -]?time|login|authentication)\s*(?:code|pin|link)|\botp\b|校验码|登录码|一次性代码/i

export async function prepareEmail(client: ImapFlow, mail: EmailCandidate): Promise<Prepared> {
  const subject = monitorExcerpt(mail.update.subject, 240)
  if (!subject || accessCode.test(subject)) return { aiIssue: 'private' }
  const raw = (mail.text ?? await readBody(client, mail.uid))
    .split(/^(?:On .+ wrote:|.*写道[：:]|[- ]{2,}(?:Original Message|原始邮件)[- ]{2,})\s*$/im, 1)[0].trim()
  if (!raw) return { aiIssue: 'noText' }
  const body = monitorExcerpt(raw, 4000)
  if (!body || accessCode.test(body)) return { aiIssue: 'private' }
  return { input: { subject, body } }
}

export async function summarizeEmail(assistant: EmailAssistant | undefined, input: EmailExcerpt): Promise<Pick<EmailUpdate, 'digest' | 'aiIssue'>> {
  try {
    const provider = assistant?.()
    if (!provider?.summarizeEmail) return { aiIssue: 'unavailable' }
    const parsed = emailDigest.safeParse(await provider.summarizeEmail(JSON.stringify(input)))
    if (parsed.success) {
      const { summary, actions, category } = parsed.data
      const deadline = parsed.data.deadline.normalize('NFKC')
      const clean = monitorExcerpt(summary, 240)
      if (clean) return { digest: {
        category, summary: clean,
        actions: actions.map(item => monitorExcerpt(item, 100)).filter((item): item is string => !!item),
        deadline: input.body.includes(deadline) || input.subject.includes(deadline) ? deadline : ''
      } }
    }
  } catch { /* Never surface a provider response or a message body in an error. */ }
  return { aiIssue: 'failed' }
}
