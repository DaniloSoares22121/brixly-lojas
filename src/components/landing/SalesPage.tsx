// Página de vendas (/). Conteúdo vem do superadmin (lib/landing.ts); o que não foi preenchido não aparece.
import './landing.css'
import JsonLd from '@/components/loja/JsonLd'
import { IconWhatsapp } from '@/components/icons'
import { ctaHref, videoEmbed, type Landing } from '@/lib/landing'
import { body, display, mono } from './fonts'
import Feed from './Feed'
import HoursCalc from './HoursCalc'

const Seta = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
const Quadrado = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden><rect x="2" y="2" width="12" height="12" rx="1.5" /></svg>
)
const Marcado = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2" y="2" width="12" height="12" rx="1.5" strokeWidth={1.6} /><path d="M4.8 8.3l2.2 2.2 4.4-4.8" /></svg>
)
const Mais = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
)

/** "Vendeu. Já foi." → "Vendeu. <em>Já foi.</em>": a última frase do título sai em vermelho. */
function Titulo({ text }: { text: string }) {
  const m = text.match(/^(.*[.!?])\s+(\S.*)$/)
  if (!m) return <>{text}</>
  return <>{m[1]} <em>{m[2]}</em></>
}

function Cta({ l, className = '' }: { l: Landing; className?: string }) {
  const href = ctaHref(l.cta)
  const external = /^https?:/.test(href)
  return (
    <a href={href} className={`bv-cta ${className}`} {...(external ? { target: '_blank', rel: 'noopener' } : {})}>
      {l.cta.kind === 'whatsapp' && href.includes('wa.me') ? <IconWhatsapp /> : null}
      {l.cta.label}
      <Seta />
    </a>
  )
}

export default function SalesPage({ l, origin }: { l: Landing; origin: string }) {
  const video = videoEmbed(l.video.url)
  const price = l.price.show && l.price.amount ? l.price : null
  const stats = l.stats.filter((s) => s.value && s.label)
  const deps = l.testimonials.filter((t) => t.name && t.text)
  const faq = l.faq.filter((f) => f.q && f.a)
  const [s1, s2, s3] = l.steps

  const ld: object[] = [
    {
      '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: l.brand, url: `${origin}/`,
      applicationCategory: 'BusinessApplication', operatingSystem: 'Web', description: l.seo.description,
      ...(price ? { offers: { '@type': 'Offer', price: price.amount.replace(/\./g, '').replace(',', '.'), priceCurrency: 'BRL' } } : {}),
    },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: l.brand, url: `${origin}/`, inLanguage: 'pt-BR' },
  ]
  if (faq.length) ld.push({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  })

  return (
    <div className={`bv ${display.variable} ${body.variable} ${mono.variable}`}>
      <JsonLd data={ld} />
      <Feed />

      <header className="bv-top">
        <div className="bv-wrap bv-top-in">
          <a href="/" className="bv-marca" aria-label={`${l.brand}, início`}><i aria-hidden />{l.brand}</a>
          <nav aria-label="Principal">
            <a href="#como-funciona" className="bv-esconde">Como funciona</a>
            {price && <a href="#preco" className="bv-esconde">Preço</a>}
            <a href="/cliente/entrar" className="bv-top-cta">Já sou cliente</a>
          </nav>
        </div>
      </header>

      <main>
        {/* Herói: o pedido se imprime sozinho */}
        <section className="bv-hero" aria-labelledby="bv-titulo">
          <div className="bv-wrap bv-hero-in">
            <div>
              <h1 id="bv-titulo" className="bv-display bv-h1"><Titulo text={l.headline} /></h1>
              <p className="bv-lead">{l.subheadline}</p>
              <div className="bv-hero-cta">
                <Cta l={l} />
                {l.cta.note && <p className="bv-cta-note">{l.cta.note}</p>}
              </div>
              <div className="bv-canais" aria-label="Funciona com">
                <span>Mercado Livre</span><span>Shopee</span><span>Drop System</span><span>WhatsApp</span>
              </div>
            </div>

            <div className="bv-impressora" aria-label="Exemplo de pedido saindo sozinho">
              <div className="bv-tampa">
                <span className="bv-tampa-luz bv-mono"><i aria-hidden />CONECTADO</span>
                <span className="bv-tampa-luz bv-mono">{l.brand.toUpperCase()}</span>
                <span className="bv-fenda" aria-hidden />
              </div>
              <div className="bv-saida">
                <div className="papel cupom bv-mono">
                  <span className="exemplo">Exemplo</span>
                  <p className="cab">NOVO PEDIDO</p>
                  <p className="c fraco">HOJE · 14:02:31</p>
                  <hr />
                  <p className="l"><span>MERCADO LIVRE</span><span>#2000-48213</span></p>
                  <p className="l"><span>1x CAMISETA OVERSIZED</span><span>P · PRETA</span></p>
                  <p className="l fraco"><span>CLIENTE ANA P.</span><span>SÃO PAULO/SP</span></p>
                  <p className="l forte"><span>TOTAL</span><span>R$ 79,90</span></p>
                  <hr />
                  <p className="l"><span>14:02:32 DROP SYSTEM</span><span className="verm">ENVIADO</span></p>
                  <p className="l"><span>14:02:33 WHATSAPP</span><span className="verm">AVISADO</span></p>
                  <hr />
                  <p className="l"><span>VOCÊ DIGITOU</span><span className="forte">0 LETRAS</span></p>
                  <span className="carimbo" aria-hidden>FEITO</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {video && (
          <section className="bv-sec" style={{ paddingTop: 0 }} aria-label="Vídeo">
            <div className="bv-wrap bv-video">
              <div className="bv-video-quadro" data-feed>
                {video.kind === 'iframe'
                  ? <iframe src={video.src} title={l.video.caption || 'Vídeo'} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                  : <video src={video.src} controls preload="metadata" playsInline />}
                <p className="bv-video-leg bv-mono"><span>{(l.video.caption || 'Vídeo').toUpperCase()}</span><span>▶</span></p>
              </div>
            </div>
          </section>
        )}

        {/* Antes × depois: o cupom comprido do trabalho manual contra o cupom curto */}
        <section className="bv-sec" aria-labelledby="bv-antes">
          <div className="bv-wrap">
            <h2 id="bv-antes" className="bv-display bv-h2 bv-sec-titulo">{l.before.title}</h2>
            <div className="bv-ad">
              <div className="bv-ad-col">
                <h3 className="bv-display bv-h3">Do jeito de hoje: <span>{l.before.items.length} passos</span> por pedido</h3>
                <div className="papel cupom bv-mono" data-feed>
                  {l.before.items.map((it, i) => (
                    <p key={i} className="passo"><Quadrado /><span className="t">{it}</span><span className="fraco">À MÃO</span></p>
                  ))}
                  <p className="bv-ad-total"><span>REPETIR A CADA VENDA</span><span>{l.before.minutesPerOrder} MIN</span></p>
                </div>
              </div>
              <div className="bv-ad-col">
                <h3 className="bv-display bv-h3">Com o {l.brand}: <span>1 passo</span></h3>
                <div className="papel cupom cupom-curto bv-mono" data-feed>
                  <p className="passo"><Marcado /><span className="t forte">Vender</span><span className="verm">VOCÊ</span></p>
                  <p className="passo"><Marcado /><span className="t fraco">Todo o resto</span><span className="fraco">SOZINHO</span></p>
                  <p className="bv-ad-total"><span>TEMPO SEU POR PEDIDO</span><span>0 MIN</span></p>
                </div>
              </div>
            </div>
            <HoursCalc minutesPerOrder={l.before.minutesPerOrder} />
          </div>
        </section>

        {/* Como funciona: três estações em ordem, cada uma com a tela do que acontece */}
        <section className="bv-sec" id="como-funciona" aria-labelledby="bv-como">
          <div className="bv-wrap">
            <h2 id="bv-como" className="bv-display bv-h2 bv-sec-titulo">Como funciona</h2>
            <p className="bv-sec-sub">Três coisas acontecem em segundos, sem você abrir nada.</p>
            <ol className="bv-estacoes">
              {s1 && (
                <li className="papel bv-est" data-feed>
                  <span className="bv-est-n" aria-hidden>1</span>
                  <h3>{s1.title}</h3>
                  <p>{s1.text}</p>
                  <div className="tela tela-mkt" aria-label="Exemplo: pedido no marketplace">
                    <p className="linha"><span className="tag">Mercado Livre</span><span className="tag sh">Shopee</span></p>
                    <p style={{ marginTop: '.5rem', fontWeight: 600 }}>Você vendeu: Camiseta Oversized</p>
                    <p className="linha fraco"><span>Pedido #2000-48213</span><span>R$ 79,90</span></p>
                  </div>
                  <span className="bv-est-hora bv-mono">14:02:31</span>
                </li>
              )}
              {s2 && (
                <li className="papel bv-est" data-feed>
                  <span className="bv-est-n" aria-hidden>2</span>
                  <h3>{s2.title}</h3>
                  <p>{s2.text}</p>
                  <div className="tela tela-ds bv-mono" aria-label="Exemplo: pedido criado no Drop System">
                    <p className="linha"><span>DROP SYSTEM</span><span className="ok">● CRIADO</span></p>
                    <p className="fraco" style={{ marginTop: '.4rem' }}>Camiseta Oversized · P · Preta</p>
                    <p className="fraco">Entrega: Ana P. · São Paulo/SP</p>
                  </div>
                  <span className="bv-est-hora bv-mono">14:02:32</span>
                </li>
              )}
              {s3 && (
                <li className="papel bv-est" data-feed>
                  <span className="bv-est-n" aria-hidden>3</span>
                  <h3>{s3.title}</h3>
                  <p>{s3.text}</p>
                  <div className="tela tela-zap" aria-label="Exemplo: aviso no WhatsApp">
                    <p className="de"><IconWhatsapp />{l.brand}</p>
                    <p style={{ marginTop: '.35rem' }}>Pedido #2000-48213 já está no Drop System. Camiseta Oversized, R$ 79,90.</p>
                    <p className="fraco" style={{ textAlign: 'right', fontSize: '.72rem' }}>14:02</p>
                  </div>
                  <span className="bv-est-hora bv-mono">14:02:33</span>
                </li>
              )}
            </ol>
            <div style={{ marginTop: '3rem' }}><Cta l={l} /></div>
          </div>
        </section>

        {l.bonus.show && (
          <section className="bv-sec" aria-labelledby="bv-bonus">
            <div className="bv-wrap bv-bonus">
              <div>
                <h2 id="bv-bonus" className="bv-display bv-h2 bv-sec-titulo">{l.bonus.title}</h2>
                <p className="bv-sec-sub">{l.bonus.text}</p>
              </div>
              <div className="papel bv-endereco" data-feed>
                <p className="barra bv-mono"><i aria-hidden />sualoja.brixly.com.br</p>
                <ul>
                  <li><Marcado />Produtos do Drop System já cadastrados</li>
                  <li><Marcado />Pagamento por Pix e cartão</li>
                  <li><Marcado />Pedido também vai sozinho ao fornecedor</li>
                </ul>
              </div>
            </div>
          </section>
        )}

        {(stats.length > 0 || deps.length > 0) && (
          <section className="bv-sec" aria-labelledby="bv-quem">
            <div className="bv-wrap">
              <h2 id="bv-quem" className="bv-display bv-h2 bv-sec-titulo">Quem já usa</h2>
              {stats.length > 0 && (
                <div className="bv-nums">
                  {stats.map((s, i) => <p key={i} className="bv-num"><b>{s.value}</b><span>{s.label}</span></p>)}
                </div>
              )}
              {deps.length > 0 && (
                <div className="bv-deps">
                  {deps.map((d, i) => (
                    <figure key={i} className="papel bv-dep" data-feed>
                      <blockquote>{d.text}</blockquote>
                      <figcaption>
                        {d.photoUrl && /^https:\/\//.test(d.photoUrl) && <img src={d.photoUrl} alt="" loading="lazy" />}
                        <span><b>{d.name}</b>{d.role}</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {price && (
          <section className="bv-sec" id="preco" aria-labelledby="bv-preco">
            <div className="bv-wrap bv-preco">
              <div>
                <h2 id="bv-preco" className="bv-display bv-h2 bv-sec-titulo">Quanto custa</h2>
                <p className="bv-sec-sub">Menos que as horas que você gasta digitando pedido.</p>
              </div>
              <div className="papel cupom cupom-preco bv-mono" data-feed>
                <p className="cab">{(price.plan || l.brand).toUpperCase()}</p>
                <hr />
                {price.items.map((it, i) => <p key={i} className="l"><span>{it}</span><span className="fraco">INCLUSO</span></p>)}
                {price.items.length > 0 && <hr />}
                <div className="total"><span className="forte">TOTAL</span><span><b>R$ {price.amount}</b> <small>/{price.period}</small></span></div>
                {price.note && <p className="fraco" style={{ marginTop: '.6rem' }}>{price.note}</p>}
                <Cta l={l} />
              </div>
            </div>
          </section>
        )}

        {faq.length > 0 && (
          <section className="bv-sec" aria-labelledby="bv-faq">
            <div className="bv-wrap">
              <h2 id="bv-faq" className="bv-display bv-h2 bv-sec-titulo">Perguntas</h2>
              <div className="bv-faq">
                {faq.map((f, i) => (
                  <details key={i}>
                    <summary>{f.q}<Mais /></summary>
                    <p>{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="bv-sec bv-fim" aria-labelledby="bv-fim">
          <div className="bv-wrap">
            <h2 id="bv-fim" className="bv-display bv-h2 bv-sec-titulo">{l.closing.headline}</h2>
            <p className="bv-sec-sub">{l.closing.text}</p>
            <Cta l={l} />
            {l.cta.note && <p className="bv-cta-note">{l.cta.note}</p>}
          </div>
        </section>
      </main>

      <footer className="bv-rodape">
        <div className="bv-wrap bv-rodape-in">
          <span>© {new Date().getFullYear()} {l.brand}</span>
          <span><a href="/cliente/entrar">Entrar no painel</a></span>
        </div>
      </footer>
    </div>
  )
}
