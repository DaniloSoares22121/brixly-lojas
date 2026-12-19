'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Drawer, useToast } from '@/components/ui/client'
import { Badge, btnPrimary, btnSecondary } from '@/components/ui'
import { IconCopy, IconEdit } from '@/components/icons'
import MediaGallery from '@/components/painel/MediaGallery'
import { formatCents, timeAgo } from '@/lib/format'
import { profitOf } from '@/lib/pricing'
import { toDisplayHtml } from '@/lib/richtext'
import { duplicateProductAction, productDetailsAction } from './actions'

type Details = NonNullable<Awaited<ReturnType<typeof productDetailsAction>>>

export default function ProductViewDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [p, setP] = useState<Details | null | undefined>(undefined)
  useEffect(() => { setP(undefined); productDetailsAction(id).then(setP) }, [id])
  const pr = p ? profitOf(p.priceCents, p.costCents) : null
  const router = useRouter()
  const toast = useToast()
  const [cloning, start] = useTransition()
  const clone = () => p && start(async () => { const r = await duplicateProductAction(p.id); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok && r.id) router.push(`/painel/produtos/${r.id}`) })
  return (
    <Drawer open onClose={onClose} title={p?.title || 'Produto'} subtitle={p ? `${p.sku || 'sem SKU'} · ${p.source === 'SUPPLIER' ? 'Drop System' : 'criado por você'}` : undefined}
      footer={p ? (
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={cloning} onClick={clone} className={btnSecondary}><IconCopy className="size-4" /> {cloning ? 'Clonando…' : 'Clonar'}</button>
          <Link href={`/painel/produtos/${p.id}`} className={btnPrimary}><IconEdit className="size-4" /> Editar produto</Link>
        </div>
      ) : undefined}>
      {p === undefined ? (
        <div className="space-y-4" aria-busy="true"><div className="aspect-square animate-pulse rounded-2xl bg-slate-100" /><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-24 animate-pulse rounded-xl bg-slate-100" /></div>
      ) : p === null ? (
        <p className="py-10 text-center text-sm text-slate-500">Produto não encontrado.</p>
      ) : (
        <div className="space-y-6">
          <MediaGallery items={p.media} title={p.title} />
          <div className="flex flex-wrap items-center gap-2">
            {p.active ? <Badge tone="green">Ativo na loja</Badge> : <Badge tone="slate">Rascunho / desativado</Badge>}
            {p.removed && <Badge tone="red">Indisponível no fornecedor</Badge>}
            {p.category && <Badge tone="indigo">{p.category}</Badge>}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[['Custo', p.costCents != null ? formatCents(p.costCents) : '—'], ['Preço', formatCents(p.priceCents)], ['Lucro', pr?.profitCents != null ? `${formatCents(pr.profitCents)} · ${pr.marginPercent?.toLocaleString('pt-BR')}%` : '—']].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</p>
                <p className={`mt-1 text-sm font-bold tabular-nums ${k === 'Lucro' ? 'text-emerald-600' : 'text-slate-900'}`}>{v}</p>
              </div>
            ))}
          </div>
          {p.compareAtCents && <p className="text-sm text-slate-600">Preço “de”: <span className="line-through">{formatCents(p.compareAtCents)}</span></p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div><dt className="text-xs font-medium text-slate-500">Estoque</dt><dd className="mt-0.5 text-slate-900">{p.stock == null ? 'Sob encomenda (fornecedor)' : `${p.stock} un.`}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">Vendidos / visitas</dt><dd className="mt-0.5 text-slate-900">{p.sold} vendidos · {p.views} visitas</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">Preço</dt><dd className="mt-0.5 text-slate-900">{p.manual ? 'Definido à mão' : 'Pela regra da loja'}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">Atualizado</dt><dd className="mt-0.5 text-slate-900">{timeAgo(new Date(p.updatedAt))}</dd></div>
          </dl>
          {p.description && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Descrição</h3>
              <div className="rich max-h-80 overflow-y-auto rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200/70" dangerouslySetInnerHTML={{ __html: toDisplayHtml(p.description) }} />
            </div>
          )}
          {p.variants.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Variações ({p.variants.length})</h3>
              <div className="flex flex-wrap gap-1.5">
                {p.variants.map((v) => (
                  <span key={v.id} title={v.sku || undefined} className={`rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ${v.active ? 'bg-white text-slate-700 ring-slate-200' : 'bg-slate-100 text-slate-400 line-through ring-slate-200'}`}>
                    {v.name}{v.priceCents ? ` · ${formatCents(v.priceCents)}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
