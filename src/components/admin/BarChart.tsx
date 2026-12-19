// Gráfico de barras de uma série (server component, sem JS). Tooltip no hover/foco; tabela para leitores de tela.
import { formatCents, shortMonth } from '@/lib/format'

function niceMax(v: number) {
  if (v <= 0) return 0
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

export default function BarChart({ data, label, emptyText, color = 'indigo' }: {
  data: { month: string; cents: number }[]
  label: string
  emptyText: string
  color?: 'indigo' | 'emerald'
}) {
  const max = niceMax(Math.max(...data.map((d) => d.cents)))
  const empty = max === 0
  const ticks = empty ? [] : [1, 0.5, 0].map((f) => max * f)
  const bar = color === 'emerald' ? 'bg-emerald-500 group-hover:bg-emerald-600' : 'bg-indigo-500 group-hover:bg-indigo-600'
  const last = data.length - 1

  return (
    <figure className="relative">
      <div className="flex h-56 gap-3">
        {/* eixo Y */}
        <div className="flex w-12 shrink-0 flex-col justify-between pb-6 text-right text-[11px] tabular-nums text-slate-400" aria-hidden>
          {empty ? <><span>R$ 0</span></> : ticks.map((t) => <span key={t}>R$ {compact.format(t / 100)}</span>)}
        </div>
        <div className="relative flex-1">
          {/* grade */}
          <div className="absolute inset-x-0 bottom-6 top-0 flex flex-col justify-between" aria-hidden>
            {[0, 1, 2].map((i) => <div key={i} className={`border-t ${i === 2 ? 'border-slate-200' : 'border-dashed border-slate-100'}`} />)}
          </div>
          <div className="absolute inset-x-0 bottom-0 top-0 flex items-end gap-[2px] sm:gap-1.5">
            {data.map((d, i) => {
              const h = empty ? 0 : (d.cents / max) * 100
              return (
                <div key={d.month} className="group relative flex h-full flex-1 flex-col items-center justify-end" tabIndex={0} aria-label={`${shortMonth(d.month)}: ${formatCents(d.cents)}`}>
                  <div className="relative flex w-full flex-1 items-end justify-center pb-0">
                    <div className={`w-full max-w-7 rounded-t-[4px] transition-colors ${d.cents > 0 ? bar : 'bg-transparent'}`} style={{ height: d.cents > 0 ? `max(${h}%, 3px)` : 0 }} />
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-gray-900 px-2.5 ring-1 ring-white/10 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus:block"
                      style={{ bottom: `calc(${h}% + 4px)`, top: 'auto' }}>
                      <span className="block text-[10px] uppercase tracking-wide text-gray-400">{shortMonth(d.month)}</span>
                      <span className="font-semibold tabular-nums">{formatCents(d.cents)}</span>
                    </div>
                  </div>
                  <span className={`mt-1.5 h-4.5 text-[10px] sm:text-[11px] ${i === last ? 'font-semibold text-slate-700' : 'text-slate-400'} ${i % 2 === 1 && i !== last ? 'max-sm:invisible' : ''}`}>{shortMonth(d.month).split('/')[0]}</span>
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
        <thead><tr><th>Mês</th><th>Valor</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{shortMonth(d.month)}</td><td>{formatCents(d.cents)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}
