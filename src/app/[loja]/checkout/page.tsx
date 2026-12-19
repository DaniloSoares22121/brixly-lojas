import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import CheckoutForm from '@/components/loja/CheckoutForm'
import { IconWallet } from '@/components/icons'
import { getPayMethods, getStore, storeRef } from '@/lib/storefront/data'
import { storeHref } from '@/lib/storefront/links'
import { waLink } from '@/lib/format'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Finalizar compra', robots: { index: false, follow: false } }

export default async function CheckoutPage({ params }: { params: Promise<{ loja: string }> }) {
  const store = await getStore((await params).loja)
  if (!store || store.status !== 'ACTIVE') notFound()
  const ref = await storeRef(store.slug)
  const pay = await getPayMethods(store.id, store.defaultPaymentProvider)
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-extrabold tracking-tight">Finalizar compra</h1>
        <ol className="flex items-center gap-2 text-xs font-semibold text-gray-500" aria-label="Etapas">
          {['Carrinho', 'Dados e entrega', 'Pagamento'].map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-5 bg-gray-300" aria-hidden />}
              <span className={`grid size-6 place-items-center rounded-full ${i === 0 ? 'bg-emerald-600 text-white' : i === 1 ? 'bg-[var(--loja)] text-[var(--loja-fg)]' : 'bg-gray-200 text-gray-600'}`}>{i === 0 ? '✓' : i + 1}</span>
              <span className={i === 1 ? 'text-gray-900' : ''} aria-current={i === 1 ? 'step' : undefined}>{s}</span>
            </li>
          ))}
        </ol>
      </div>
      {!pay ? (
        <div className="mx-auto mt-10 max-w-md rounded-2xl bg-gray-50 p-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-white text-gray-500 ring-1 ring-gray-200"><IconWallet className="size-6" /></span>
          <p className="mt-4 font-semibold">Esta loja ainda não está recebendo pedidos</p>
          <p className="mt-1 text-sm text-gray-600">Volte em breve{store.contactWhatsapp ? ' ou fale com a loja pelo WhatsApp' : ''}.</p>
          <div className="mt-5 flex flex-col gap-2">
            {store.contactWhatsapp && <a href={waLink(store.contactWhatsapp, `Olá! Quero comprar na ${store.name}.`)} target="_blank" rel="noopener" className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white">Chamar no WhatsApp</a>}
            <Link href={storeHref(ref)} className="text-sm font-medium text-gray-600 hover:text-gray-900">Voltar à loja</Link>
          </div>
        </div>
      ) : (
        <CheckoutForm slug={store.slug} homeHref={storeHref(ref)} cartHref={storeHref(ref, '/carrinho')} methods={{ pix: pay.pix, card: pay.card, provider: pay.provider }} />
      )}
    </div>
  )
}
