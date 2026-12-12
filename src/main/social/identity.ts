import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { cardSchema, type Card } from '@shared/social'
import type { SocialStore } from './store'

export interface SecretBox {
  seal(value: string): string
  open(value: string): string
}

export function endpoint(address: string): URL {
  const match = /^http:\/\/([\d.]+):([1-9]\d{0,4})$/.exec(address)
  if (!match || !isIPv4(match[1]) || Number(match[2]) < 1024 || Number(match[2]) > 65535) {
    throw new Error('请输入 http://内网IPv4:端口（1024–65535）')
  }
  const [a,b] = match[1].split('.').map(Number)
  if (!(a === 10 || a === 127 || (a === 192 && b === 168) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127))) {
    throw new Error('仅允许内网、虚拟局域网或回环地址')
  }
  return new URL(address)
}

// Protocol v1 has only integer numbers. Object order is irrelevant, array order is preserved.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return '{' + Object.keys(obj).sort().filter(k => obj[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function bytes(domain: 'card' | 'packet', value: object): Buffer {
  return Buffer.from('pa-social/1/' + domain + '\n' + canonical(value))
}

export function validSignature(key: string, signed: { signature: string }, domain: 'card' | 'packet' = 'packet'): boolean {
  try {
    const { signature, ...body } = signed
    const raw = Buffer.from(signature, 'base64url')
    if (raw.toString('base64url') !== signature || Buffer.from(key, 'base64url').toString('base64url') !== key) return false
    const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: key } })
    return verify(null, bytes(domain, body), publicKey, raw)
  } catch {
    return false
  }
}

export function decodeCard(encoded: string): Card {
  if (!encoded || encoded.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('无效名片')
  const card = cardSchema.parse(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')))
  endpoint(card.address)
  if (!validSignature(card.pubkey, card, 'card')) throw new Error('名片签名无效')
  return card
}

export function loadIdentity(db: SocialStore, nickname: string, address: string, box?: SecretBox) {
  endpoint(address)
  let row = db.one<{ pubkey: string; secret: string }>('SELECT pubkey,secret FROM identity')
  if (!row) {
    const jwk = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' })
    const pubkey = jwk.x!
    const secret = box ? box.seal(jwk.d!) : jwk.d!
    cardSchema.pick({ nickname: true }).parse({ nickname })
    db.transaction(() => db.run('INSERT INTO identity(id,pubkey,secret,nickname,address) VALUES(1,?,?,?,?)',
      pubkey, secret, nickname, address))
    row = { pubkey, secret }
  }
  const { pubkey, secret } = row
  const privateKey = createPrivateKey({ format: 'jwk', key: {
    kty: 'OKP', crv: 'Ed25519', x: pubkey, d: box ? box.open(secret) : secret
  } })
  const seal = <T extends object>(body: T, domain: 'packet' | 'card' = 'packet') => ({
    ...body, signature: sign(null, bytes(domain, body), privateKey).toString('base64url')
  })
  return {
    pubkey, seal,
    card() {
      const profile = db.one<{ nickname: string; address: string }>('SELECT nickname,address FROM identity')!
      return Buffer.from(JSON.stringify(seal({ pubkey, ...profile }, 'card'))).toString('base64url')
    }
  }
}
export type Identity = ReturnType<typeof loadIdentity>
