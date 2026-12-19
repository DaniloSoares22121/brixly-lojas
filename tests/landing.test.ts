import { describe, expect, it } from 'vitest'
import { ctaHref, landingSchema, monthlyHours, readLanding, videoEmbed } from '@/lib/landing'

describe('readLanding', () => {
  it('sem nada salvo: tudo no padrão, prova comercial vazia', () => {
    const l = readLanding(null)
    expect(l.headline).toBe('Vendeu. Já foi.')
    expect(l.cta.label).toBeTruthy()
    expect(l.steps).toHaveLength(3)
    expect(l.price.show).toBe(false)
    expect(l.testimonials).toEqual([])
    expect(l.stats).toEqual([])
    expect(l.video.url).toBe('')
  })
  it('salvo parcial completa com o padrão', () => {
    const l = readLanding({ headline: 'Outro título', cta: { label: 'Falar agora' } })
    expect(l.headline).toBe('Outro título')
    expect(l.cta.label).toBe('Falar agora')
    expect(l.cta.url).toBe('/cliente/entrar')
    expect(l.seo.title).toContain('Drop System')
  })
  it('campo inválido volta ao padrão sem derrubar o resto', () => {
    const l = readLanding({ headline: 'Fica', stats: 'lixo' })
    expect(l.headline).toBe('Fica')
    expect(l.stats).toEqual([])
  })
  it('limites de tamanho', () => {
    expect(landingSchema.safeParse({ headline: 'x'.repeat(200) }).success).toBe(false)
  })
})

describe('ctaHref', () => {
  const base = readLanding(null).cta
  it('WhatsApp com DDI do Brasil e mensagem', () => {
    expect(ctaHref({ ...base, kind: 'whatsapp', whatsapp: '(11) 98888-7777', message: 'Oi!' })).toBe('https://wa.me/5511988887777?text=Oi!')
  })
  it('WhatsApp sem número cai no link', () => {
    expect(ctaHref({ ...base, kind: 'whatsapp', whatsapp: '' })).toBe('/cliente/entrar')
  })
  it('recusa esquema estranho', () => {
    expect(ctaHref({ ...base, kind: 'link', url: 'javascript:alert(1)' })).toBe('/cliente/entrar')
    expect(ctaHref({ ...base, kind: 'link', url: 'https://pay.exemplo.com/x' })).toBe('https://pay.exemplo.com/x')
  })
})

describe('videoEmbed', () => {
  it('YouTube, Vimeo e arquivo', () => {
    expect(videoEmbed('https://www.youtube.com/watch?v=abc123XYZ')?.src).toBe('https://www.youtube-nocookie.com/embed/abc123XYZ?rel=0')
    expect(videoEmbed('https://youtu.be/abc123XYZ')?.kind).toBe('iframe')
    expect(videoEmbed('https://vimeo.com/123456')?.src).toBe('https://player.vimeo.com/video/123456')
    expect(videoEmbed('https://cdn.exemplo.com/vsl.mp4')).toEqual({ kind: 'file', src: 'https://cdn.exemplo.com/vsl.mp4' })
    expect(videoEmbed('')).toBeNull()
    expect(videoEmbed('https://exemplo.com/pagina')).toBeNull()
  })
})

describe('monthlyHours', () => {
  it('20 pedidos/dia a 4 min = 40 h/mês', () => expect(monthlyHours(20, 4)).toBe(40))
})
