// Peças visuais compartilhadas (sem estado: funcionam em server e client components).

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:shadow-xl hover:shadow-fuchsia-600/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'
export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-200 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60'
export const btnDanger =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:opacity-60'
export const inputBase =
  'block w-full rounded-xl border-0 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 transition outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-500'

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 ${className}`}>{children}</div>
}

export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
} as const
const DOTS = { green: 'bg-emerald-500', red: 'bg-rose-500', amber: 'bg-amber-500', slate: 'bg-slate-400', indigo: 'bg-indigo-500', violet: 'bg-violet-500' } as const
export type Tone = keyof typeof TONES

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONES[tone]}`}>
      <span className={`size-1.5 rounded-full ${DOTS[tone]}`} aria-hidden />
      {children}
    </span>
  )
}

export function EmptyState({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative">
        <div className="absolute inset-0 -z-10 scale-150 rounded-full bg-gradient-to-br from-indigo-200/50 to-fuchsia-200/50 blur-2xl" aria-hidden />
        <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-50 to-fuchsia-50 text-indigo-600 ring-1 ring-indigo-100">{icon}</div>
      </div>
      <h3 className="mt-5 text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-slate-500">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

const STAT_TONES = {
  indigo: 'from-indigo-500 to-indigo-600 shadow-indigo-500/30',
  fuchsia: 'from-fuchsia-500 to-pink-600 shadow-fuchsia-500/30',
  emerald: 'from-emerald-500 to-teal-600 shadow-emerald-500/30',
  amber: 'from-amber-400 to-orange-500 shadow-amber-500/30',
  rose: 'from-rose-500 to-red-600 shadow-rose-500/30',
  sky: 'from-sky-500 to-blue-600 shadow-sky-500/30',
  slate: 'from-slate-500 to-slate-700 shadow-slate-500/30',
  violet: 'from-violet-500 to-purple-600 shadow-violet-500/30',
} as const

export function StatCard({ label, value, hint, icon, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon: React.ReactNode; tone: keyof typeof STAT_TONES }) {
  return (
    <Card className="relative overflow-hidden p-5">
      {/* Ícone na linha do título e o valor na largura toda do card: "R$ 22.345,90" não corta mais em card estreito. */}
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-1 text-sm font-medium text-slate-500">{label}</p>
        <div className={`grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-lg ${STAT_TONES[tone]}`}>{icon}</div>
      </div>
      <p className="mt-2 text-xl font-bold tracking-tight whitespace-nowrap text-slate-900 tabular-nums 2xl:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  )
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')
  const palette = ['from-indigo-500 to-violet-500', 'from-fuchsia-500 to-pink-500', 'from-sky-500 to-indigo-500', 'from-emerald-500 to-teal-500', 'from-amber-400 to-orange-500', 'from-violet-500 to-fuchsia-500']
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-bold text-white ${palette[h % palette.length]} ${size === 'sm' ? 'size-8 text-[11px]' : 'size-10 text-xs'}`} aria-hidden>
      {ini}
    </span>
  )
}
