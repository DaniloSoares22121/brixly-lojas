'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

export default function Pagination({ page, total, perPage }: { page: number; total: number; perPage: number }) {
  const pathname = usePathname()
  const params = useSearchParams()
  const pages = Math.max(1, Math.ceil(total / perPage))
  if (pages <= 1) return null
  const href = (p: number) => {
    const sp = new URLSearchParams(params.toString())
    if (p > 1) sp.set('pagina', String(p))
    else sp.delete('pagina')
    return `${pathname}${sp.size ? `?${sp}` : ''}`
  }
  const cls = 'inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium ring-1 ring-inset ring-slate-200 transition'
  return (
    <nav className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3" aria-label="Paginação">
      <p className="text-xs text-slate-500">
        {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} de {total}
      </p>
      <div className="flex gap-2">
        {page > 1 ? <Link href={href(page - 1)} className={`${cls} bg-white text-slate-700 hover:bg-slate-50`}>Anterior</Link> : <span className={`${cls} text-slate-300`} aria-disabled>Anterior</span>}
        {page < pages ? <Link href={href(page + 1)} className={`${cls} bg-white text-slate-700 hover:bg-slate-50`}>Próxima</Link> : <span className={`${cls} text-slate-300`} aria-disabled>Próxima</span>}
      </div>
    </nav>
  )
}
