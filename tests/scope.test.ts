import { describe, expect, it } from 'vitest'
import { ownsStore, pickCurrentStore, scoped } from '@/lib/scope'

const stores = [
  { id: 'loja-a1', clientId: 'cliente-a', name: 'A1' },
  { id: 'loja-a2', clientId: 'cliente-a', name: 'A2' },
  { id: 'loja-b1', clientId: 'cliente-b', name: 'B1' },
]

describe('loja atual', () => {
  it('usa a loja do cookie quando é do cliente', () => {
    expect(pickCurrentStore(stores, 'cliente-a', 'loja-a2')?.id).toBe('loja-a2')
  })
  it('ignora cookie com loja de OUTRO cliente e cai na primeira dele', () => {
    expect(pickCurrentStore(stores, 'cliente-a', 'loja-b1')?.id).toBe('loja-a1')
  })
  it('cookie inválido ou vazio → primeira loja', () => {
    expect(pickCurrentStore(stores, 'cliente-a', 'xxx')?.id).toBe('loja-a1')
    expect(pickCurrentStore(stores, 'cliente-a', undefined)?.id).toBe('loja-a1')
  })
  it('cliente sem loja → null (mesmo com cookie de outra loja)', () => {
    expect(pickCurrentStore(stores, 'cliente-c', 'loja-a1')).toBeNull()
  })
})

describe('posse da loja', () => {
  it('só é dono quem é dono', () => {
    expect(ownsStore(stores, 'cliente-a', 'loja-a1')).toBe(true)
    expect(ownsStore(stores, 'cliente-a', 'loja-b1')).toBe(false)
    expect(ownsStore(stores, 'cliente-b', 'loja-a2')).toBe(false)
  })
})

describe('where com escopo', () => {
  it('o storeId da sessão sempre vence o que veio de fora', () => {
    const w = scoped('loja-a1', { storeId: 'loja-b1', active: true } as { storeId?: string; active: boolean })
    expect(w).toEqual({ storeId: 'loja-a1', active: true })
  })
})
