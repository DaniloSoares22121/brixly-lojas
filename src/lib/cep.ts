// Busca de endereço pelo CEP (no navegador). ViaCEP e, se falhar, BrasilAPI.
//   https://viacep.com.br/ws/{cep}/json/        → { logradouro, bairro, localidade, uf } | { erro: true }
//   https://brasilapi.com.br/api/cep/v1/{cep}   → { street, neighborhood, city, state }
export type CepResult = { street: string; district: string; city: string; state: string }

async function getJson(url: string, ms = 6000) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    return { ok: r.ok, status: r.status, body: r.ok ? await r.json() : null }
  } finally {
    clearTimeout(t)
  }
}

/** null = CEP não existe; lança erro se os dois serviços estiverem fora. */
export async function lookupCep(cep: string): Promise<CepResult | null> {
  const d = cep.replace(/\D/g, '')
  if (d.length !== 8) return null
  try {
    const v = await getJson(`https://viacep.com.br/ws/${d}/json/`)
    if (v.ok && v.body && !v.body.erro) return { street: v.body.logradouro || '', district: v.body.bairro || '', city: v.body.localidade || '', state: v.body.uf || '' }
    if (v.ok && v.body?.erro) return null
  } catch {
    // tenta a BrasilAPI
  }
  const b = await getJson(`https://brasilapi.com.br/api/cep/v1/${d}`)
  if (b.status === 404) return null
  if (!b.ok || !b.body) throw new Error('Não consegui buscar o CEP agora.')
  return { street: b.body.street || '', district: b.body.neighborhood || '', city: b.body.city || '', state: b.body.state || '' }
}
