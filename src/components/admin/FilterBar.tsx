'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { IconSearch, IconX } from '@/components/icons'
import { inputBase } from '@/components/ui'

type Option = { value: string; label: string; count?: number }

/** Busca (com atraso) + filtros que vivem na URL (dá para recarregar/compartilhar). */
export default function FilterBar({ placeholder, q, tabs, selects, right }: {
  placeholder: string
  q: string
  tabs?: { name: string; value: string; options: Option[] }
  selects?: { name: string; label: string; value: string; options: Option[] }[]
  right?: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [text, setText] = useState(q)
  const [pending, start] = useTransition()
  const first = useRef(true)

  function push(changes: Record<string, string>) {
    const p = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    start(() => router.replace(`${pathname}${p.size ? `?${p}` : ''}`, { scroll: false }))
  }

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const t = setTimeout(() => push({ q: text.trim() }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
      <div className="relative flex-1 lg:min-w-64 lg:max-w-sm">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder}
          className={`${inputBase} pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden`} />
        {pending ? (
          <span className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" aria-label="Carregando" />
        ) : text ? (
          <button type="button" onClick={() => setText('')} className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:text-slate-700" aria-label="Limpar busca">
            <IconX className="size-4" />
          </button>
        ) : null}
      </div>

      {tabs && (
        <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Filtrar por status">
          {tabs.options.map((o) => {
            const active = tabs.value === o.value
            return (
              <button key={o.value || 'all'} role="tab" aria-selected={active} type="button" onClick={() => push({ [tabs.name]: o.value })}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                {o.label}
                {o.count !== undefined && <span className={`rounded-md px-1.5 text-xs tabular-nums ${active ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/70 text-slate-500'}`}>{o.count}</span>}
              </button>
            )
          })}
        </div>
      )}

      {selects?.map((s) => (
        <label key={s.name} className="flex items-center gap-2">
          <span className="sr-only">{s.label}</span>
          <select value={s.value} onChange={(e) => push({ [s.name]: e.target.value })} className={`${inputBase} w-full pr-9 lg:w-auto lg:min-w-48`}>
            {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      ))}

      {right && <div className="lg:ml-auto">{right}</div>}
    </div>
  )
}
