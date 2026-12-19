// Nome (slug) livre para uma loja? A loja vira {slug}.brixly.com.br, o mesmo espaço dos sites do Brixly Sites, então
// recusa se: formato fora da regra do construtor; reservado (Worker + rotas do app); outra loja usa; ou já é de um site
// do construtor (SQLite do construtor, só leitura: kv 'appslug:<slug>' com valor = ocupado). Sem BRIXLY_APP_DB
// (desenvolvimento/testes), a última conferência é pulada. Sem dependências do Next.
import type { PrismaClient } from '@prisma/client'
import { isReservedSlug, SLUG_RE } from './reserved'

export const SLUG_TAKEN = 'Esse endereço já está em uso: escolha outro nome.'
export const SLUG_FORMAT = 'Use de 3 a 40 letras minúsculas, números e hífen (sem hífen no começo nem no fim).'

type SqliteModule = { DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => { prepare(sql: string): { get(...a: unknown[]): unknown }; close(): void } }

/** O site do construtor já usa este nome? Abre o banco do construtor SÓ PARA LEITURA. */
export function builderUsesSlug(dbPath: string, slug: string): boolean {
  // getBuiltinModule: carrega node:sqlite sem passar pelo empacotador do Next.
  const mod = (process as unknown as { getBuiltinModule(id: string): unknown }).getBuiltinModule('node:sqlite') as SqliteModule | undefined
  if (!mod) throw new Error('node:sqlite indisponível')
  const db = new mod.DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = db.prepare("SELECT v FROM kv WHERE k = 'appslug:' || ?").get(slug) as { v?: unknown } | undefined
    return row != null && row.v != null && String(row.v).trim() !== ''
  } finally {
    db.close()
  }
}

/** null = livre; senão a mensagem para mostrar. */
export async function storeSlugProblem(
  prisma: PrismaClient, slug: string, opts: { excludeStoreId?: string | null; appDbPath?: string | null } = {},
): Promise<string | null> {
  const s = (slug || '').trim().toLowerCase()
  if (!SLUG_RE.test(s)) return SLUG_FORMAT
  if (isReservedSlug(s)) return SLUG_TAKEN
  const other = await prisma.store.findFirst({ where: { slug: s, ...(opts.excludeStoreId ? { id: { not: opts.excludeStoreId } } : {}) }, select: { id: true } })
  if (other) return SLUG_TAKEN
  const dbPath = opts.appDbPath === undefined ? process.env.BRIXLY_APP_DB : opts.appDbPath
  if (dbPath) {
    try {
      if (builderUsesSlug(dbPath, s)) return SLUG_TAKEN
    } catch (e) {
      console.error('[slug] não consegui ler o banco do construtor:', (e as Error).message)
      return 'Não consegui conferir se o nome está livre agora. Tente de novo em instantes.'
    }
  }
  return null
}
