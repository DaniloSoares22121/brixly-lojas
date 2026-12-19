import ThemeToggle from './ThemeToggle'

// Moldura das telas de entrada: lado da marca (degradê animado) + cartão do formulário.
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-fuchsia-500/30">
        <svg viewBox="0 0 24 24" className="size-6 text-white" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 9l1.5-5h15L21 9" />
          <path d="M4 9v11h16V9" />
          <path d="M3 9a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0" />
          <path d="M10 20v-5h4v5" />
        </svg>
      </div>
      <span className={`text-xl font-bold tracking-tight ${light ? 'text-white' : 'text-slate-900'}`}>
        Brixly <span className={light ? 'text-fuchsia-200' : 'text-indigo-600'}>Lojas</span>
      </span>
    </div>
  )
}

const COPY = {
  admin: {
    pill: 'Painel do superadmin',
    title: <>Todas as suas lojas,<br />num lugar só.</>,
    text: 'Crie lojas, acompanhe vendas e cuide de cada lojista com segurança.',
    items: ['Lojas isoladas por cliente', 'Acesso protegido e registrado', 'Integração com fornecedores e pagamentos'],
  },
  client: {
    pill: 'Área do lojista',
    title: <>Sua loja online,<br />do seu jeito.</>,
    text: 'Acompanhe pedidos, produtos e vendas da sua loja num painel simples.',
    items: ['Pedidos e vendas em tempo real', 'Pagamentos via Pix', 'Suporte da Brixly sempre por perto'],
  },
}

export default function AuthShell({ title, subtitle, badge, children, variant = 'admin' }: { title: string; subtitle: string; badge?: string; children: React.ReactNode; variant?: 'admin' | 'client' }) {
  const copy = COPY[variant]
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Marca */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="blob absolute -left-24 -top-24 size-96 rounded-full bg-fuchsia-500/40 blur-3xl" />
          <div className="blob blob-2 absolute -bottom-32 right-0 size-[28rem] rounded-full bg-indigo-400/40 blur-3xl" />
          <div className="blob blob-3 absolute left-1/3 top-1/2 size-72 rounded-full bg-amber-300/25 blur-3xl" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,.12)_1px,transparent_0)] [background-size:24px_24px]" />
        </div>
        <div className="relative"><Logo light /></div>
        <div className="relative max-w-md">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider ring-1 ring-white/25 backdrop-blur">
            <span className="size-1.5 rounded-full bg-emerald-300" /> {copy.pill}
          </p>
          <h2 className="text-4xl font-bold leading-tight tracking-tight">{copy.title}</h2>
          <p className="mt-4 text-lg text-indigo-100/90">{copy.text}</p>
          <ul className="mt-8 space-y-3 text-sm text-indigo-50/90">
            {copy.items.map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-6 place-items-center rounded-full bg-white/15 ring-1 ring-white/25">
                  <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor" aria-hidden><path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 111.4-1.4l3.8 3.8 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" /></svg>
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-200/80">© {new Date().getFullYear()} Brixly</p>
      </section>

      {/* Formulário */}
      <section className="relative flex items-center justify-center bg-gradient-to-b from-white to-slate-50 px-5 py-12 sm:px-10">
        <div className="absolute right-4 top-4 sm:right-6 sm:top-6"><ThemeToggle compact /></div>
        <div className="w-full max-w-md subir">
          <div className="mb-10 lg:hidden"><Logo /></div>
          {badge && <p className="mb-3 inline-flex rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-100">{badge}</p>}
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-2 text-slate-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </main>
  )
}
