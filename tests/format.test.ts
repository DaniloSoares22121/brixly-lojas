import { describe, expect, it } from 'vitest'
import { dueDateFor, isValidCpf, isValidPhone, maskCpf, maskMoneyInput, maskPhone, parseMoneyToCents, slugify, waLink } from '@/lib/format'

describe('CPF', () => {
  it('aceita CPFs válidos com e sem máscara', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true)
    expect(isValidCpf('52998224725')).toBe(true)
    expect(isValidCpf('111.444.777-35')).toBe(true)
  })
  it('recusa dígito verificador errado, tamanho errado e repetidos', () => {
    expect(isValidCpf('529.982.247-24')).toBe(false)
    expect(isValidCpf('111.444.777-53')).toBe(false)
    expect(isValidCpf('5299822472')).toBe(false)
    expect(isValidCpf('000.000.000-00')).toBe(false)
    expect(isValidCpf('111.111.111-11')).toBe(false)
    expect(isValidCpf('')).toBe(false)
  })
  it('aplica a máscara aos poucos', () => {
    expect(maskCpf('529')).toBe('529')
    expect(maskCpf('5299')).toBe('529.9')
    expect(maskCpf('5299822')).toBe('529.982.2')
    expect(maskCpf('52998224725')).toBe('529.982.247-25')
    expect(maskCpf('52998224725999')).toBe('529.982.247-25')
  })
})

describe('dinheiro', () => {
  it('converte formatos brasileiros e internacionais em centavos', () => {
    expect(parseMoneyToCents('R$ 1.234,56')).toBe(123456)
    expect(parseMoneyToCents('1234,56')).toBe(123456)
    expect(parseMoneyToCents('1234.56')).toBe(123456)
    expect(parseMoneyToCents('1,234.56')).toBe(123456)
    expect(parseMoneyToCents('1.234')).toBe(123400)
    expect(parseMoneyToCents('99')).toBe(9900)
    expect(parseMoneyToCents('99,9')).toBe(9990)
    expect(parseMoneyToCents('0,10')).toBe(10)
    expect(parseMoneyToCents('12.5')).toBe(1250)
    expect(parseMoneyToCents(19.9)).toBe(1990)
  })
  it('recusa lixo', () => {
    expect(parseMoneyToCents('')).toBeNull()
    expect(parseMoneyToCents('abc')).toBeNull()
    expect(parseMoneyToCents('1,2,3,4')).toBeNull()
    expect(parseMoneyToCents(null)).toBeNull()
    expect(parseMoneyToCents(NaN)).toBeNull()
  })
  it('máscara de digitação estilo caixa', () => {
    expect(maskMoneyInput('1')).toBe('0,01')
    expect(maskMoneyInput('12345')).toBe('123,45')
    expect(maskMoneyInput('123456')).toBe('1.234,56')
    expect(maskMoneyInput('')).toBe('')
    expect(parseMoneyToCents(maskMoneyInput('19990'))).toBe(19990)
  })
})

describe('telefone e outros', () => {
  it('mascara e valida WhatsApp', () => {
    expect(maskPhone('11987654321')).toBe('(11) 98765-4321')
    expect(maskPhone('1134567890')).toBe('(11) 3456-7890')
    expect(maskPhone('5511987654321')).toBe('(11) 98765-4321')
    expect(isValidPhone('(11) 98765-4321')).toBe(true)
    expect(isValidPhone('(11) 9876')).toBe(false)
  })
  it('monta link do WhatsApp com DDI', () => {
    expect(waLink('(11) 98765-4321', 'oi')).toBe('https://wa.me/5511987654321?text=oi')
  })
  it('vencimento respeita o fim do mês', () => {
    expect(dueDateFor('2026-02', 28).toISOString().slice(0, 10)).toBe('2026-02-28')
    expect(dueDateFor('2026-12', 10).toISOString().slice(0, 10)).toBe('2026-12-10')
  })
  it('slug', () => {
    expect(slugify('Moda da Maria & Cia!')).toBe('moda-da-maria-cia')
    expect(slugify('Ação Café')).toBe('acao-cafe')
  })
})
