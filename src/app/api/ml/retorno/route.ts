// Volta do Mercado Livre depois que o lojista autoriza: troca o código pelos tokens e começa a importar.
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { encrypt, safeEqual } from '@/lib/crypto'
import { enqueueMlSync } from '@/lib/jobs'
import { exchangeCode, MlClient, MlError } from '@/lib/mercadolivre/client'
import { PENDING_COOKIE, readPending } from '@/lib/mercadolivre/oauth-cookie'
import { handOverTokens, reservedTokenFile } from '@/lib/mercadolivre/reserved'
import { publicOrigin } from '@/lib/request'
import { panelContext } from '@/lib/store-context'

export const dynamic = 'force-dynamic'

type Outcome = 'ok' | 'cancelado' | 'expirou' | 'outra-loja' | 'colaborador' | 'reservada' | 'erro'

export async function GET(req: Request) {
  const back = async (r: Outcome) => {
    const res = NextResponse.redirect(`${await publicOrigin()}/painel/configuracoes/mercado-livre?ml=${r}`, 303)
    res.cookies.set(PENDING_COOKIE.name, '', { path: PENDING_COOKIE.path, maxAge: 0 })
    return res
  }
  // Sem sessão do painel, panelContext manda para o login.
  const ctx = await panelContext()
  const q = new URL(req.url).searchParams
  const pending = await readPending()
  const state = q.get('state') || '', code = q.get('code') || ''
  if (!pending || !state || !safeEqual(state, pending.state)) return back('expirou')
  if (q.get('error') || !code) return back('cancelado')
  // A loja do pedido tem que continuar sendo de quem está logado.
  const store = ctx.stores.find((s) => s.id === pending.storeId)
  if (!store) return back('expirou')

  try {
    const t = await exchangeCode(code, pending.verifier, pending.redirectUri)
    const me = await new MlClient(async () => t.accessToken).me()
    // Conta que outro sistema nosso usa com este app: não liga aqui e devolve os tokens novos para ele (os dele caíram).
    const reserved = reservedTokenFile(String(me.id))
    if (reserved) {
      try { handOverTokens(reserved, String(me.id), t) } catch (err) { console.error('[mercado livre] conta reservada: tokens não gravados:', (err as Error).message) }
      await audit({ actor: ctx.actor, action: 'ml.connect.reserved', targetType: 'store', targetId: store.id, summary: `Tentou conectar a conta do Mercado Livre ${me.nickname ?? me.id}, que é usada pelo Financio` })
      return back('reservada')
    }
    const data = {
      mlUserId: String(me.id), nickname: me.nickname ?? null, accessTokenEnc: encrypt(t.accessToken), refreshTokenEnc: encrypt(t.refreshToken), expiresAt: t.expiresAt,
      status: 'CONNECTED' as const, lastSyncError: null, lastSyncAt: null,
    }
    await prisma.mlConnection.upsert({ where: { storeId: store.id }, create: { storeId: store.id, ...data }, update: data })
    await audit({ actor: ctx.actor, action: 'ml.connect', targetType: 'store', targetId: store.id, summary: `Conectou o Mercado Livre (${me.nickname ?? me.id}) na loja ${store.name}` })
    await enqueueMlSync(prisma, store.id)
    return back('ok')
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return back('outra-loja')
    console.error('[mercado livre] retorno:', (e as Error).message)
    return back(e instanceof MlError && /colaborador/.test(e.message) ? 'colaborador' : 'erro')
  }
}
