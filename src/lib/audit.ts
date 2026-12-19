import 'server-only'
import type { Prisma } from '@prisma/client'
import { prisma } from './db'
import { clientIp } from './request'

export async function audit(entry: {
  actor: { type: 'SUPERADMIN' | 'CLIENT' | 'SYSTEM'; id?: string | null; name?: string | null }
  action: string
  summary: string
  targetType?: string
  targetId?: string
  meta?: Prisma.InputJsonValue
  ip?: string | null
}) {
  let ip = entry.ip
  if (ip === undefined) {
    try {
      ip = await clientIp()
    } catch {
      ip = null
    }
  }
  await prisma.auditLog.create({
    data: {
      actorType: entry.actor.type,
      actorId: entry.actor.id ?? null,
      actorName: entry.actor.name ?? null,
      action: entry.action,
      summary: entry.summary,
      targetType: entry.targetType,
      targetId: entry.targetId,
      meta: entry.meta,
      ip,
    },
  })
}
