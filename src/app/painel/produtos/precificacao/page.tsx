import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { ruleFromStore } from '@/lib/pricing'
import PricingForm from './PricingForm'

export const metadata: Metadata = { title: 'Regra de preço' }
export const dynamic = 'force-dynamic'

export default async function PricingPage() {
  const { store } = await requireStore()
  const [samples, counts] = await Promise.all([
    prisma.product.findMany({ where: { storeId: store.id, costCents: { gt: 0 } }, orderBy: { costCents: 'asc' }, take: 200, select: { id: true, title: true, costCents: true, manualPriceCents: true } }),
    prisma.product.groupBy({ by: ['source'], where: { storeId: store.id }, _count: true }),
  ])
  // Amostra espalhada pela faixa de custo (do mais barato ao mais caro).
  const step = Math.max(1, Math.floor(samples.length / 6))
  const picked = samples.filter((_, i) => i % step === 0).slice(0, 6)
  return (
    <PricingForm
      rule={ruleFromStore(store)}
      autoPublish={store.autoPublishNew}
      samples={picked.map((s) => ({ id: s.id, title: s.title, costCents: s.costCents!, manual: s.manualPriceCents }))}
      manualCount={await prisma.product.count({ where: { storeId: store.id, manualPriceCents: { not: null } } })}
      total={counts.reduce((a, c) => a + c._count, 0)}
    />
  )
}
