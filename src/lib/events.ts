// Regras puras do registro de cliques da vitrine (testáveis).
import { createHash } from 'node:crypto'

const BOT_RE =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|facebot|whatsapp|telegram|discord|skype|embedly|preview|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|httpclient|okhttp|axios|node-fetch|undici|go-http|java\/|libwww|scrapy|postman|insomnia/i

/** Robôs, pré-visualizações de link e ferramentas não contam como visita. Sem user-agent também não. */
export function isBot(userAgent: string | null | undefined) {
  const ua = (userAgent || '').trim()
  if (ua.length < 20) return true
  if (!/mozilla|opera/i.test(ua)) return true
  return BOT_RE.test(ua)
}

/** Hash anônimo do visitante, muda todo dia (não guarda IP). */
export function visitorHash(ip: string, ua: string, day: string, secret: string) {
  return createHash('sha256').update(`${secret}|${day}|${ip}|${ua}`).digest('hex').slice(0, 32)
}

/** Janela deslizante em memória: até `max` eventos por chave a cada `windowMs`; e "uma vez por janela" para dedupe. */
export class EventLimiter {
  private hits = new Map<string, number[]>()
  private seen = new Map<string, number>()
  constructor(private max = 60, private windowMs = 60_000, private dedupeMs = 30 * 60_000, private now = () => Date.now()) {}

  /** false se passou do limite (por IP). */
  allow(key: string) {
    const t = this.now()
    const arr = (this.hits.get(key) || []).filter((x) => x > t - this.windowMs)
    if (arr.length >= this.max) {
      this.hits.set(key, arr)
      return false
    }
    arr.push(t)
    this.hits.set(key, arr)
    this.gc(t)
    return true
  }

  /** true na primeira vez que a chave aparece na janela de dedupe (ex.: mesma pessoa vendo o mesmo produto). */
  first(key: string) {
    const t = this.now()
    const last = this.seen.get(key)
    if (last && last > t - this.dedupeMs) return false
    this.seen.set(key, t)
    return true
  }

  private gc(t: number) {
    if (this.hits.size + this.seen.size < 50_000) return
    for (const [k, v] of this.hits) if (!v.some((x) => x > t - this.windowMs)) this.hits.delete(k)
    for (const [k, v] of this.seen) if (v < t - this.dedupeMs) this.seen.delete(k)
  }
}
