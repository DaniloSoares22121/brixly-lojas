'use client'

import { useEffect, useRef, useState } from 'react'
import { IconChevronRight, IconImage } from '@/components/icons'

export type GalleryItem = { id: string; url: string; kind: 'IMAGE' | 'VIDEO' | 'EMBED'; posterUrl?: string | null; alt?: string | null; source?: string }

const Play = () => (
  <span className="absolute inset-0 grid place-items-center" aria-hidden>
    <span className="grid size-8 place-items-center rounded-full bg-gray-900/70 text-white"><svg viewBox="0 0 24 24" className="ml-0.5 size-4" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
  </span>
)

/** Galeria de fotos e vídeos: setas, deslizar no celular, teclado (← →) e miniaturas. */
export default function MediaGallery({ items, title }: { items: GalleryItem[]; title: string }) {
  const [i, setI] = useState(0)
  const touch = useRef<number | null>(null)
  const thumbs = useRef<HTMLDivElement>(null)
  const n = items.length
  const go = (k: number) => setI((cur) => (n ? (cur + k + n) % n : 0))
  useEffect(() => { if (i >= n) setI(0) }, [n, i])
  useEffect(() => {
    thumbs.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [i])

  if (!n) {
    return (
      <div className="grid aspect-square w-full place-items-center rounded-2xl bg-slate-100 text-slate-400 ring-1 ring-slate-200">
        <span className="flex flex-col items-center gap-2 text-sm"><IconImage className="size-10" /> Sem fotos ainda</span>
      </div>
    )
  }
  const cur = items[Math.min(i, n - 1)]
  return (
    <div className="space-y-3" role="region" aria-roledescription="galeria" aria-label={`Fotos e vídeos de ${title}`}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(1) } if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1) } }}>
      <div className="group relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200" tabIndex={0}
        onTouchStart={(e) => { touch.current = e.touches[0].clientX }}
        onTouchEnd={(e) => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); touch.current = null }}>
        {cur.kind === 'IMAGE' && (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={cur.id} src={cur.url} alt={cur.alt || `${title} — foto ${i + 1}`} className="fade-in size-full object-contain" />
        )}
        {cur.kind === 'VIDEO' && <video key={cur.id} src={cur.url} poster={cur.posterUrl || undefined} controls playsInline preload="metadata" className="size-full bg-black object-contain" aria-label={cur.alt || `Vídeo de ${title}`} />}
        {cur.kind === 'EMBED' && <iframe key={cur.id} src={cur.url} title={cur.alt || `Vídeo de ${title}`} className="size-full" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />}
        {cur.source === 'SUPPLIER' && <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200">do fornecedor</span>}
        {n > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className="absolute left-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-700 shadow-md ring-1 ring-slate-200 transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
              <IconChevronRight className="size-5 rotate-180" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Próxima foto" className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-700 shadow-md ring-1 ring-slate-200 transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
              <IconChevronRight className="size-5" />
            </button>
            <span className="absolute bottom-3 right-3 rounded-full bg-gray-900/75 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-white" aria-live="polite">{i + 1} / {n}</span>
          </>
        )}
      </div>
      {n > 1 && (
        <div ref={thumbs} className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Miniaturas">
          {items.map((m, k) => (
            <button key={m.id} data-i={k} type="button" role="tab" aria-selected={k === i} aria-label={`Ver ${m.kind === 'IMAGE' ? 'foto' : 'vídeo'} ${k + 1}`} onClick={() => setI(k)}
              className={`relative size-16 shrink-0 overflow-hidden rounded-xl bg-slate-100 ring-2 transition ${k === i ? 'ring-indigo-500' : 'ring-transparent opacity-70 hover:opacity-100'}`}>
              {m.kind === 'IMAGE' || m.posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.kind === 'IMAGE' ? m.url : m.posterUrl!} alt="" className="size-full object-cover" loading="lazy" />
              ) : <span className="grid size-full place-items-center bg-gray-800 text-white" />}
              {m.kind !== 'IMAGE' && <Play />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
