// Registra no Worker do Brixly Sites todas as lojas existentes ({slug}.brixly.com.br → este app).
// Ativas = PUT (liga); inativas = DELETE (desliga). Idempotente: pode rodar quantas vezes quiser.
//
//   cd /root/brixly-lojas/app && node scripts/registrar-lojas-no-worker.mjs
//
// Usa CF_SITES_URL e CF_SITES_KEY do .env (nunca imprime a chave).
import { PrismaClient } from '@prisma/client'

try {
  process.loadEnvFile('.env')
} catch {
  // variáveis já no ambiente
}

const url = (process.env.CF_SITES_URL || '').replace(/\/$/, '')
const key = process.env.CF_SITES_KEY || ''
if (!url || !key) {
  console.error('CF_SITES_URL e CF_SITES_KEY precisam estar no .env.')
  process.exit(1)
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const prisma = new PrismaClient()
let ok = 0
let fail = 0
try {
  const stores = await prisma.store.findMany({ select: { slug: true, status: true }, orderBy: { createdAt: 'asc' } })
  for (const s of stores) {
    if (!SLUG_RE.test(s.slug)) {
      console.log(`pulado  ${s.slug} (nome fora da regra do Worker)`)
      continue
    }
    const on = s.status === 'ACTIVE'
    try {
      const res = await fetch(`${url}/__brx/loja/${encodeURIComponent(s.slug)}`, { method: on ? 'PUT' : 'DELETE', headers: { 'x-brx-key': key }, signal: AbortSignal.timeout(15_000) })
      if (!res.ok && !(!on && res.status === 404)) throw new Error(`HTTP ${res.status}`)
      ok++
      console.log(`${on ? 'ligada ' : 'desligada'} ${s.slug}`)
    } catch (e) {
      fail++
      console.log(`FALHOU  ${s.slug}: ${e.message}`)
    }
  }
} finally {
  await prisma.$disconnect()
}
console.log(`\n${ok} ok, ${fail} com falha.`)
process.exit(fail ? 1 : 0)
