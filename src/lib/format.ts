// Funções puras de formatação/validação (usadas no navegador, no servidor e nos testes).

export const onlyDigits = (s: string) => (s || '').replace(/\D+/g, '')

// ---------- CPF ----------

/** Valida CPF pelos dígitos verificadores (aceita com ou sem máscara). */
export function isValidCpf(input: string): boolean {
  const cpf = onlyDigits(input)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false
  const d = cpf.split('').map(Number)
  for (const len of [9, 10]) {
    let sum = 0
    for (let i = 0; i < len; i++) sum += d[i] * (len + 1 - i)
    const check = ((sum * 10) % 11) % 10
    if (check !== d[len]) return false
  }
  return true
}

export function maskCpf(input: string) {
  const d = onlyDigits(input).slice(0, 11)
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
}

// ---------- WhatsApp ----------

/** (11) 98765-4321 / (11) 3456-7890 */
export function maskPhone(input: string) {
  let d = onlyDigits(input)
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d.length ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export function isValidPhone(input: string) {
  const d = onlyDigits(input)
  return (d.length === 10 || d.length === 11) && !d.startsWith('0')
}

/** Link wa.me com DDI 55. */
export function waLink(phone: string, text?: string) {
  const d = onlyDigits(phone)
  const full = d.startsWith('55') && d.length > 11 ? d : `55${d}`
  return `https://wa.me/${full}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

// ---------- Dinheiro ----------

/**
 * Converte texto em centavos. Aceita "R$ 1.234,56", "1234,56", "1234.56", "1.234", "99".
 * Retorna null se não for um valor válido.
 */
export function parseMoneyToCents(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null
  let s = input.replace(/R\$\s?/i, '').replace(/\s+/g, '').trim()
  if (!s) return null
  if (!/^-?[\d.,]+$/.test(s)) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastComma > lastDot) {
    // Vírgula decimal (padrão BR): pontos são milhar.
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (lastDot > -1 && lastComma > -1) {
    // Ponto decimal com vírgula de milhar (1,234.56).
    s = s.replace(/,/g, '')
  } else if (lastDot > -1) {
    // Só pontos: "1.234" é milhar; "12.5" / "12.50" é decimal.
    const parts = s.split('.')
    const tail = parts[parts.length - 1]
    if (parts.length > 2 || tail.length === 3) s = s.replace(/\./g, '')
  }
  if ((s.match(/\./g) || []).length > 1) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100)
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const formatCents = (cents: number) => brl.format((cents || 0) / 100)

/** Máscara de digitação estilo caixa: digita 12345 → "123,45". */
export function maskMoneyInput(input: string) {
  const d = onlyDigits(input).replace(/^0+(?=\d)/, '').slice(0, 11)
  if (!d) return ''
  const cents = Number(d)
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100)
}

// ---------- Datas ----------

const TZ = 'America/Sao_Paulo'

/** "AAAA-MM" do instante informado, no fuso de São Paulo. */
export function monthKey(d: Date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(d)
  return `${p.find((x) => x.type === 'year')!.value}-${p.find((x) => x.type === 'month')!.value}`
}

/** "AAAA-MM-DD" no fuso de São Paulo. */
export function dayKey(d: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** Datas "só dia" (coluna DATE) vêm como meia-noite UTC: formatar em UTC. */
export function formatDateOnly(d: Date | null | undefined) {
  if (!d) return '—'
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
}

export function formatDateTime(d: Date | null | undefined) {
  if (!d) return '—'
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
}

export function formatDate(d: Date | null | undefined) {
  if (!d) return '—'
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
}

/** "há 3 dias", "agora há pouco"… */
export function timeAgo(d: Date | null | undefined, now = new Date()) {
  if (!d) return null
  const s = Math.round((now.getTime() - d.getTime()) / 1000)
  if (s < 60) return 'agora há pouco'
  const m = Math.round(s / 60)
  if (m < 60) return `há ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `há ${h} h`
  const days = Math.round(h / 24)
  if (days < 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`
  const months = Math.round(days / 30)
  if (months < 12) return `há ${months} ${months === 1 ? 'mês' : 'meses'}`
  const y = Math.round(months / 12)
  return `há ${y} ${y === 1 ? 'ano' : 'anos'}`
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
/** "2026-12" → "dez/26" */
export function shortMonth(key: string) {
  const [y, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`
}

/** Últimos n meses ("AAAA-MM"), do mais antigo ao atual. */
export function lastMonths(n: number, now = new Date()) {
  const [y, m] = monthKey(now).split('-').map(Number)
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const t = new Date(Date.UTC(y, m - 1 - i, 1))
    out.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

/** Vencimento do mês "AAAA-MM" no dia informado (limitado ao último dia do mês), como Date UTC 00:00. */
export function dueDateFor(month: string, day: number) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1, Math.min(Math.max(1, day), last)))
}

export function slugify(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

/** Início do mês "AAAA-MM" em Brasília (UTC-3, sem horário de verão desde 2019), como instante UTC. */
export function monthStart(key: string) {
  return new Date(`${key}-01T03:00:00Z`)
}

/** Mês seguinte a "AAAA-MM". */
export function nextMonth(key: string) {
  const [y, m] = key.split('-').map(Number)
  const t = new Date(Date.UTC(y, m, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}

// ---------- CEP / CNPJ ----------

/** 01310-100 */
export function maskCep(input: string) {
  const d = onlyDigits(input).slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

/** 12.345.678/0001-90 */
export function maskCnpj(input: string) {
  const d = onlyDigits(input).slice(0, 14)
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}

/** CPF ou CNPJ conforme a quantidade de dígitos. */
export const maskCpfCnpj = (input: string) => (onlyDigits(input).length > 11 ? maskCnpj(input) : maskCpf(input))
