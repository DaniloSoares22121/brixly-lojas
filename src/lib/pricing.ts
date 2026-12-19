// Preço de venda dos produtos (funções puras: servidor, navegador e testes).
//
// REGRA PADRÃO DE TODA LOJA NOVA: markup de 100% sobre o custo (preço = 2 × custo), final ,90 e preço mínimo R$ 29,90.
//
// De onde veio (estudo de mercado de 30/11/2026, financio-integracoes/estudo-mercado-livre.md + .csv, 45 cenários com
// produtos do Drop System):
//  - Os preços sugeridos para o Mercado Livre — já alinhados aos preços observados dos concorrentes — ficaram em
//    mediana 2,12 × o custo (de 1,58× a 3,07×). Ex.: camiseta básica custo R$ 13 → R$ 29,90; plus size R$ 17,90 → R$ 44,90;
//    bolsa R$ 20 → R$ 54,90; colchonete R$ 35 → R$ 74,90; bota de couro R$ 80 → R$ 159,90.
//  - No ML o vendedor paga ~14% de comissão + R$ 7–9 de frete + 4% de imposto. Na loja própria não há comissão de
//    marketplace, mas há a taxa do meio de pagamento (~1% no Pix, até ~5% no cartão), o imposto (~4% no Simples) e a
//    pressão por frete grátis.
//  - Com 2 × o custo, o preço fica um pouco ABAIXO da mediana do estudo (competitivo com o mercado) e, tirando ~9% de
//    taxa + imposto, sobram ~41% do preço (R$ 11 a R$ 40 por peça no catálogo atual) para bancar frete grátis, trocas
//    (3–5% da receita, pelo estudo) e anúncios, sem cair abaixo do piso de margem de 12% que o estudo recomenda.
//  - Final ,90 = preço-âncora usado no estudo (29,90 / 39,90 / 49,90 …). Mínimo R$ 29,90: abaixo disso o frete e as
//    taxas comem o lucro das peças baratas (camiseta básica, body, regata).
// O lojista pode mudar tudo (markup, arredondamento, mínimo) e fixar o preço de qualquer produto à mão.

export type Rounding = 'NONE' | 'END_90' | 'END_99' | 'INTEGER'

export interface PricingRule {
  markupPercent: number
  rounding: Rounding
  minPriceCents: number
}

export const DEFAULT_PRICING: PricingRule = { markupPercent: 100, rounding: 'END_90', minPriceCents: 2990 }

/** Mediana preço/custo dos preços sugeridos no estudo de mercado (para mostrar na tela). */
export const STUDY_MEDIAN_MULTIPLIER = 2.12

export const ROUNDING_LABEL: Record<Rounding, string> = {
  END_90: 'Terminar em ,90 (R$ 49,90)',
  END_99: 'Terminar em ,99 (R$ 49,99)',
  INTEGER: 'Valor redondo (R$ 50,00)',
  NONE: 'Sem arredondar (R$ 48,37)',
}

/** Arredonda PARA CIMA conforme o modo (nunca baixa o preço calculado). */
export function roundPrice(cents: number, mode: Rounding): number {
  const c = Math.max(0, Math.ceil(cents))
  switch (mode) {
    case 'END_90':
    case 'END_99': {
      const end = mode === 'END_90' ? 90 : 99
      const base = Math.floor(c / 100) * 100 + end
      return base >= c ? base : base + 100
    }
    case 'INTEGER':
      return Math.ceil(c / 100) * 100
    default:
      return c
  }
}

/** Preço pela regra da loja a partir do custo. */
export function priceFromCost(costCents: number, rule: PricingRule): number {
  const raw = costCents * (1 + rule.markupPercent / 100)
  const rounded = roundPrice(raw, rule.rounding)
  return Math.max(rounded, rule.minPriceCents)
}

/** Preço em vigor: o manual vence; sem custo e sem manual mantém o atual. */
export function effectivePrice(p: { costCents: number | null; manualPriceCents: number | null; priceCents?: number | null }, rule: PricingRule): number {
  if (p.manualPriceCents != null && p.manualPriceCents > 0) return p.manualPriceCents
  if (p.costCents != null && p.costCents > 0) return priceFromCost(p.costCents, rule)
  return p.priceCents ?? 0
}

/** Lucro bruto (antes de taxa de pagamento, imposto e frete) e margem sobre o preço. */
export function profitOf(priceCents: number, costCents: number | null) {
  if (costCents == null || priceCents <= 0) return { profitCents: null as number | null, marginPercent: null as number | null }
  const profitCents = priceCents - costCents
  return { profitCents, marginPercent: Math.round((profitCents / priceCents) * 1000) / 10 }
}

export function ruleFromStore(s: { pricingMarkupPercent: unknown; pricingRounding: string; pricingMinPriceCents: number }): PricingRule {
  return { markupPercent: Number(s.pricingMarkupPercent), rounding: s.pricingRounding as Rounding, minPriceCents: s.pricingMinPriceCents }
}
