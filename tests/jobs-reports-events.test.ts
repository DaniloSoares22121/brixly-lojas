import { describe, expect, it } from 'vitest'
import { backoffMs, isDue } from '@/lib/jobs'
import { bucketOf, buckets, groupDaily, rate, resolvePeriod, toCsv } from '@/lib/report-utils'
import { EventLimiter, isBot, visitorHash } from '@/lib/events'
import { orderStage, stageWhere } from '@/lib/order-status'

describe('fila de tarefas (UTC)', () => {
  it('isDue compara instantes absolutos, independente do fuso do texto', () => {
    const last = new Date('2026-12-02T12:00:00Z')
    expect(isDue(last, new Date('2026-12-02T12:29:59Z'), 30)).toBe(false)
    expect(isDue(last, new Date('2026-12-02T12:30:00Z'), 30)).toBe(true)
    // 09:30 em Brasília = 12:30 UTC: o mesmo instante
    expect(isDue(last, new Date('2026-12-02T09:30:00-03:00'), 30)).toBe(true)
    expect(isDue(null, new Date(), 30)).toBe(true)
  })
  it('espera cada vez mais entre tentativas', () => {
    expect([1, 2, 3, 9].map(backoffMs)).toEqual([60_000, 300_000, 900_000, 900_000])
  })
})

describe('relatórios', () => {
  it('períodos e agrupamento automático', () => {
    expect(resolvePeriod('7d', '2026-12-02')).toMatchObject({ from: '2026-11-26', to: '2026-12-02', granularity: 'day' })
    expect(resolvePeriod('mes-passado', '2026-12-02')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(resolvePeriod('90d', '2026-12-02').granularity).toBe('week')
    expect(resolvePeriod('12m', '2026-12-02')).toMatchObject({ from: '2026-01-01', granularity: 'month' }) // 12 meses: jan a dez
    expect(resolvePeriod('qualquer', '2026-12-02').key).toBe('30d')
  })
  it('semana começa na segunda', () => {
    expect(bucketOf('2026-12-02', 'week')).toBe('2026-11-30') // quarta → segunda
    expect(bucketOf('2026-11-30', 'week')).toBe('2026-11-30')
    expect(buckets('2026-11-01', '2026-12-02', 'month')).toEqual(['2026-11-01', '2026-12-01'])
  })
  it('soma os dias dentro dos baldes', () => {
    const g = groupDaily([{ day: '2026-12-01', value: 10 }, { day: '2026-12-02', value: 5 }, { day: '2026-10-01', value: 99 }], '2026-11-30', '2026-12-02', 'week')
    expect(g).toEqual([{ bucket: '2026-11-30', value: 15 }])
  })
  it('taxa e CSV (; + BOM + sem fórmula)', () => {
    expect(rate(3, 200)).toBe(1.5)
    expect(rate(1, 0)).toBeNull()
    const csv = toCsv(['Produto', 'Valor'], [['=HYPERLINK("x")', '10,00'], ['Bolsa; preta', 3]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('"Bolsa; preta";3')
  })
})

describe('cliques da vitrine', () => {
  it('filtra robôs e ferramentas', () => {
    expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')).toBe(false)
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true)
    expect(isBot('facebookexternalhit/1.1')).toBe(true)
    expect(isBot('curl/8.4.0')).toBe(true)
    expect(isBot('Mozilla/5.0 HeadlessChrome/120')).toBe(true)
    expect(isBot('')).toBe(true)
  })
  it('limita por IP e conta a mesma visita uma vez por janela', () => {
    let now = 0
    const l = new EventLimiter(3, 60_000, 30 * 60_000, () => now)
    expect([l.allow('ip'), l.allow('ip'), l.allow('ip'), l.allow('ip')]).toEqual([true, true, true, false])
    now = 61_000
    expect(l.allow('ip')).toBe(true)
    expect(l.first('v1:p1')).toBe(true)
    expect(l.first('v1:p1')).toBe(false)
    now += 31 * 60_000
    expect(l.first('v1:p1')).toBe(true)
  })
  it('hash do visitante muda por dia e não expõe o IP', () => {
    const a = visitorHash('1.2.3.4', 'ua', '2026-12-02', 's')
    expect(a).not.toContain('1.2.3.4')
    expect(a).not.toBe(visitorHash('1.2.3.4', 'ua', '2026-12-03', 's'))
  })
})

describe('situação do pedido', () => {
  it('combina pagamento e entrega', () => {
    expect(orderStage({ status: 'PENDING', fulfillmentStatus: 'PENDING' })).toBe('AGUARDANDO_PAGAMENTO')
    expect(orderStage({ status: 'PAID', fulfillmentStatus: 'PENDING' })).toBe('PAGO')
    expect(orderStage({ status: 'PAID', fulfillmentStatus: 'SENT_TO_SUPPLIER' })).toBe('NO_FORNECEDOR')
    expect(orderStage({ status: 'PAID', fulfillmentStatus: 'SHIPPED' })).toBe('ENVIADO')
    expect(orderStage({ status: 'REFUNDED', fulfillmentStatus: 'PENDING' })).toBe('ESTORNADO')
    expect(stageWhere('PAGO')).toEqual({ status: 'PAID', fulfillmentStatus: 'PENDING' })
    expect(stageWhere('xpto')).toBeNull()
  })
})
