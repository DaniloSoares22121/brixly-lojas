// Fila de tarefas no banco (tabela Job) para o worker (pm2: brixly-lojas-worker). Sem dependências do Next.
//
// FUSO: todas as comparações de horário usam instantes UTC. As colunas do Prisma são "timestamp without time zone"
// gravadas em UTC; por isso NUNCA se compara com now()/CURRENT_TIMESTAMP do Postgres (que depende do TimeZone da
// sessão) — o "agora" vai como parâmetro (Date do JavaScript). O Prisma manda esse parâmetro como timestamptz; comparar
// timestamptz com a coluna "sem fuso" faria o Postgres usar o TimeZone da sessão (em America/Sao_Paulo as tarefas
// ficavam 3 h "no futuro"). Por isso todo parâmetro de data em SQL cru é convertido explicitamente:
//   (${now}::timestamptz AT TIME ZONE 'UTC')  → timestamp em UTC, igual às colunas.
// Além disso o deploy fixa TimeZone=UTC no usuário do banco (defesa em dobro).
import type { Job, PrismaClient } from '@prisma/client'

export const JOB = {
  /** catálogo compartilhado do Drop System (global, sem loja) */
  CATALOG_SYNC: 'catalog.sync',
  /** liga a loja ao catálogo salvo e confere custos da conta dela */
  SUPPLIER_SYNC: 'supplier.sync',
  SUPPLIER_ORDERS: 'supplier.orders',
  /** anúncios do Mercado Livre ↔ loja (e estoque nos dois lados) */
  ML_SYNC: 'ml.sync',
  /** vendas do ML, envio automático ao fornecedor e avisos para o Financio (WhatsApp) */
  AGENT_TICK: 'agent.tick',
} as const

export const SYNC_EVERY_MIN = 30
export const ORDERS_EVERY_MIN = 15
export const ML_EVERY_MIN = 15
export const AGENT_EVERY_MIN = 3
export const STALE_LOCK_MIN = 20

/** Já passou o intervalo desde a última vez? (instantes absolutos, sem fuso). */
export function isDue(last: Date | null | undefined, now: Date, everyMinutes: number) {
  if (!last) return true
  return now.getTime() - last.getTime() >= everyMinutes * 60_000
}

/** Espera antes de tentar de novo: 1 min, 5 min, 15 min… */
export function backoffMs(attempt: number) {
  return [60_000, 5 * 60_000, 15 * 60_000][Math.min(Math.max(attempt - 1, 0), 2)]
}

export async function enqueue(prisma: PrismaClient, j: { type: string; storeId?: string | null; payload?: object; runAt?: Date; dedupeKey?: string; maxAttempts?: number }) {
  const runAt = j.runAt ?? new Date()
  if (j.dedupeKey) {
    const existing = await prisma.job.findUnique({ where: { dedupeKey: j.dedupeKey } })
    if (existing) {
      // Já na fila: só antecipa se pediram para agora.
      if (existing.status === 'PENDING' && existing.runAt > runAt) await prisma.job.update({ where: { id: existing.id }, data: { runAt } })
      return existing
    }
  }
  try {
    return await prisma.job.create({ data: { type: j.type, storeId: j.storeId ?? null, payload: j.payload, runAt, dedupeKey: j.dedupeKey, maxAttempts: j.maxAttempts ?? 3 } })
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002' && j.dedupeKey) return prisma.job.findUnique({ where: { dedupeKey: j.dedupeKey } })
    throw e
  }
}

/** Pega a próxima tarefa vencida (trava a linha: dois workers nunca pegam a mesma). */
export async function claimNext(prisma: PrismaClient, workerId: string, now = new Date()): Promise<Job | null> {
  const rows = await prisma.$queryRaw<Job[]>`
    UPDATE "Job" SET status = 'RUNNING', "lockedAt" = (${now}::timestamptz AT TIME ZONE 'UTC'), "lockedBy" = ${workerId}, attempts = attempts + 1, "updatedAt" = (${now}::timestamptz AT TIME ZONE 'UTC')
    WHERE id = (
      SELECT id FROM "Job" WHERE status = 'PENDING' AND "runAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')
      ORDER BY "runAt" ASC FOR UPDATE SKIP LOCKED LIMIT 1
    )
    RETURNING *`
  return rows[0] ?? null
}

export async function completeJob(prisma: PrismaClient, job: Job, result?: object) {
  await prisma.job.update({ where: { id: job.id }, data: { status: 'DONE', finishedAt: new Date(), dedupeKey: null, lockedAt: null, result: result ?? undefined, lastError: null } })
}

export async function failJob(prisma: PrismaClient, job: Job, error: string, now = new Date()) {
  const last = job.attempts >= job.maxAttempts
  await prisma.job.update({
    where: { id: job.id },
    data: last
      ? { status: 'FAILED', finishedAt: now, dedupeKey: null, lockedAt: null, lastError: error.slice(0, 500) }
      : { status: 'PENDING', runAt: new Date(now.getTime() + backoffMs(job.attempts)), lockedAt: null, lastError: error.slice(0, 500) },
  })
}

/** Tarefas presas em RUNNING (worker caiu no meio) voltam para a fila. */
export async function recoverStale(prisma: PrismaClient, now = new Date()) {
  const limit = new Date(now.getTime() - STALE_LOCK_MIN * 60_000)
  const r = await prisma.job.updateMany({ where: { status: 'RUNNING', lockedAt: { lt: limit } }, data: { status: 'PENDING', lockedAt: null, runAt: now } })
  await prisma.supplierConnection.updateMany({ where: { syncing: true, updatedAt: { lt: limit } }, data: { syncing: false } })
  await prisma.mlConnection.updateMany({ where: { syncing: true, updatedAt: { lt: limit } }, data: { syncing: false } })
  return r.count
}

/** Agenda as tarefas periódicas (chamado a cada minuto pelo worker). */
export async function scheduleRecurring(prisma: PrismaClient, now = new Date()) {
  let n = 0
  // Catálogo compartilhado: uma leitura do site a cada 30 min para TODAS as lojas.
  const anyConn = await prisma.supplierConnection.count({ where: { status: 'CONNECTED', autoSync: true } })
  if (anyConn) {
    const st = await prisma.supplierCatalogState.findUnique({ where: { provider: 'DROPSYSTEM' }, select: { lastSyncedAt: true } })
    if (isDue(st?.lastSyncedAt, now, SYNC_EVERY_MIN)) {
      await enqueue(prisma, { type: JOB.CATALOG_SYNC, dedupeKey: 'catalog:DROPSYSTEM', runAt: now })
      n++
    }
  }
  // Só as contas que veem custos diferentes precisam de conferência própria.
  const conns = await prisma.supplierConnection.findMany({ where: { autoSync: true, status: 'CONNECTED', accountDiffers: true, store: { status: 'ACTIVE' } }, select: { storeId: true, lastSyncAt: true } })
  for (const c of conns) {
    if (isDue(c.lastSyncAt, now, SYNC_EVERY_MIN)) {
      await enqueue(prisma, { type: JOB.SUPPLIER_SYNC, storeId: c.storeId, dedupeKey: `sync:${c.storeId}`, runAt: now })
      n++
    }
  }
  // Pedidos no fornecedor: só lojas com pedido em andamento.
  const stores = await prisma.order.groupBy({ by: ['storeId'], where: { fulfillmentStatus: { in: ['SENT_TO_SUPPLIER', 'SHIPPED'] }, supplierIdempotencyKey: { not: null } } })
  for (const s of stores) {
    const last = await prisma.job.findFirst({ where: { type: JOB.SUPPLIER_ORDERS, storeId: s.storeId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
    if (isDue(last?.createdAt, now, ORDERS_EVERY_MIN)) {
      await enqueue(prisma, { type: JOB.SUPPLIER_ORDERS, storeId: s.storeId, dedupeKey: `orders:${s.storeId}`, runAt: now })
      n++
    }
  }
  const mls = await prisma.mlConnection.findMany({ where: { autoSync: true, status: 'CONNECTED', store: { status: 'ACTIVE' } }, select: { storeId: true, lastSyncAt: true } })
  for (const c of mls) {
    if (isDue(c.lastSyncAt, now, ML_EVERY_MIN)) {
      await enqueueMlSync(prisma, c.storeId, now)
      n++
    }
  }
  // Financio / envio automático: lojas ligadas ao Financio ou com envio automático ao fornecedor.
  const agents = await prisma.store.findMany({
    where: { status: 'ACTIVE', OR: [{ agentLink: { isNot: null } }, { supplier: { autoSendOrders: true } }] },
    select: { id: true },
  })
  for (const s of agents) {
    const last = await prisma.job.findFirst({ where: { type: JOB.AGENT_TICK, storeId: s.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
    if (isDue(last?.createdAt, now, AGENT_EVERY_MIN)) {
      await enqueueAgentTick(prisma, s.id, now)
      n++
    }
  }
  return n
}

export const enqueueAgentTick = (prisma: PrismaClient, storeId: string, runAt = new Date()) => enqueue(prisma, { type: JOB.AGENT_TICK, storeId, dedupeKey: `agent:${storeId}`, runAt, maxAttempts: 1 })

export const enqueueMlSync = (prisma: PrismaClient, storeId: string, runAt = new Date()) => enqueue(prisma, { type: JOB.ML_SYNC, storeId, dedupeKey: `ml:${storeId}`, runAt })
