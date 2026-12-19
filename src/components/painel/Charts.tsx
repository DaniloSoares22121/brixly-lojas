// Gráficos simples sem JS (server components). Tooltip no hover/foco; tabela escondida para leitores de tela.
import { formatCents } from '@/lib/format'

function niceMax(v: number) {
  if (v <= 0) return 0
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
export type Fmt = 'money' | 'int'
export const fmtValue = (v: number, f: Fmt) => (f === 'money' ? formatCents(v) : new Intl.NumberFormat('pt-BR').format(v))
const axis = (v: number, f: Fmt) => (f === 'money' ? `R$ ${compact.format(v / 100)}` : compact.format(v))

const COLORS = {
  indigo: 'bg-indigo-500 group-hover:bg-indigo-600',
  emerald: 'bg-emerald-500 group-hover:bg-emerald-600',
  fuchsia: 'bg-fuchsia-500 group-hover:bg-fuchsia-600',
  amber: 'bg-amber-400 group-hover:bg-amber-500',
  sky: 'bg-sky-500 group-hover:bg-sky-600',
} as const

export function ColumnChart({ data, label, emptyText, format = 'money', color = 'indigo', height = 'h-56', labelEvery }: {
  data: { key: string; label: string; tip?: string; value: number }[]
  label: string
  emptyText: string
  format?: Fmt
  color?: keyof typeof COLORS
  height?: string
  /** mostra 1 rótulo a cada N barras (muitas barras) */
  labelEvery?: number
}) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)))
  const empty = max === 0
  const every = labelEvery ?? (data.length > 16 ? Math.ceil(data.length / 8) : 1)
  return (
    <figure className="relative">
      <div className={`flex gap-3 ${height}`}>
        <div className="flex w-12 shrink-0 flex-col justify-between pb-6 text-right text-[11px] tabular-nums text-slate-400" aria-hidden>
          {empty ? <span>0</span> : [1, 0.5, 0].map((f) => <span key={f}>{axis(max * f, format)}</span>)}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="absolute inset-x-0 bottom-6 top-0 flex flex-col justify-between" aria-hidden>
            {[0, 1, 2].map((i) => <div key={i} className={`border-t ${i === 2 ? 'border-slate-200' : 'border-dashed border-slate-100'}`} />)}
          </div>
          <div className="absolute inset-0 flex items-end gap-[2px] sm:gap-1">
            {data.map((d, i) => {
              const h = empty ? 0 : (d.value / max) * 100
              return (
                <div key={d.key} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none" tabIndex={0} aria-label={`${d.tip || d.label}: ${fmtValue(d.value, format)}`}>
                  <div className="relative flex w-full flex-1 items-end justify-center">
                    <div className={`w-full max-w-7 rounded-t-[4px] transition-colors ${d.value > 0 ? COLORS[color] : 'bg-transparent'}`} style={{ height: d.value > 0 ? `max(${h}%, 3px)` : 0 }} />
                    <div className="pointer-events-none absolute left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-gray-900 px-2.5 ring-1 ring-white/10 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus:block" style={{ bottom: `calc(${h}% + 4px)` }}>
                      <span className="block text-[10px] uppercase tracking-wide text-gray-400">{d.tip || d.label}</span>
                      <span className="font-semibold tabular-nums">{fmtValue(d.value, format)}</span>
                    </div>
                  </div>
                  <span className={`mt-1.5 h-4.5 truncate text-[10px] text-slate-400 sm:text-[11px] ${i % every === 0 ? '' : 'invisible'}`}>{d.label}</span>
                </div>
              )
            })}
          </div>
          {empty && (
            <div className="absolute inset-x-0 bottom-6 top-0 grid place-items-center">
              <p className="rounded-full bg-white/90 px-4 py-2 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-200">{emptyText}</p>
            </div>
          )}
        </div>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>{data.map((d) => <tr key={d.key}><td>{d.tip || d.label}</td><td>{fmtValue(d.value, format)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/** Lista com barras horizontais (ranking). */
export function BarList({ rows, format = 'int', color = 'indigo', emptyText }: {
  rows: { key: string; label: React.ReactNode; value: number; extra?: React.ReactNode }[]
  format?: Fmt
  color?: 'indigo' | 'emerald' | 'fuchsia' | 'amber' | 'sky' | 'violet' | 'slate' | 'rose'
  emptyText: string
}) {
  const max = Math.max(0, ...rows.map((r) => r.value))
  if (!rows.length || max === 0) return <p className="px-5 py-10 text-center text-sm text-slate-500">{emptyText}</p>
  const bg = { indigo: 'bg-indigo-100', emerald: 'bg-emerald-100', fuchsia: 'bg-fuchsia-100', amber: 'bg-amber-100', sky: 'bg-sky-100', violet: 'bg-violet-100', slate: 'bg-slate-100', rose: 'bg-rose-100' }[color]
  return (
    <ul className="space-y-1.5 px-5 py-4">
      {rows.map((r) => (
        <li key={r.key} className="relative overflow-hidden rounded-lg">
          <div className={`absolute inset-y-0 left-0 rounded-lg ${bg}`} style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} aria-hidden />
          <div className="relative flex items-center gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{r.label}</span>
            {r.extra && <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{r.extra}</span>}
            <span className="shrink-0 font-semibold tabular-nums text-slate-900">{fmtValue(r.value, format)}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}
