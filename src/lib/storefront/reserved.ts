// Endereços que NUNCA podem ser o nome (slug) de uma loja. A loja mora em {slug}.brixly.com.br (Worker do Brixly
// Sites) e também em lojas.brixly.com.br/{slug}; por isso valem as duas listas:
//  - subdomínios reservados do Worker (cópia de RESERVADOS em brixly-cf-sites/worker.js — produtos e serviços da Brixly);
//  - rotas do próprio app em lojas.brixly.com.br/<algo> e nomes que podem virar rota.
// Puro (usado no middleware, na criação de loja e nos testes).

/** Mesma regra de formato do construtor do Brixly Sites: 3–40, letras minúsculas, números e hífen no meio. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

/** Cópia de RESERVADOS do brixly-cf-sites/worker.js (subdomínios que não são sites/lojas de cliente). */
export const WORKER_RESERVED = [
  'lojas', 'www', 'lp', 'preview', 'api', 'admin', 'app', 'apps', 'mail', 'smtp', 'imap', 'pop', 'ftp', 'ns1', 'ns2', 'cdn', 'static',
  'assets', 'status', 'dev', 'staging', 'painel', 'dashboard', 'suporte', 'ajuda', 'blog', 'docs', 'brixly', 'sales', 'vendas', 'construtor',
  'claude-ponte', 'videos', 'enviosms', 'quiz', 'dama', 'damas', 'epaymob', 'ensaio', 'atendeai', 'apuracao', 'ferias', 'meucardapio',
  'demandasj7', 'iapentesting', 'basemoney', 'pay', 'partner', 'wl', 'financeirodev', 'emdia', 'emdia2', 'emdia3', 'kiip-mcp', 'joaodebarro',
  'creator', 'creator-preview',
]

/** Rotas do app (lojas.brixly.com.br/<rota>) e nomes que podem virar rota. */
export const APP_RESERVED = [
  'admin', 'painel', 'cliente', 'entrar', 'primeiro-acesso', 'api', 'media', '_next', 'icon', 'favicon', 'robots', 'sitemap',
  'sair', 'login', 'logout', 'cadastro', 'cadastrar', 'conta', 'minha-conta', 'senha', 'recuperar-senha', 'suporte', 'ajuda',
  'static', 'public', 'assets', 'app', 'www', 'mail', 'cdn', 'status', 'health', 'manifest', 'opengraph-image', 'twitter-image',
  'apple-icon', 'apple-touch-icon', 'termos', 'privacidade', 'politica-de-privacidade', 'contato', 'blog', 'brixly', 'lojas', 'loja',
  'carrinho', 'checkout', 'pedido', 'pedidos', 'produto', 'produtos', 'webhook', 'webhooks', 'pagamentos', 'dominio', 'dominios',
  'novidades', 'precos', 'planos', 'interno',
]

export const RESERVED_SLUGS: ReadonlySet<string> = new Set([...WORKER_RESERVED, ...APP_RESERVED])

/** true se o slug colide com uma rota do sistema ou um subdomínio reservado. */
export function isReservedSlug(slug: string): boolean {
  const s = (slug || '').trim().toLowerCase()
  return RESERVED_SLUGS.has(s) || s.startsWith('_') || s.startsWith('.well-known')
}

/** Primeiro trecho do caminho é de uma loja? (o middleware usa para manter a vitrine sempre clara e pública) */
export function isStorefrontPath(pathname: string): boolean {
  const first = pathname.split('/')[1] || ''
  if (!first || first.includes('.') || !/^[a-z0-9-]+$/i.test(first)) return false
  return !isReservedSlug(first)
}

/** Cabeçalho interno posto pelo middleware: "loja" quando a página é da vitrine (o layout raiz não aplica o tema do painel). */
export const AREA_HEADER = 'x-bl-area'
/** Cabeçalho interno com a base dos links da vitrine: "sub" (servida em {slug}.brixly.com.br) ou "/{slug}" (lojas.brixly.com.br/{slug}). */
export const BASE_HEADER = 'x-loja-base'
export const BASE_SUBDOMAIN = 'sub'
/** Cabeçalho que o Worker do Brixly Sites manda ao repassar {slug}.brixly.com.br para o app. */
export const WORKER_SLUG_HEADER = 'x-brixly-loja'

export type StorefrontRoute =
  | { kind: 'pass'; area: 'app' }
  | { kind: 'store'; base: string }
  | { kind: 'rewrite'; to: string; base: '' }
  | { kind: 'redirect'; to: string }

/**
 * Decide o que o middleware faz com uma página (puro, testável):
 *  - veio pelo Worker ({slug}.brixly.com.br, header x-brixly-loja): reescreve /caminho → /{slug}/caminho, links sem o slug;
 *    se o caminho já começa com /{slug} (link antigo), redireciona para o caminho sem ele.
 *  - lojas.brixly.com.br/{slug}/…: vitrine com links "/{slug}/…".
 *  - resto (painel, admin, entrar…): app normal.
 */
export function routeStorefront(pathname: string, workerSlug: string | null | undefined): StorefrontRoute {
  const sub = (workerSlug || '').trim().toLowerCase()
  if (sub && SLUG_RE.test(sub) && !isReservedSlug(sub)) {
    if (pathname === `/${sub}` || pathname.startsWith(`/${sub}/`)) return { kind: 'redirect', to: pathname.slice(sub.length + 1) || '/' }
    return { kind: 'rewrite', to: `/${sub}${pathname === '/' ? '' : pathname}`, base: '' }
  }
  if (isStorefrontPath(pathname)) return { kind: 'store', base: `/${pathname.split('/')[1]}` }
  return { kind: 'pass', area: 'app' }
}
