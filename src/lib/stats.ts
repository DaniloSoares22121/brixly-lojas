import 'server-only'
import { Prisma } from '@prisma/client'
import { prisma } from './db'
import { dayKey } from './format'

const TZ = 'America/Sao_Paulo'

/** Início do dia "AAAA-MM-DD" em Brasília (UTC-3) como instante UTC. */
export function dayStart(key: string) {
  return new Date(`${key}T03:00:00Z`)
}

export function addDays(key: string, n: number) {
  const [y, m, d] = key.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

/** Lista de dias "AAAA-MM-DD" de from até to (inclusive). */
export function daysBetween(from: string, to: string) {
  const out: string[] = []
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k)
  return out
}

/** Faturamento pago por dia (Brasília) de uma loja. */
export async function revenueByDay(storeId: string, from: string, to: string) {
  const rows = await prisma.$queryRaw<{ d: string; cents: bigint; n: bigint }[]>`
    SELECT to_char(("paidAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS d, SUM("totalCents")::bigint AS cents, COUNT(*)::bigint AS n
    FROM "Order" WHERE "storeId" = ${storeId} AND status = 'PAID' AND "paidAt" >= (${dayStart(from)}::timestamptz AT TIME ZONE 'UTC') AND "paidAt" < (${dayStart(addDays(to, 1))}::timestamptz AT TIME ZONE 'UTC')
    GROUP BY 1`
  const map = new Map(rows.map((r) => [r.d, { cents: Number(r.cents), n: Number(r.n) }]))
  return daysBetween(from, to).map((d) => ({ day: d, cents: map.get(d)?.cents ?? 0, orders: map.get(d)?.n ?? 0 }))
}

export const today = () => dayKey()

export function shortDay(key: string) {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}

export { Prisma }
