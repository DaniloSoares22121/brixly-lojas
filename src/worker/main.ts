// Worker de tarefas em segundo plano (pm2: brixly-lojas-worker).
// Compilado por "npm run build:worker" para dist/worker.js e iniciado com: node --conditions=react-server dist/worker.js
//   - a cada 5 s: pega e roda a próxima tarefa vencida da fila (tabela Job)
//   - a cada 60 s: agenda as periódicas (catálogo do fornecedor a cada 30 min, pedidos no fornecedor e Mercado Livre a cada 15 min)
import { hostname } from 'node:os'
import { PrismaClient, type Job } from '@prisma/client'
import { claimNext, completeJob, failJob, JOB, recoverStale, scheduleRecurring } from '../lib/jobs'
import { syncSharedCatalog } from '../lib/dropsystem/catalog'
import { syncStoreSupplier } from '../lib/dropsystem/store-sync'
import { refreshSupplierOrders } from '../lib/dropsystem/orders'
import { syncMercadoLivre } from '../lib/mercadolivre/sync'
import { agentTick } from '../lib/agent/tick'
import { pruneAgentEvents } from '../lib/agent/events'
import { JOB_STORE_WORKER, syncWorkerSlug } from '../lib/storefront/worker-sync'

// O pm2 roda na pasta do app: carrega o .env (DATABASE_URL, ENCRYPTION_KEY, MEDIA_DIR…) como o Next faz.
try {
  process.loadEnvFile('.env')
} catch {
  // sem .env (desenvolvimento com variáveis já no ambiente)
}

const prisma = new PrismaClient()
const workerId = `${hostname()}:${process.pid}`
let stopping = false

function log(...a: unknown[]) {
  console.log(new Date().toISOString(), '[worker]', ...a)
}

async function run(job: Job) {
  if (job.type === JOB.CATALOG_SYNC) {
    const r = await syncSharedCatalog(prisma)
    if (r.created || r.removed || r.updated || r.restored) {
      await prisma.auditLog.create({ data: { actorType: 'SYSTEM', actorName: 'Catálogo', action: 'catalog.sync', summary: `Catálogo do Drop System: ${r.created} novos, ${r.updated} alterados, ${r.removed} removidos, ${r.restored} de volta (${r.total} no total)`, meta: { ...r } } })
    }
    return r
  }
  // Avisar o Worker do Brixly Sites ({slug}.brixly.com.br): o estado certo vem do banco na hora.
  if (job.type === JOB_STORE_WORKER) {
    const slug = String((job.payload as { slug?: string } | null)?.slug || '')
    const r = await syncWorkerSlug(prisma, slug)
    if (r.result === 'skipped') throw new Error('CF_SITES_URL/CF_SITES_KEY ausentes')
    return r
  }
  if (!job.storeId) throw new Error('tarefa sem loja')
  switch (job.type) {
    case JOB.SUPPLIER_SYNC:
      return syncStoreSupplier(prisma, job.storeId)
    case JOB.SUPPLIER_ORDERS:
      return refreshSupplierOrders(prisma, job.storeId)
    case JOB.ML_SYNC:
      return syncMercadoLivre(prisma, job.storeId)
    case JOB.AGENT_TICK:
      return agentTick(prisma, job.storeId)
    default:
      throw new Error(`tipo desconhecido: ${job.type}`)
  }
}

async function tick() {
  const job = await claimNext(prisma, workerId)
  if (!job) return false
  const t = Date.now()
  try {
    const result = await run(job)
    await completeJob(prisma, job, result as object)
    log(`ok ${job.type} ${job.storeId} em ${Date.now() - t} ms`)
  } catch (e) {
    await failJob(prisma, job, (e as Error).message || String(e))
    log(`falhou ${job.type} ${job.storeId}: ${(e as Error).message}`)
  }
  return true
}

async function main() {
  log('iniciado', workerId)
  let lastSchedule = 0
  while (!stopping) {
    try {
      if (Date.now() - lastSchedule > 60_000) {
        lastSchedule = Date.now()
        const rec = await recoverStale(prisma)
        if (rec) log(`${rec} tarefa(s) presa(s) voltaram para a fila`)
        await scheduleRecurring(prisma)
        if (new Date().getUTCMinutes() === 7) await pruneAgentEvents(prisma).catch(() => null)
      }
      const worked = await tick()
      if (!worked) await new Promise((r) => setTimeout(r, 5000))
    } catch (e) {
      log('erro no laço:', (e as Error).message)
      await new Promise((r) => setTimeout(r, 10_000))
    }
  }
  await prisma.$disconnect()
  log('parado')
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stopping = true })
main()
