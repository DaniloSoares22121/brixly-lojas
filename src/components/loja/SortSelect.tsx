'use client'

import { useRouter } from 'next/navigation'

export default function SortSelect({ value, options }: { value: string; options: { value: string; label: string; href: string }[] }) {
  const router = useRouter()
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="hidden text-gray-600 sm:inline">Ordenar por</span>
      <select value={value} onChange={(e) => { const o = options.find((x) => x.value === e.target.value); if (o) router.push(o.href) }} aria-label="Ordenar por"
        className="rounded-lg border-0 bg-white py-2.5 pl-3 pr-8 text-sm font-semibold text-gray-900 ring-1 ring-gray-300 outline-none focus:ring-2 focus:ring-[var(--loja)]">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
