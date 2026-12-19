'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { IconChevronRight } from '@/components/icons'
import Reveal from './Reveal'

/** Faixa horizontal de cards (rolagem com o dedo; setas no computador). Sem biblioteca. */
export default function Shelf({ title, href, children, id }: { title: string; href?: string; children: React.ReactNode; id: string }) {
  const track = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })
  const update = () => {
    const el = track.current
    if (el) setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 })
  }
  useEffect(update, [])
  const go = (dir: 1 | -1) => {
    const el = track.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' })
  }
  const arrow = 'absolute top-1/2 z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white text-gray-800 shadow-lg ring-1 ring-gray-200 transition hover:bg-gray-50 disabled:opacity-0 md:grid'
  return (
    <Reveal>
    <section aria-labelledby={id} className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id={id} className="text-xl font-extrabold tracking-tight text-gray-900 sm:text-2xl">{title}</h2>
        {href && <Link href={href} className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-[var(--loja-ink)] hover:underline">Ver tudo <IconChevronRight className="size-4" /></Link>}
      </div>
      <div className="relative">
        <button type="button" onClick={() => go(-1)} disabled={edge.start} className={`${arrow} -left-4`} aria-label={`Voltar ${title}`}><IconChevronRight className="size-5 rotate-180" /></button>
        <div ref={track} onScroll={update} className="reveal-stagger -mx-4 flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:scroll-px-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {children}
        </div>
        <button type="button" onClick={() => go(1)} disabled={edge.end} className={`${arrow} -right-4`} aria-label={`Avançar ${title}`}><IconChevronRight className="size-5" /></button>
      </div>
    </section>
    </Reveal>
  )
}

export function ShelfItem({ children }: { children: React.ReactNode }) {
  return <div className="w-[46%] shrink-0 snap-start sm:w-[31%] md:w-[23.5%] lg:w-[18.8%]">{children}</div>
}
