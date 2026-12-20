'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { IconImage, IconPlay } from '@/components/icons'

export type GalleryItem = { id: string; kind: 'IMAGE' | 'VIDEO' | 'EMBED'; url: string; posterUrl: string | null; alt: string | null; color?: string | null }

/** Evento que o seletor de cor (ProductBuy) dispara: a galeria pula para a foto da cor escolhida. */
export const COLOR_EVENT = 'loja:cor'

/** Só players do YouTube/Vimeo entram como iframe. */
export function safeEmbed(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return null
    if (/^(www\.)?youtube(-nocookie)?\.com$/.test(u.hostname) && u.pathname.startsWith('/embed/')) return u.toString()
    if (u.hostname === 'player.vimeo.com' && u.pathname.startsWith('/video/')) return u.toString()
  } catch {
    // inválido
  }
  return null
}

/** Foto com zoom ao passar o mouse (computador); no celular, toque abre a foto inteira. */
function ZoomImage({ src, alt, priority }: { src: string; alt: string; priority: boolean }) {
  const [z, setZ] = useState<{ x: number; y: number } | null>(null)
  return (
    <div className="relative size-full cursor-zoom-in overflow-hidden"
      onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZ({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }) }}
      onMouseLeave={() => setZ(null)}
      onClick={() => window.open(src, '_blank', 'noopener')}>
      <Image src={src} alt={alt} fill sizes="(min-width: 1024px) 620px, 100vw" priority={priority} loading={priority ? undefined : 'lazy'}
        className="object-contain transition-transform duration-150" style={z ? { transform: 'scale(2.2)', transformOrigin: `${z.x}% ${z.y}%` } : undefined} />
    </div>
  )
}

export default function Gallery({ items, title }: { items: GalleryItem[]; title: string }) {
  const [i, setI] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onColor = (e: Event) => {
      const n = items.findIndex((m) => m.color && m.color === (e as CustomEvent<string>).detail)
      if (n < 0) return
      setI(n)
      const el = track.current
      if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
    }
    window.addEventListener(COLOR_EVENT, onColor)
    return () => window.removeEventListener(COLOR_EVENT, onColor)
  }, [items])
  if (!items.length) {
    return <div className="grid aspect-square place-items-center rounded-[var(--raio)] bg-gray-50 text-gray-300"><IconImage className="size-14" /></div>
  }
  const go = (n: number) => {
    setI(n)
    const el = track.current
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
  }
  return (
    <div className="lg:flex lg:flex-row-reverse lg:gap-4">
      <div className="relative min-w-0 flex-1" data-galeria>
        <div ref={track} onScroll={(e) => { const el = e.currentTarget; const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); if (n !== i) setI(n) }}
          className="flex snap-x snap-mandatory overflow-x-auto rounded-[var(--raio)] bg-white [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((m, n) => (
            <div key={m.id} className="relative aspect-square w-full shrink-0 snap-center">
              {m.kind === 'IMAGE' ? (
                <ZoomImage src={m.url} alt={m.alt || title} priority={n === 0} />
              ) : m.kind === 'VIDEO' ? (
                <video src={m.url} poster={m.posterUrl || undefined} controls playsInline preload="none" className="size-full bg-black object-contain" />
              ) : safeEmbed(m.url) ? (
                <iframe src={safeEmbed(m.url)!} title={`Vídeo de ${title}`} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" className="size-full bg-black" />
              ) : null}
            </div>
          ))}
        </div>
        {items.length > 1 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center gap-1.5 lg:hidden">
            {items.map((m, n) => <span key={m.id} className={`h-1.5 rounded-full transition-all ${n === i ? 'w-5 bg-gray-900' : 'w-1.5 bg-gray-900/30'}`} />)}
          </div>
        )}
      </div>
      {items.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto lg:mt-0 lg:w-20 lg:flex-col lg:overflow-visible">
          {items.map((m, n) => (
            <button key={m.id} type="button" onClick={() => go(n)} aria-label={`Mostrar mídia ${n + 1}`} aria-current={n === i}
              className={`relative aspect-square w-16 shrink-0 overflow-hidden rounded-[var(--raio-sm)] bg-white ring-2 transition lg:w-20 ${n === i ? 'ring-[var(--loja)]' : 'ring-transparent hover:ring-gray-300'}`}>
              {m.kind === 'IMAGE' ? (
                <Image src={m.url} alt="" fill sizes="80px" loading="lazy" className="object-contain" />
              ) : (
                <>
                  {m.posterUrl && <Image src={m.posterUrl} alt="" fill sizes="80px" loading="lazy" className="object-cover" unoptimized={!m.posterUrl.startsWith('/')} />}
                  <span className="absolute inset-0 grid place-items-center bg-black/30 text-white"><IconPlay className="size-6" /></span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
