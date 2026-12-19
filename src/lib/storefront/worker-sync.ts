// Avisa o Worker do Brixly Sites quais lojas existem, para {slug}.brixly.com.br cair neste app:
//   PUT    ${CF_SITES_URL}/__brx/loja/{slug}   (liga: loja ativa)
//   DELETE ${CF_SITES_URL}/__brx/loja/{slug}   (desliga: apagada, desativada ou nome antigo)
// com o header x-brx-key: ${CF_SITES_KEY}. Idempotente: o estado vem sempre do banco na hora de avisar. Falhou → tarefa
// na fila do worker do app tenta de novo. Sem as variáveis (desenvolvimento), só registra no log. Sem dependências do Next.
import type { PrismaClient } from '@prisma/client'
import { enqueue } from '../jobs'
import { SLUG_RE } from './reserved'

export const JOB_STORE_WORKER = 'store.worker'

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>

export interface WorkerEnv { url?: string | null; key?: string | null; fetch?: FetchLike }

function env(e: WorkerEnv = {}) {
  return { url: (e.url ?? process.env.CF_SITES_URL ?? '').replace(/\/$/, ''), key: e.key ?? process.env.CF_SITES_KEY ?? '', fetch: e.fetch ?? (globalThis.fetch as unknown as FetchLike) }
}

/** Liga (PUT) ou desliga (DELETE) um slug no Worker. Lança erro se o Worker não confirmar. 'skipped' sem configuração. */
export async function setWorkerStore(slug: string, on: boolean, e: WorkerEnv = {}): Promise<'ok' | 'skipped'> {
  if (!SLUG_RE.test(slug)) throw new Error(`slug inválido: ${slug}`)
  const { url, key, fetch } = env(e)
  if (!url || !key) {
    console.log(`[worker-sync] CF_SITES_URL/CF_SITES_KEY ausentes: ${on ? 'ligar' : 'desligar'} ${slug} pulado`)
    return 'skipped'
  }
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 10_000)
  try {
    const res = await fetch(`${url}/__brx/loja/${encodeURIComponent(slug)}`, { method: on ? 'PUT' : 'DELETE', headers: { 'x-brx-key': key }, signal: ctrl.signal })
    // DELETE de algo que não existe = já está desligado.
    if (!res.ok && !(!on && res.status === 404)) throw new Error(`Worker respondeu HTTP ${res.status}`)
    return 'ok'
  } finally {
    clearTimeout(t)
  }
}

/** Estado que o Worker deve ter para este slug, lido do banco: ligado só se existe loja ATIVA com ele. */
export async function syncWorkerSlug(prisma: PrismaClient, slug: string, e: WorkerEnv = {}) {
  const store = await prisma.store.findUnique({ where: { slug }, select: { status: true } })
  const on = store?.status === 'ACTIVE'
  return { slug, on, result: await setWorkerStore(slug, on, e) }
}

/** Para as ações do painel: tenta já; se falhar, agenda na fila (tenta de novo sozinho). Nunca lança. */
export async function notifyWorker(prisma: PrismaClient, slug: string, storeId?: string | null, e: WorkerEnv = {}) {
  try {
    await syncWorkerSlug(prisma, slug, e)
  } catch (err) {
    console.error(`[worker-sync] ${slug}: ${(err as Error).message} — vai para a fila`)
    await enqueue(prisma, { type: JOB_STORE_WORKER, storeId: storeId ?? null, payload: { slug }, dedupeKey: `${JOB_STORE_WORKER}:${slug}`, maxAttempts: 8 }).catch(() => {})
  }
}
