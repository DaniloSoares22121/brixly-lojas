import Image from 'next/image'
import Link from 'next/link'
import { IconImage } from '@/components/icons'
import { formatCents } from '@/lib/format'
import type { ProductCard as Card } from '@/lib/storefront/data'
import QuickAdd from './QuickAdd'

export function discountOf(cents: number, compareAt: number | null | undefined) {
  return compareAt && compareAt > cents ? Math.round((1 - cents / compareAt) * 100) : 0
}

export function Price({ cents, compareAt, from, size = 'md' }: { cents: number; compareAt?: number | null; from?: boolean; size?: 'md' | 'lg' }) {
  const off = discountOf(cents, compareAt)
  return (
    <span className="block">
      {off > 0 && <s className={`block tabular-nums text-gray-500 ${size === 'lg' ? 'text-sm' : 'text-xs'}`}>{formatCents(compareAt!)}</s>}
      <span className={`flex flex-wrap items-baseline gap-x-2 font-extrabold tabular-nums tracking-tight ${off > 0 ? 'text-[var(--destaque-ink)]' : 'text-gray-900'} ${size === 'lg' ? 'text-3xl' : 'text-lg'}`}>
        {from && <span className="text-xs font-medium text-gray-500">a partir de</span>}
        {formatCents(cents)}
        {off > 0 && size === 'lg' && <span className="rounded bg-[var(--destaque)] px-1.5 py-0.5 text-xs font-bold text-[var(--destaque-fg)]">{off}% OFF</span>}
      </span>
    </span>
  )
}

/** Card quadrado tipo catálogo: foto 1:1 sem cortar, selo de desconto, título em 2 linhas, preço grande. */
export default function ProductCard({ p, href, slug, pix, priority, sizes = '(min-width: 1280px) 240px, (min-width: 1024px) 20vw, (min-width: 640px) 33vw, 50vw' }: {
  p: Card; href: string; slug: string; pix: boolean; priority?: boolean; sizes?: string
}) {
  const off = discountOf(p.priceCents, p.compareAtCents)
  return (
    <article className="group relative flex h-full flex-col rounded-[var(--raio)] bg-white p-2.5 ring-1 ring-gray-200 transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_40px_-18px_rgba(0,0,0,.35)] hover:ring-gray-300 motion-reduce:hover:translate-y-0 sm:p-3">
      <Link href={href} className="estudio brilho relative block aspect-[var(--card-ratio)] overflow-hidden rounded-[var(--raio-sm)]" aria-label={p.title}>
        {p.image ? (
          <>
            <Image src={p.image.url} alt={p.image.alt || p.title} fill sizes={sizes} priority={priority} className={`object-contain transition duration-500 ${p.image2 ? 'lg:group-hover:opacity-0' : 'group-hover:scale-[1.06]'}`} />
            {p.image2 && <Image src={p.image2.url} alt="" fill sizes={sizes} className="hidden object-contain opacity-0 transition duration-300 lg:block lg:group-hover:opacity-100" />}
          </>
        ) : (
          <span className="grid h-full place-items-center bg-gray-50 text-gray-300"><IconImage className="size-10" /></span>
        )}
        {p.soldOut ? (
          <span className="absolute left-0 top-0 rounded-br-[var(--raio-sm)] bg-gray-800 px-2 py-1 text-[11px] font-bold text-white">Esgotado</span>
        ) : off > 0 ? (
          <span className="selo-pulsa absolute left-0 top-0 rounded-br-[var(--raio-sm)] bg-[var(--destaque)] px-2 py-1 text-[11px] font-bold text-[var(--destaque-fg)] shadow-sm">-{off}%</span>
        ) : null}
      </Link>
      <div className="mt-2.5 flex flex-1 flex-col">
        <h3 className="line-clamp-2 min-h-[2.5rem] text-[13px] leading-5 text-gray-700 sm:text-sm"><Link href={href} className="hover:text-gray-900 hover:underline">{p.title}</Link></h3>
        <div className="mt-2">
          <Price cents={p.priceCents} compareAt={p.compareAtCents} from={p.fromPrice} />
          {pix && !p.soldOut && <p className="text-xs text-gray-500">à vista no Pix</p>}
        </div>
        <div className="mt-auto pt-3">
          {p.soldOut ? (
            <span className="block rounded-[var(--raio-sm)] bg-gray-100 py-2 text-center text-xs font-semibold text-gray-500">Indisponível</span>
          ) : p.hasVariants ? (
            <Link href={href} className="block rounded-[var(--raio-sm)] border border-[var(--loja)] py-2 text-center text-xs font-bold text-[var(--loja-ink)] transition hover:bg-[var(--loja)] hover:text-[var(--loja-fg)] sm:text-sm">Ver opções</Link>
          ) : (
            <QuickAdd slug={slug} productId={p.id} />
          )}
        </div>
      </div>
    </article>
  )
}
