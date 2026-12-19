'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { IconChevronRight } from '@/components/icons'

export type Slide = {
  id: string
  alt: string
  href: string | null
  /** link de fora da loja: abre em nova aba */
  external: boolean
  /** imagens já com srcset (getImageProps no servidor) */
  desktop: { src: string; srcSet?: string; width?: number; height?: number }
  mobile: { src: string; srcSet?: string } | null
}

/**
 * Slide de banners sem limite: troca a cada 5 s em loop (pausa com o mouse, o toque, o foco ou "reduzir movimento"),
 * setas, bolinhas e arrastar no celular. Só a 1ª imagem carrega de cara; as outras quando estão para aparecer.
 */
export default function BannerCarousel({ slides, label }: { slides: Slide[]; label: string }) {
  const n = slides.length
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [seen, setSeen] = useState<Set<number>>(() => new Set(n > 1 ? [0, 1] : [0]))
  const reduce = useRef(false)
  const touch = useRef<{ x: number; t: ReturnType<typeof setTimeout> | null }>({ x: 0, t: null })

  const go = useCallback((k: number) => setI(((k % n) + n) % n), [n])
  useEffect(() => {
    reduce.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }, [])
  // carrega a atual e a próxima (a próxima já fica pronta para entrar)
  useEffect(() => {
    setSeen((s) => (s.has(i) && s.has((i + 1) % n) ? s : new Set([...s, i, (i + 1) % n])))
  }, [i, n])
  useEffect(() => {
    if (n < 2 || paused || reduce.current) return
    const t = setInterval(() => setI((x) => (x + 1) % n), 5000)
    return () => clearInterval(t)
  }, [n, paused])

  return (
    <section aria-roledescription="carrossel" aria-label={label} className="relative overflow-hidden rounded-[var(--raio)] bg-gray-100"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      onTouchStart={(e) => { setPaused(true); if (touch.current.t) clearTimeout(touch.current.t); touch.current.x = e.touches[0].clientX }}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - touch.current.x
        if (n > 1 && Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1))
        touch.current.t = setTimeout(() => setPaused(false), 6000)
      }}>
      <div className="flex transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `translateX(-${i * 100}%)` }}>
        {slides.map((s, k) => {
          const ratio = s.mobile ? 'aspect-square md:aspect-[16/5]' : 'aspect-[16/5]'
          const img = seen.has(k) ? (
            <picture>
              {s.mobile && <source media="(max-width: 767px)" srcSet={s.mobile.srcSet || s.mobile.src} />}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.desktop.src} srcSet={s.desktop.srcSet} sizes="(min-width: 1280px) 1248px, 100vw" alt={s.alt} width={s.desktop.width} height={s.desktop.height}
                loading={k === 0 ? 'eager' : 'lazy'} fetchPriority={k === 0 ? 'high' : 'low'} decoding="async" className={`block w-full object-cover ${ratio}`} />
            </picture>
          ) : <div className={`w-full ${ratio}`} aria-hidden />
          const focusable = k === i ? 0 : -1
          return (
            <div key={s.id} role="group" aria-roledescription="slide" aria-label={`${k + 1} de ${n}`} aria-hidden={k !== i} className="w-full shrink-0">
              {s.href ? (
                s.external
                  ? <a href={s.href} target="_blank" rel="noopener noreferrer" tabIndex={focusable} className="block">{img}</a>
                  : <Link href={s.href} tabIndex={focusable} className="block">{img}</Link>
              ) : img}
            </div>
          )
        })}
      </div>
      {n > 1 && (
        <>
          <button type="button" onClick={() => go(i - 1)} aria-label="Banner anterior" className="absolute left-3 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-gray-900 shadow-md hover:bg-white sm:size-11"><IconChevronRight className="size-5 rotate-180" /></button>
          <button type="button" onClick={() => go(i + 1)} aria-label="Próximo banner" className="absolute right-3 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-gray-900 shadow-md hover:bg-white sm:size-11"><IconChevronRight className="size-5" /></button>
          <div className="absolute inset-x-0 bottom-2.5 flex flex-wrap justify-center gap-1.5 px-12">
            {slides.map((s, k) => (
              <button key={s.id} type="button" onClick={() => go(k)} aria-label={`Ir para o banner ${k + 1}`} aria-current={k === i}
                className={`h-2 rounded-full shadow ring-1 ring-black/10 transition-all ${k === i ? 'w-6 bg-white' : 'w-2 bg-white/60 hover:bg-white/90'}`} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
