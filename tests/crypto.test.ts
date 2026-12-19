import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { decrypt, encrypt, randomToken, safeEqual } from '@/lib/crypto'

const KEY = randomBytes(32).toString('base64')

describe('AES-256-GCM', () => {
  it('cifra e decifra', () => {
    const c = encrypt('$aact_hmlg_segredo', KEY)
    expect(c.startsWith('v1:')).toBe(true)
    expect(c).not.toContain('segredo')
    expect(decrypt(c, KEY)).toBe('$aact_hmlg_segredo')
  })
  it('usa IV aleatório (mesmo texto, cifras diferentes)', () => {
    expect(encrypt('x', KEY)).not.toBe(encrypt('x', KEY))
  })
  it('detecta adulteração', () => {
    const [v, iv, tag, data] = encrypt('valor', KEY).split(':')
    const flipped = Buffer.from(data, 'base64')
    flipped[0] ^= 1
    expect(() => decrypt([v, iv, tag, flipped.toString('base64')].join(':'), KEY)).toThrow()
  })
  it('falha com a chave errada', () => {
    expect(() => decrypt(encrypt('valor', KEY), randomBytes(32).toString('base64'))).toThrow()
  })
  it('aceita chave em hex e recusa chave curta', () => {
    const hex = randomBytes(32).toString('hex')
    expect(decrypt(encrypt('a', hex), hex)).toBe('a')
    expect(() => encrypt('a', 'curta')).toThrow(/ENCRYPTION_KEY/)
  })
  it('token e comparação segura', () => {
    const t = randomToken()
    expect(t.length).toBeGreaterThanOrEqual(40)
    expect(safeEqual(t, t)).toBe(true)
    expect(safeEqual(t, t + 'x')).toBe(false)
  })
})
