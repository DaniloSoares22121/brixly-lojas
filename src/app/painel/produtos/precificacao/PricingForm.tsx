'use client'

import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Toggle, useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconArrowLeft, IconTrendUp } from '@/components/icons'
import { formatCents, maskMoneyInput, parseMoneyToCents } from '@/lib/format'
import { DEFAULT_PRICING, ROUNDING_LABEL, STUDY_MEDIAN_MULTIPLIER, priceFromCost, profitOf, type PricingRule, type Rounding } from '@/lib/pricing'
import { resetPricingRuleAction, savePricingRuleAction } from '../actions'

export default function PricingForm({ rule, autoPublish, samples, manualCount, total }: {
  rule: PricingRule; autoPublish: boolean; samples: { id: string; title: string; costCents: number; manual: number | null }[]; manualCount: number; total: number
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [markup, setMarkup] = useState(String(rule.markupPercent).replace('.', ','))
  const [rounding, setRounding] = useState<Rounding>(rule.rounding)
  const [minPrice, setMinPrice] = useState(maskMoneyInput(String(rule.minPriceCents)))
  const [publish, setPublish] = useState(autoPublish)

  const current: PricingRule = useMemo(() => ({
    markupPercent: Number(markup.replace(',', '.')) || 0, rounding, minPriceCents: parseMoneyToCents(minPrice || '0') ?? 0,
  }), [markup, rounding, minPrice])
  const exampleCost = 2000
  const ex = priceFromCost(exampleCost, current)

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    fd.set('autoPublish', publish ? '1' : '0')
    start(async () => {
      const r = await savePricingRuleAction(fd)
      toast(r.message, r.ok ? 'success' : 'error')
      if (r.ok) router.refresh()
    })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 subir">
      <div>
        <Link href="/painel/produtos" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"><IconArrowLeft className="size-4" /> Produtos</Link>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Regra de preço da loja</h2>
        <p className="mt-1 text-sm text-slate-500">Vale para todos os produtos que não têm preço definido à mão. Quando o custo do fornecedor muda, o preço acompanha.</p>
      </div>

      <div className="flex gap-4 rounded-2xl bg-gradient-to-br from-indigo-50 to-fuchsia-50 p-5 ring-1 ring-indigo-100">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-indigo-100"><IconTrendUp className="size-5" /></span>
        <div className="text-sm leading-relaxed text-slate-700">
          <p className="font-semibold text-slate-900">Margem sugerida pelo estudo de mercado: {DEFAULT_PRICING.markupPercent}% sobre o custo, final ,90 e mínimo {formatCents(DEFAULT_PRICING.minPriceCents)}</p>
          <p className="mt-1">No estudo feito com os produtos do Drop System, os concorrentes vendem em média por <strong>{STUDY_MEDIAN_MULTIPLIER.toLocaleString('pt-BR')}×</strong> o custo. Dobrar o custo deixa sua loja um pouco mais barata que o mercado e, depois de ~5% de taxa do pagamento e ~4% de imposto, ainda sobra cerca de 40% do preço para pagar frete grátis, trocas e anúncios. Abaixo de R$ 29,90 as taxas e o frete comem o lucro.</p>
        </div>
      </div>

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-5 [&>*]:min-w-0">
        <Card className="lg:col-span-3">
          <CardHeader title="Como calcular" />
          <div className="space-y-5 p-5">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Margem sobre o custo</span>
              <div className="relative max-w-48">
                <input name="markup" inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value.replace(/[^\d,]/g, '').slice(0, 7))} className={`${inputBase} pr-10 tabular-nums`} aria-describedby="markup-hint" />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">%</span>
              </div>
              <span id="markup-hint" className="mt-1.5 block text-xs text-slate-500">100% = o dobro do custo. Ex.: custo R$ 20,00 → <strong className="text-slate-700">{formatCents(ex)}</strong>.</span>
            </label>
            <fieldset>
              <legend className="mb-2 block text-sm font-medium text-slate-700">Arredondamento</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(ROUNDING_LABEL) as Rounding[]).map((r) => (
                  <label key={r} className={`flex cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm ring-1 transition ${rounding === r ? 'bg-indigo-50 ring-indigo-300' : 'ring-slate-200 hover:bg-slate-50'}`}>
                    <input type="radio" name="rounding" value={r} checked={rounding === r} onChange={() => setRounding(r)} className="text-indigo-600 focus:ring-indigo-500" />
                    {ROUNDING_LABEL[r]}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Preço mínimo</span>
              <div className="relative max-w-48"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">R$</span><input name="minPrice" inputMode="numeric" value={minPrice} onChange={(e) => setMinPrice(maskMoneyInput(e.target.value))} className={`${inputBase} pl-10 tabular-nums`} /></div>
              <span className="mt-1.5 block text-xs text-slate-500">Nenhum produto pela regra fica abaixo disso.</span>
            </label>
            <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/70">
              <div>
                <p className="text-sm font-medium text-slate-900">Publicar produtos novos do fornecedor automaticamente</p>
                <p className="mt-0.5 text-xs text-slate-500">{publish ? 'Entram já ativos na loja.' : 'Entram desativados para você revisar antes.'}</p>
              </div>
              <Toggle checked={publish} onChange={setPublish} label="Publicar produtos novos automaticamente" />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end">
            <button type="button" disabled={pending} onClick={() => start(async () => { const r = await resetPricingRuleAction(); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) router.refresh() })} className={btnSecondary}>Voltar ao sugerido</button>
            <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar e recalcular preços'}</button>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Como fica nos seus produtos" subtitle={total ? `${manualCount} com preço à mão (não mudam)` : 'Exemplos com custos do catálogo'} />
          <ul className="divide-y divide-slate-100">
            {(samples.length ? samples : [1300, 1790, 2000, 3500, 4550, 8000].map((c, i) => ({ id: String(i), title: `Custo ${formatCents(c)}`, costCents: c, manual: null }))).map((s) => {
              const price = s.manual ?? priceFromCost(s.costCents, current)
              const pr = profitOf(price, s.costCents)
              return (
                <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-800">{s.title}</span>
                    <span className="block text-xs text-slate-500">custo {formatCents(s.costCents)}{s.manual ? ' · preço à mão' : ''}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-bold tabular-nums text-slate-900">{formatCents(price)}</span>
                    <span className={`block text-xs tabular-nums ${(pr.marginPercent ?? 0) < 15 ? 'text-rose-600' : 'text-emerald-600'}`}>+{formatCents(pr.profitCents ?? 0)} · {pr.marginPercent?.toLocaleString('pt-BR')}%</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </Card>
      </form>
    </div>
  )
}
