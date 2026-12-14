import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { BUPT_NOTICES } from '@shared/website'
import { websiteRows, websiteUrl } from '@main/connectors/website-rules'
import { WebsiteVault } from '@main/connectors/website-vault'

it('网站登录只能使用安全地址，拒绝凭据、登录回调、内网 IP 与跨域详情', () => {
  expect(websiteUrl(BUPT_NOTICES.replace('https:', 'http:'))).toBe(BUPT_NOTICES)
  expect(websiteUrl('../info/123.html?utm_source=x#section', BUPT_NOTICES)).toBe('https://my.bupt.edu.cn/info/123.html')
  for (const value of [
    'file:///secret', 'javascript:alert(1)', 'https://person:pw@site.example/', 'https://127.1/',
    'https://[::1]/', 'https://localhost/', 'https://portal.example/logout', 'https://portal.example/list;jsessionid=ab',
    'https://portal.example/?ti%63ket=test', 'https://site.example/?access_token=xx',
    'https://site.example/?code=xx', 'https://site.example/#session', 'https://site.example/redirect?url=https://foo'
  ]) expect(websiteUrl(value)).toBeUndefined()
  expect(websiteUrl('https://other.example/info/123.html', BUPT_NOTICES)).toBeUndefined()
})

it('只识别本站通知和日期，过滤重复、导航、认证页和带签名的地址', () => {
  const page = { login: false, body: '', links: [
    { title: '首页', href: '/' }, { title: '新闻栏目', href: '/news/list.html' },
    { title: '旧消息', href: '/logout', date: '2026-01-01' },
    { title: '通知内容', href: '/info/123.html', date: '2026-01-02' },
    { title: '重复通知', href: '/info/123.html?utm_medium=abc' },
    { title: '通知内容', href: '/info/456.html?token=test', date: '2026-01-03' }
  ] }
  const rows = websiteRows(page, BUPT_NOTICES)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ title: '通知内容', link: 'https://my.bupt.edu.cn/info/123.html', date: '2026-01-02' })
  expect(() => websiteRows({ ...page, login: true }, BUPT_NOTICES)).toThrow('登录')
  expect(() => websiteRows({ ...page, links: [] }, BUPT_NOTICES)).toThrow('列表')
})

it('系统加密不可用时不落盘，已有密文无法解密时保留，清除仅删除当前来源', () => {
  const directory = mkdtempSync(join(tmpdir(), 'pa-website-vault-'))
  const id = randomUUID()
  let plain = ''
  const cipher = {
    isEncryptionAvailable: vi.fn(() => false), getSelectedStorageBackend: () => 'gnome_libsecret' as const,
    encryptString: vi.fn((text: string) => { plain = text; return Buffer.from('opaque') }),
    decryptString: vi.fn(() => plain)
  }
  try {
    const vault = new WebsiteVault(directory, cipher)
    const record = { value: 'fixture-only' }
    expect(vault.write(id, record)).toBe(false)
    expect(cipher.encryptString).not.toHaveBeenCalled()
    expect(readdirSync(directory)).toEqual([])
    cipher.isEncryptionAvailable.mockReturnValue(true)
    expect(vault.write(id, record)).toBe(true)
    const path = join(directory, 'website-session-' + id + '.enc')
    expect(readFileSync(path, 'utf8')).toBe('opaque')
    expect(vault.read(id)).toEqual(record)
    cipher.decryptString.mockImplementationOnce(() => { throw new Error('locked') })
    expect(() => vault.read(id)).toThrow()
    expect(vault.read(id)).toEqual(record)
    expect(vault.write('../escape', record)).toBe(false)
    vault.remove(id)
    expect(existsSync(path)).toBe(false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
