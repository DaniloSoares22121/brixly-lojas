// Cifra AES-256-GCM para segredos guardados no banco (chave do Asaas, token do webhook).
// Formato: "v1:<iv b64>:<tag b64>:<dados b64>". A chave vem de ENCRYPTION_KEY (32 bytes em base64 ou 64 hex).
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto'

function loadKey(raw = process.env.ENCRYPTION_KEY || ''): Buffer {
  const s = raw.trim()
  let key: Buffer | null = null
  if (/^[0-9a-fA-F]{64}$/.test(s)) key = Buffer.from(s, 'hex')
  else if (s) {
    const b = Buffer.from(s, 'base64')
    if (b.length === 32) key = b
  }
  if (!key) throw new Error('ENCRYPTION_KEY ausente ou inválida (precisa de 32 bytes em base64 ou 64 caracteres hex).')
  return key
}

export function hasEncryptionKey() {
  try {
    loadKey()
    return true
  } catch {
    return false
  }
}

export function encrypt(plain: string, rawKey?: string): string {
  const key = loadKey(rawKey)
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':')
}

export function decrypt(payload: string, rawKey?: string): string {
  const [v, iv, tag, data] = payload.split(':')
  if (v !== 'v1' || !iv || !tag || data === undefined) throw new Error('Segredo cifrado em formato desconhecido.')
  const d = createDecipheriv('aes-256-gcm', loadKey(rawKey), Buffer.from(iv, 'base64'))
  d.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8')
}

/** Token aleatório seguro para URL (para o webhook). */
export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url')
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
