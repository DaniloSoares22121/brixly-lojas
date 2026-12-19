// Regras puras de escopo do painel do lojista (testáveis sem banco).
// Tudo que o painel lê ou grava passa por uma loja que PERTENCE ao cliente logado; o id vindo do navegador
// (cookie, formulário, URL) nunca é usado sem conferir contra a lista de lojas do dono.

export const STORE_COOKIE = 'bl_loja'

export interface OwnedStore { id: string; clientId: string }

/** Loja atual: a do cookie se for do cliente; senão a primeira dele. null se ele não tem loja. */
export function pickCurrentStore<T extends OwnedStore>(stores: T[], clientId: string, cookieValue: string | undefined | null): T | null {
  const mine = stores.filter((s) => s.clientId === clientId)
  if (!mine.length) return null
  return mine.find((s) => s.id === cookieValue) ?? mine[0]
}

/** true se a loja é do cliente. */
export function ownsStore(stores: OwnedStore[], clientId: string, storeId: string): boolean {
  return stores.some((s) => s.id === storeId && s.clientId === clientId)
}

/** Acrescenta o storeId ao where (sempre por cima do que veio de fora). */
export function scoped<W extends object>(storeId: string, where?: W): W & { storeId: string } {
  return { ...(where || ({} as W)), storeId }
}
