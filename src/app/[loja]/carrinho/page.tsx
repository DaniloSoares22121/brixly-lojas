import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import CartView from '@/components/loja/CartView'
import { getStore, storeRef } from '@/lib/storefront/data'
import { storeHref } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Carrinho', robots: { index: false, follow: false } }

export default async function CarrinhoPage({ params }: { params: Promise<{ loja: string }> }) {
  const store = await getStore((await params).loja)
  if (!store || store.status !== 'ACTIVE') notFound()
  const ref = await storeRef(store.slug)
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight">Carrinho</h1>
      <CartView slug={store.slug} homeHref={storeHref(ref)} checkoutHref={storeHref(ref, '/checkout')} />
    </div>
  )
}
