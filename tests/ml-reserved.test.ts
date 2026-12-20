import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { handOverTokens, reservedTokenFile } from '@/lib/mercadolivre/reserved'

describe('conta do ML reservada (Financio)', () => {
  it('acha o arquivo só da conta listada', () => {
    const env = '1325516244:/root/emdia/ml-tokens.json, 99:/tmp/x.json'
    expect(reservedTokenFile('1325516244', env)).toBe('/root/emdia/ml-tokens.json')
    expect(reservedTokenFile('99', env)).toBe('/tmp/x.json')
    expect(reservedTokenFile('132551624', env)).toBeNull()
    expect(reservedTokenFile('1325516244', '')).toBeNull()
    expect(reservedTokenFile('1325516244', undefined)).toBeNull()
  })

  it('entrega os tokens novos mantendo os campos do outro sistema', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ml-res-'))
    const file = join(dir, 'ml-tokens.json')
    writeFileSync(file, JSON.stringify({ access_token: 'velho', refresh_token: 'velho-r', user_id: 1325516244, escopo: 'offline_access read write', em: 'x' }))
    const expiresAt = new Date('2026-12-20T06:00:00Z')
    handOverTokens(file, '1325516244', { accessToken: 'APP_USR-novo', refreshToken: 'TG-novo', expiresAt }, new Date('2026-12-20T00:00:00Z'))
    const j = JSON.parse(readFileSync(file, 'utf8'))
    expect(j).toMatchObject({ access_token: 'APP_USR-novo', refresh_token: 'TG-novo', user_id: 1325516244, expira_ms: expiresAt.getTime(), escopo: 'offline_access read write', em: 'x', renovado_por: 'brixly-lojas' })
    expect(readdirSync(dir)).toEqual(['ml-tokens.json'])
  })
})
