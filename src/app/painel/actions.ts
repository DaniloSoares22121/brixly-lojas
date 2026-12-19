'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { panelContext } from '@/lib/store-context'
import { STORE_COOKIE, ownsStore } from '@/lib/scope'

/** Troca a loja atual. O id vem do navegador: só vale se a loja for do cliente logado. */
export async function switchStoreAction(storeId: string) {
  const id = z.string().min(1).max(40).parse(storeId)
  const { viewer, stores } = await panelContext()
  if (!ownsStore(stores, viewer.client.id, id)) return { ok: false, message: 'Loja não encontrada.' }
  ;(await cookies()).set(STORE_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 365 * 86400 })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Loja trocada.' }
}
