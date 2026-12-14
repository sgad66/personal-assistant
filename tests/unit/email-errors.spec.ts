import { describe, expect, it } from 'vitest'
import { friendlyImapError } from '../../src/main/connectors/email-errors'

describe('IMAP structured errors', () => {
  it('uses authentication metadata when the message is generic', () => {
    expect(friendlyImapError({ message: 'Command failed', authenticationFailed: true })).toContain('认证被拒绝')
  })
  it('classifies server response without exposing credentials or raw commands', () => {
    const result = friendlyImapError({ message: 'Command failed', responseText: 'IMAP disabled for user secret@example.com', command: 'LOGIN secret password' })
    expect(result).toContain('客户端权限')
    expect(result).not.toMatch(/secret|password/)
  })
  it('distinguishes network failures and rate limits', () => {
    expect(friendlyImapError({ code: 'ECONNRESET' })).toContain('网络')
    expect(friendlyImapError({ message: 'Command failed', responseText: 'Too many connections' })).toContain('稍后重试')
  })
  it('does not confuse disabled LOGIN authentication with disabled IMAP service', () => {
    const result = friendlyImapError({ message: 'Command failed', responseText: 'LOGIN disabled', authenticationFailed: true })
    expect(result).toContain('认证被拒绝')
    expect(result).not.toContain('服务未启用')
  })
  it('does not treat temporary service unavailability as disabled IMAP', () => {
    expect(friendlyImapError({ message: 'Command failed', responseText: 'Service temporarily not available' })).toContain('稍后重试')
  })
  it('does not attribute an unknown command failure to an incorrect password', () => {
    expect(friendlyImapError(new Error('Command failed'))).toContain('IMAP 操作')
    expect(friendlyImapError(new Error('private payload'))).not.toContain('private payload')
  })
})
