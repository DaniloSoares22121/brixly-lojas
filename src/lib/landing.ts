// Página de vendas (/): formato do conteúdo, valores padrão e regras (puro: servidor, painel e testes).
//
// Tudo que é comercial (preço, vídeo, depoimentos, números) começa VAZIO e só aparece quando o superadmin preenche.
// Nada de prova inventada: seção sem conteúdo não é renderizada.

import { z } from 'zod'

const text = (max: number) => z.string().trim().max(max)
const list = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item).max(max)

export const landingSchema = z.object({
  brand: text(40).default('Brixly'),
  headline: text(80).default('Vendeu. Já foi.'),
  subheadline: text(260).default('O pedido que sai no Mercado Livre ou na Shopee cai sozinho no Drop System. Você só fica sabendo pelo WhatsApp.'),
  cta: z.object({
    label: text(60).default('Quero parar de digitar pedido'),
    kind: z.enum(['whatsapp', 'link']).default('link'),
    whatsapp: text(20).default(''),
    message: text(200).default('Oi! Quero conhecer o Brixly.'),
    url: text(300).default('/cliente/entrar'),
    note: text(80).default(''),
  }).prefault({}),
  video: z.object({
    url: text(300).default(''),
    caption: text(80).default('Veja funcionando'),
  }).prefault({}),
  before: z.object({
    title: text(80).default('Hoje, cada venda vira um trabalho'),
    items: list(text(90), 10).default([
      'Abrir o pedido no Mercado Livre ou na Shopee',
      'Copiar nome, CPF e endereço do cliente',
      'Achar o produto e a variação no Drop System',
      'Colar tudo e conferir o CEP',
      'Pagar o pedido no fornecedor',
      'Voltar no marketplace e informar o envio',
    ]),
    minutesPerOrder: z.number().int().min(1).max(30).default(4),
  }).prefault({}),
  steps: list(z.object({ title: text(40), text: text(160) }), 3).default([
    { title: 'Vendeu', text: 'Entrou um pedido no Mercado Livre ou na Shopee. Você não precisa fazer nada.' },
    { title: 'Caiu no Drop System', text: 'O Brixly cria o pedido no fornecedor com os dados do cliente e o produto certo, sem você digitar.' },
    { title: 'Avisou no WhatsApp', text: 'Chega uma mensagem no seu WhatsApp com o pedido, o produto e o valor.' },
  ]),
  bonus: z.object({
    show: z.boolean().default(true),
    title: text(80).default('De brinde: sua loja própria'),
    text: text(300).default('Uma loja virtual com o seu nome, os produtos do Drop System já cadastrados e pagamento por Pix e cartão. Para vender também fora dos marketplaces.'),
  }).prefault({}),
  price: z.object({
    show: z.boolean().default(false),
    plan: text(40).default(''),
    amount: text(20).default(''),
    period: text(20).default('mês'),
    items: list(text(90), 10).default([]),
    note: text(140).default(''),
  }).prefault({}),
  stats: list(z.object({ value: text(20), label: text(60) }), 4).default([]),
  testimonials: list(z.object({ name: text(60), role: text(60), text: text(400), photoUrl: text(300) }), 6).default([]),
  faq: list(z.object({ q: text(140), a: text(600) }), 12).default([
    { q: 'Preciso entender de tecnologia?', a: 'Não. Você conecta suas contas uma vez e, a partir daí, os pedidos seguem sozinhos.' },
    { q: 'Funciona com Mercado Livre e Shopee ao mesmo tempo?', a: 'Sim. Os pedidos dos dois marketplaces vão para o mesmo lugar: o Drop System.' },
    { q: 'Preciso ter conta no Drop System?', a: 'Sim. O Brixly usa a sua conta de revendedor do Drop System para criar os pedidos.' },
    { q: 'Como chega o aviso no WhatsApp?', a: 'Cada pedido enviado ao Drop System gera uma mensagem no seu WhatsApp com o resumo da venda.' },
  ]),
  closing: z.object({
    headline: text(80).default('Volte a vender. Pare de digitar.'),
    text: text(200).default('Conecte suas contas e deixe o próximo pedido seguir sozinho.'),
  }).prefault({}),
  seo: z.object({
    title: text(70).default('Brixly: pedidos do Mercado Livre e da Shopee direto no Drop System'),
    description: text(170).default('Integre o Drop System ao Mercado Livre, à Shopee e ao WhatsApp. O pedido vai sozinho para o fornecedor e você é avisado no celular.'),
    keywords: text(400).default('drop system, dropshipping, mercado livre, shopee, integração mercado livre drop system, automação de pedidos, aviso no whatsapp'),
    ogImageUrl: text(300).default(''),
  }).prefault({}),
})

export type Landing = z.infer<typeof landingSchema>

/** Conteúdo salvo (ou nada) → conteúdo completo; o que estiver inválido volta ao padrão em vez de quebrar a página. */
export function readLanding(raw: unknown): Landing {
  const r = landingSchema.safeParse(raw ?? {})
  if (r.success) return r.data
  // salvo com um campo ruim: aproveita o que der, campo a campo
  const base = landingSchema.parse({})
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(base) as (keyof Landing)[]) {
      const one = landingSchema.shape[key].safeParse((raw as Record<string, unknown>)[key])
      if (one.success) (base as Record<string, unknown>)[key] = one.data
    }
  }
  return base
}

/** Endereço do botão principal. */
export function ctaHref(cta: Landing['cta']): string {
  if (cta.kind === 'whatsapp') {
    const phone = cta.whatsapp.replace(/\D/g, '')
    if (phone.length >= 10) return `https://wa.me/${phone.length <= 11 ? `55${phone}` : phone}${cta.message ? `?text=${encodeURIComponent(cta.message)}` : ''}`
  }
  const url = cta.url.trim()
  return /^(https?:\/\/|\/|#)/.test(url) ? url : '/cliente/entrar'
}

/** Link de vídeo (YouTube, Vimeo ou arquivo .mp4/.webm) → o que a página embute. null = sem vídeo. */
export function videoEmbed(url: string): { kind: 'iframe' | 'file'; src: string } | null {
  const u = url.trim()
  if (!u) return null
  const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/)
  if (yt) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0` }
  const vm = u.match(/vimeo\.com\/(?:video\/)?(\d+)/)
  if (vm) return { kind: 'iframe', src: `https://player.vimeo.com/video/${vm[1]}` }
  if (/^https:\/\/.+\.(mp4|webm)(\?.*)?$/i.test(u)) return { kind: 'file', src: u }
  return null
}

/** Tempo gasto por mês digitando pedidos (estimativa exibida na calculadora). */
export function monthlyHours(ordersPerDay: number, minutesPerOrder: number) {
  return Math.round((ordersPerDay * minutesPerOrder * 30) / 60)
}
