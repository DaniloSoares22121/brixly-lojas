import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING, effectivePrice, priceFromCost, profitOf, roundPrice } from '@/lib/pricing'

describe('roundPrice', () => {
  it('arredonda para cima terminando em ,90', () => {
    expect(roundPrice(2600, 'END_90')).toBe(2690)
    expect(roundPrice(2690, 'END_90')).toBe(2690)
    expect(roundPrice(2691, 'END_90')).toBe(2790)
    expect(roundPrice(2650.4, 'END_90')).toBe(2690)
  })
  it('final ,99, inteiro e sem arredondar', () => {
    expect(roundPrice(4837, 'END_99')).toBe(4899)
    expect(roundPrice(4837, 'INTEGER')).toBe(4900)
    expect(roundPrice(4800, 'INTEGER')).toBe(4800)
    expect(roundPrice(4837.2, 'NONE')).toBe(4838)
  })
})

describe('regra padrão (estudo de mercado)', () => {
  it('é 100% sobre o custo, final ,90 e mínimo R$ 29,90', () => {
    expect(DEFAULT_PRICING).toEqual({ markupPercent: 100, rounding: 'END_90', minPriceCents: 2990 })
  })
  it('fica competitivo com os preços do estudo', () => {
    // custo → preço (estudo no ML: 29,90 · 44,90 · 54,90 · 74,90 · 159,90)
    expect(priceFromCost(1300, DEFAULT_PRICING)).toBe(2990) // mínimo
    expect(priceFromCost(1790, DEFAULT_PRICING)).toBe(3590)
    expect(priceFromCost(2000, DEFAULT_PRICING)).toBe(4090)
    expect(priceFromCost(3500, DEFAULT_PRICING)).toBe(7090)
    expect(priceFromCost(8000, DEFAULT_PRICING)).toBe(16090)
  })
})

describe('preço em vigor', () => {
  const rule = { markupPercent: 50, rounding: 'END_90' as const, minPriceCents: 1000 }
  it('o preço manual vence a regra', () => {
    expect(effectivePrice({ costCents: 2000, manualPriceCents: 9999 }, rule)).toBe(9999)
  })
  it('sem manual usa a regra; sem custo mantém o atual', () => {
    expect(effectivePrice({ costCents: 2000, manualPriceCents: null }, rule)).toBe(3090)
    expect(effectivePrice({ costCents: null, manualPriceCents: null, priceCents: 4500 }, rule)).toBe(4500)
  })
  it('mínimo vale depois do arredondamento', () => {
    expect(priceFromCost(100, rule)).toBe(1000)
  })
})

describe('lucro', () => {
  it('calcula lucro em R$ e % sobre o preço', () => {
    expect(profitOf(4090, 2000)).toEqual({ profitCents: 2090, marginPercent: 51.1 })
    expect(profitOf(1000, 1500)).toEqual({ profitCents: -500, marginPercent: -50 })
    expect(profitOf(1000, null)).toEqual({ profitCents: null, marginPercent: null })
  })
})
