// Limite simples em memória (um processo só): 5 tentativas erradas por 15 min por IP+e-mail e 20 por IP.
const MAX_PER_KEY = 5
const MAX_PER_IP = 20
const WINDOW_MS = 15 * 60 * 1000

const hits = new Map<string, { n: number; until: number }>()

function bump(key: string) {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || h.until < now) hits.set(key, { n: 1, until: now + WINDOW_MS })
  else h.n++
}

function count(key: string) {
  const h = hits.get(key)
  return h && h.until >= Date.now() ? h.n : 0
}

export function isBlocked(ip: string, email: string) {
  return count(`k:${ip}:${email}`) >= MAX_PER_KEY || count(`ip:${ip}`) >= MAX_PER_IP
}

export function registerFailure(ip: string, email: string) {
  bump(`k:${ip}:${email}`)
  bump(`ip:${ip}`)
}

export function clearFailures(ip: string, email: string) {
  hits.delete(`k:${ip}:${email}`)
}

// ---------- Limite por quantidade (vitrine: cotação de frete e criação de pedido) ----------
const counters = new Map<string, number[]>()

/** true se ainda cabe mais uma ação com esta chave na janela (e já conta esta). Ex.: até 8 pedidos por IP a cada 10 min. */
export function allowHit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const arr = (counters.get(key) || []).filter((t) => t > now - windowMs)
  if (arr.length >= max) {
    counters.set(key, arr)
    return false
  }
  arr.push(now)
  counters.set(key, arr)
  if (counters.size > 20_000) for (const [k, v] of counters) if (!v.some((t) => t > now - windowMs)) counters.delete(k)
  return true
}
