// Funções puras dos relatórios (período, agrupamento, CSV). Testáveis sem banco.

export type PeriodKey = '7d' | '30d' | '90d' | '12m' | 'mes' | 'mes-passado'
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: 'Últimos 7 dias' },
  { key: '30d', label: 'Últimos 30 dias' },
  { key: '90d', label: 'Últimos 90 dias' },
  { key: 'mes', label: 'Este mês' },
  { key: 'mes-passado', label: 'Mês passado' },
  { key: '12m', label: 'Últimos 12 meses' },
]

export type Granularity = 'day' | 'week' | 'month'

const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Período → dias "AAAA-MM-DD" (Brasília) de/até, inclusive. today = dia de hoje em Brasília. */
export function resolvePeriod(key: string | undefined, today: string): { key: PeriodKey; from: string; to: string; label: string; granularity: Granularity } {
  const k = (PERIODS.find((p) => p.key === key)?.key ?? '30d') as PeriodKey
  let from = today
  let to = today
  const [y, m] = today.split('-').map(Number)
  switch (k) {
    case '7d': from = addDays(today, -6); break
    case '30d': from = addDays(today, -29); break
    case '90d': from = addDays(today, -89); break
    case '12m': from = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10); break
    case 'mes': from = `${today.slice(0, 7)}-01`; break
    case 'mes-passado': {
      from = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
      to = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10)
      break
    }
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  const granularity: Granularity = days <= 31 ? 'day' : days <= 120 ? 'week' : 'month'
  return { key: k, from, to, label: PERIODS.find((p) => p.key === k)!.label, granularity }
}

/** Início do balde (dia, segunda-feira da semana, ou mês) de um dia "AAAA-MM-DD". */
export function bucketOf(day: string, g: Granularity): string {
  if (g === 'day') return day
  if (g === 'month') return `${day.slice(0, 7)}-01`
  const d = new Date(`${day}T00:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7 // segunda = 0
  return addDays(day, -dow)
}

/** Lista de baldes cobrindo o período (em ordem). */
export function buckets(from: string, to: string, g: Granularity): string[] {
  const out: string[] = []
  let b = bucketOf(from, g)
  while (b <= to) {
    out.push(b)
    if (g === 'day') b = addDays(b, 1)
    else if (g === 'week') b = addDays(b, 7)
    else {
      const [y, m] = b.split('-').map(Number)
      b = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
    }
  }
  return out
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export function bucketLabel(b: string, g: Granularity) {
  const [y, m, d] = b.split('-')
  if (g === 'month') return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`
  return `${d}/${m}`
}

/** Soma valores diários dentro dos baldes. */
export function groupDaily(rows: { day: string; value: number }[], from: string, to: string, g: Granularity) {
  const map = new Map<string, number>()
  for (const r of rows) {
    if (r.day < from || r.day > to) continue
    const b = bucketOf(r.day, g)
    map.set(b, (map.get(b) ?? 0) + r.value)
  }
  return buckets(from, to, g).map((b) => ({ bucket: b, value: map.get(b) ?? 0 }))
}

/** Taxa em % com 1 casa (null se não dá para calcular). */
export function rate(part: number, whole: number) {
  if (!whole) return null
  return Math.round((part / whole) * 1000) / 10
}

/** CSV com ";" (o Excel em português abre direto) e BOM UTF-8. */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return ''
    let s = String(v)
    // Evita fórmula no Excel (CSV injection).
    if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + [header, ...rows].map((r) => r.map(esc).join(';')).join('\r\n') + '\r\n'
}

/** Centavos → "123,45" (CSV em pt-BR). */
export const csvMoney = (c: number) => (c / 100).toFixed(2).replace('.', ',')
