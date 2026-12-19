'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CopyButton, useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCart, IconCheck, IconChevronDown, IconExternal, IconImage, IconSearch, IconTrash, IconUpload } from '@/components/icons'
import { formatCents, maskMoneyInput, maskPhone } from '@/lib/format'
import { CARD_SHAPES, CORNERS, FONTS, lookVars, lookWarnings, normalizeHex, PALETTES, type LogoSlot } from '@/lib/storefront/appearance'
import { removeLogoAction, saveStoreLookAction } from './actions'
import BannerManager, { type BannerRow } from './BannerManager'

type StoreLook = {
  name: string; url: string; logoUrl: string | null; logoLightUrl: string | null; faviconUrl: string | null; shareImageUrl: string | null
  brandColor: string; accentColor: string; bgColor: string; cornerStyle: string; cardShape: string; fontFamily: string
  tagline: string | null; announcement: string | null; whatsapp: string | null; instagram: string | null; manualShippingCents: number
}
type Sample = { title: string; priceCents: number; compareAtCents: number | null; image: string | null }

function Err({ msg }: { msg?: string }) {
  return msg ? <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{msg}</span> : null
}

function ColorField({ label, hint, value, onChange, error }: { label: string; hint: string; value: string; onChange: (v: string) => void; error?: string }) {
  const [text, setText] = useState(value)
  const shown = normalizeHex(text) === value ? text : value
  return (
    <div>
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <p className="mb-1.5 text-xs text-slate-500">{hint}</p>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => { onChange(e.target.value); setText(e.target.value) }} aria-label={`${label}: escolher`} className="size-10 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0" />
        <input value={shown} onChange={(e) => { setText(e.target.value); const h = normalizeHex(e.target.value); if (h) onChange(h) }} maxLength={7} aria-label={`${label}: código`} className={`${inputBase} font-mono uppercase`} />
      </div>
      <Err msg={error} />
    </div>
  )
}

/** Mini-vitrine com as escolhas (antes de salvar). Cores fixas por estilo inline: não muda com o tema escuro do painel. */
function Preview({ s, sample, logo, logoLight }: { s: { brandColor: string; accentColor: string; bgColor: string; cornerStyle: string; cardShape: string; fontFamily: string; tagline: string; announcement: string; name: string }; sample: Sample[]; logo: string | null; logoLight: string | null }) {
  const v = lookVars(s)
  const font = s.fontFamily === 'inter' ? 'var(--font-inter), sans-serif' : `"${FONTS[s.fontFamily as keyof typeof FONTS]}", var(--font-inter), sans-serif`
  const items = sample.length ? sample : [0, 1, 2, 3].map((i) => ({ title: `Produto de exemplo ${i + 1}`, priceCents: 5990 + i * 1000, compareAtCents: i === 0 ? 7990 : null, image: null }))
  return (
    <div className="overflow-hidden rounded-xl ring-1 ring-slate-200" style={{ background: v['--fundo'], color: '#111827', fontFamily: font }} aria-label="Prévia da loja">
      {s.announcement && <p style={{ background: '#111827', color: '#fff' }} className="px-3 py-1 text-center text-[10px] font-medium">{s.announcement}</p>}
      <div style={{ background: v['--loja'], color: v['--loja-fg'] }} className="flex items-center gap-2 px-3 py-2.5">
        {logoLight ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoLight} alt="" className="h-6 w-auto max-w-20 object-contain" />
        ) : logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <span style={{ background: '#fff', borderRadius: v['--raio-sm'] }} className="px-1.5 py-1"><img src={logo} alt="" className="h-5 w-auto max-w-16 object-contain" /></span>
        ) : <span className="text-sm font-black">{s.name[0]}</span>}
        <span className="truncate text-xs font-extrabold">{s.name}</span>
        <span style={{ background: '#fff', color: '#6b7280', borderRadius: v['--raio-sm'] }} className="ml-auto hidden flex-1 items-center justify-between px-2 py-1 text-[10px] sm:flex">O que você procura? <IconSearch className="size-3" /></span>
        <IconCart className="size-4 shrink-0" />
      </div>
      <div style={{ background: '#fff', borderBottom: '1px solid #e5e7eb' }} className="flex gap-3 px-3 py-1.5 text-[10px] font-semibold text-gray-700"><span>☰ Todas as categorias</span><span>Novidades</span><span>Ofertas</span></div>
      <div className="p-3">
        <div style={{ background: v['--loja'], color: v['--loja-fg'], borderRadius: v['--raio'] }} className="px-4 py-5">
          <p className="text-[9px] font-bold uppercase tracking-widest opacity-80">Ofertas da semana</p>
          <p className="mt-1 text-base font-black leading-tight">{s.tagline || `Bem-vindo à ${s.name}`}</p>
          <span style={{ background: '#fff', color: '#111827', borderRadius: v['--raio-sm'] }} className="mt-2 inline-block px-3 py-1 text-[10px] font-bold">Ver produtos</span>
        </div>
        <p className="mt-3 text-xs font-extrabold">Ofertas</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {items.map((p, i) => {
            const off = p.compareAtCents && p.compareAtCents > p.priceCents ? Math.round((1 - p.priceCents / p.compareAtCents) * 100) : 0
            return (
              <div key={i} style={{ background: '#fff', borderRadius: v['--raio'], border: '1px solid #e5e7eb' }} className="flex flex-col p-1.5">
                <div style={{ aspectRatio: v['--card-ratio'], borderRadius: v['--raio-sm'], background: '#fff' }} className="relative grid place-items-center overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.image ? <img src={p.image} alt="" className="size-full object-contain" /> : <IconImage className="size-6 text-gray-300" />}
                  {off > 0 && <span style={{ background: v['--destaque'], color: v['--destaque-fg'] }} className="absolute left-0 top-0 px-1 py-0.5 text-[8px] font-bold">-{off}%</span>}
                </div>
                <p className="mt-1 line-clamp-2 text-[9px] leading-tight text-gray-700">{p.title}</p>
                <p style={{ color: off ? v['--destaque-ink'] : '#111827' }} className="mt-0.5 text-[11px] font-extrabold">{formatCents(p.priceCents)}</p>
                <span style={{ background: v['--loja'], color: v['--loja-fg'], borderRadius: v['--raio-sm'] }} className="mt-1 block py-0.5 text-center text-[9px] font-bold">Adicionar</span>
              </div>
            )
          })}
        </div>
        <span style={{ background: v['--destaque'], color: v['--destaque-fg'], borderRadius: v['--raio-sm'] }} className="mt-3 block py-1.5 text-center text-[10px] font-extrabold uppercase">Comprar agora</span>
      </div>
    </div>
  )
}

const SLOTS: { slot: LogoSlot; title: string; hint: string; key: 'logoUrl' | 'logoLightUrl' | 'faviconUrl' | 'shareImageUrl'; dark?: boolean }[] = [
  { slot: 'principal', title: 'Logo', hint: 'PNG, JPG, WebP ou SVG. Ideal: fundo transparente, 600 px de largura ou mais.', key: 'logoUrl' },
  { slot: 'clara', title: 'Logo na versão clara (opcional)', hint: 'Branca/clara, para ficar direto sobre a cor principal. Sem ela, a logo normal aparece num fundo branco.', key: 'logoLightUrl', dark: true },
  { slot: 'favicon', title: 'Ícone da aba (opcional)', hint: 'Aparece na aba do navegador. Sem ele, usamos a logo. Ideal: quadrado.', key: 'faviconUrl' },
  { slot: 'compartilhar', title: 'Imagem de compartilhamento (opcional)', hint: 'Aparece quando o link é mandado no WhatsApp. Sem ela, usamos a logo. Ideal: 1200x630 px.', key: 'shareImageUrl' },
]

export default function StoreLookView({ store, banners, products, categories, sample }: { store: StoreLook; banners: BannerRow[]; products: { title: string; path: string }[]; categories: { name: string; slug: string }[]; sample: Sample[] }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [brandColor, setBrand] = useState(store.brandColor)
  const [accentColor, setAccent] = useState(store.accentColor)
  const [bgColor, setBg] = useState(store.bgColor)
  const [cornerStyle, setCorner] = useState(store.cornerStyle)
  const [cardShape, setShape] = useState(store.cardShape)
  const [fontFamily, setFont] = useState(store.fontFamily)
  const [tagline, setTagline] = useState(store.tagline || '')
  const [announcement, setAnnouncement] = useState(store.announcement || '')
  const [wa, setWa] = useState(store.whatsapp ? maskPhone(store.whatsapp) : '')
  const [ship, setShip] = useState(store.manualShippingCents ? maskMoneyInput(String(store.manualShippingCents)) : '')
  const [imgs, setImgs] = useState({ logoUrl: store.logoUrl, logoLightUrl: store.logoLightUrl, faviconUrl: store.faviconUrl, shareImageUrl: store.shareImageUrl })
  const [warn, setWarn] = useState<Partial<Record<LogoSlot, string>>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [paletteKey, setPaletteKey] = useState(0)
  const files = useRef<Partial<Record<LogoSlot, HTMLInputElement | null>>>({})

  const warnings = useMemo(() => lookWarnings({ brandColor, accentColor, bgColor }), [brandColor, accentColor, bgColor])
  const look = { brandColor, accentColor, bgColor, cornerStyle, cardShape, fontFamily, tagline, announcement, name: store.name }

  async function upload(slot: LogoSlot, f: File) {
    setBusy(slot)
    try {
      const res = await fetch(`/api/painel/midia?logo=${slot}`, { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return toast(d.error || 'Não foi possível enviar a imagem.', 'error')
      const key = SLOTS.find((x) => x.slot === slot)!.key
      setImgs((o) => ({ ...o, [key]: d.url }))
      setWarn((w) => ({ ...w, [slot]: d.warning || undefined }))
      toast(d.warning ? 'Imagem enviada (veja o aviso).' : 'Imagem enviada.', d.warning ? 'info' : 'success')
      router.refresh()
    } finally {
      setBusy(null)
      const el = files.current[slot]
      if (el) el.value = ''
    }
  }

  const radio = (on: boolean) => `flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm ring-1 transition ${on ? 'bg-indigo-50 font-semibold text-indigo-800 ring-2 ring-indigo-500' : 'text-slate-700 ring-slate-200 hover:ring-slate-300'}`

  return (
    <div className="grid gap-6 subir xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader title="Logo e ícones" subtitle="Enviou, já aparece na loja." />
          <ul className="divide-y divide-slate-100">
            {SLOTS.map((x) => {
              const url = imgs[x.key]
              return (
                <li key={x.slot} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                  <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl ring-1 ring-slate-200" style={{ background: x.dark ? brandColor : '#ffffff' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url ? <img src={url} alt={x.title} className="max-h-16 max-w-16 object-contain" /> : <IconImage className="size-7 text-slate-300" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">{x.title}</p>
                    <p className="text-xs text-slate-500">{x.hint}</p>
                    {warn[x.slot] && <p className="mt-1 flex items-start gap-1 text-xs text-amber-700"><IconAlert className="mt-px size-3.5 shrink-0" />{warn[x.slot]}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <input ref={(el) => { files.current[x.slot] = el }} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => e.target.files?.[0] && upload(x.slot, e.target.files[0])} />
                    <button type="button" disabled={busy !== null} onClick={() => files.current[x.slot]?.click()} className={btnSecondary}><IconUpload className="size-4" /> {busy === x.slot ? 'Enviando…' : url ? 'Trocar' : 'Enviar'}</button>
                    {url && <button type="button" disabled={pending} aria-label={`Remover ${x.title}`} onClick={() => start(async () => { const r = await removeLogoAction(x.slot); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) { setImgs((o) => ({ ...o, [x.key]: null })); router.refresh() } })} className="grid size-10 place-items-center rounded-xl text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-rose-50 hover:text-rose-600"><IconTrash className="size-4" /></button>}
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>

        <form noValidate onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          Object.entries({ brandColor, accentColor, bgColor, cornerStyle, cardShape, fontFamily, tagline, announcement, whatsapp: wa, shipping: ship }).forEach(([k, v]) => fd.set(k, v))
          start(async () => { const r = await saveStoreLookAction(fd); setErrors(r.errors || {}); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) router.refresh() })
        }} className="space-y-6">
          <Card>
            <CardHeader title="Cores" subtitle="Clique numa paleta pronta ou escolha cada cor. O texto sobre as cores é calculado sozinho para ficar legível." />
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PALETTES.map((p) => {
                  const on = p.main === brandColor && p.accent === accentColor && p.bg === bgColor
                  return (
                    <button key={p.name} type="button" onClick={() => { setBrand(p.main); setAccent(p.accent); setBg(p.bg); setPaletteKey((k) => k + 1) }} aria-pressed={on}
                      className={`rounded-xl p-2 text-left ring-1 transition ${on ? 'ring-2 ring-indigo-500' : 'ring-slate-200 hover:ring-slate-300'}`}>
                      <span className="flex h-8 overflow-hidden rounded-lg ring-1 ring-black/5">
                        <span className="flex-[2]" style={{ background: p.main }} /><span className="flex-1" style={{ background: p.accent }} /><span className="flex-1" style={{ background: p.bg }} />
                      </span>
                      <span className="mt-1.5 flex items-center justify-between text-xs font-semibold text-slate-700">{p.name}{on && <IconCheck className="size-3.5 text-indigo-600" />}</span>
                    </button>
                  )
                })}
              </div>
              <div key={paletteKey} className="grid gap-4 sm:grid-cols-3">
                <ColorField label="Cor principal" hint="Barra de cima e botões" value={brandColor} onChange={setBrand} error={errors.brandColor} />
                <ColorField label="Cor de destaque" hint="Descontos, ofertas e “Comprar”" value={accentColor} onChange={setAccent} error={errors.accentColor} />
                <ColorField label="Fundo da página" hint="Sempre claro" value={bgColor} onChange={setBg} error={errors.bgColor} />
              </div>
              {warnings.length > 0 && (
                <div className="space-y-1 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200" role="status">
                  {warnings.map((w) => <p key={w} className="flex items-start gap-2"><IconAlert className="mt-0.5 size-4 shrink-0" />{w}</p>)}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Estilo" />
            <div className="space-y-5 p-5">
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-700">Cantos</legend>
                <div className="flex flex-wrap gap-2">{Object.entries(CORNERS).map(([k, l]) => <label key={k} className={radio(cornerStyle === k)}><input type="radio" className="sr-only" checked={cornerStyle === k} onChange={() => setCorner(k)} />{l}</label>)}</div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-700">Foto do produto no catálogo</legend>
                <div className="flex flex-wrap gap-2">{Object.entries(CARD_SHAPES).map(([k, l]) => <label key={k} className={radio(cardShape === k)}><input type="radio" className="sr-only" checked={cardShape === k} onChange={() => setShape(k)} />{l}</label>)}</div>
              </fieldset>
              <label className="block max-w-xs">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Fonte</span>
                <span className="relative block">
                  <select value={fontFamily} onChange={(e) => setFont(e.target.value)} className={`${inputBase} appearance-none pr-10`}>
                    {Object.entries(FONTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <IconChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                </span>
              </label>
            </div>
          </Card>

          <Card>
            <CardHeader title="Textos da loja" />
            <div className="space-y-4 p-5">
              <label className="block">
                <span className="mb-1.5 flex justify-between text-sm font-medium text-slate-700">Faixa de aviso (topo da loja) <span className="text-xs font-normal text-slate-400">{announcement.length}/120</span></span>
                <input value={announcement} maxLength={120} onChange={(e) => setAnnouncement(e.target.value)} placeholder="Ex.: Enviamos para todo o Brasil" className={inputBase} />
                <span className="mt-1 block text-xs text-slate-500">Vazio = sem faixa. Não prometa o que a loja não oferece (ex.: frete grátis).</span>
                <Err msg={errors.announcement} />
              </label>
              <label className="block">
                <span className="mb-1.5 flex justify-between text-sm font-medium text-slate-700">Frase curta <span className="text-xs font-normal text-slate-400">{tagline.length}/90</span></span>
                <input value={tagline} maxLength={90} onChange={(e) => setTagline(e.target.value)} placeholder="Ex.: Moda feminina com entrega para todo o Brasil" className={inputBase} />
                <Err msg={errors.tagline} />
              </label>
            </div>
          </Card>

          <Card>
            <CardHeader title="Contato e frete" />
            <div className="space-y-4 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">WhatsApp da loja</span><input value={wa} onChange={(e) => setWa(maskPhone(e.target.value))} inputMode="tel" placeholder="(11) 98765-4321" className={inputBase} /><Err msg={errors.whatsapp} /></label>
                <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Instagram</span><input name="instagram" defaultValue={store.instagram ? `@${store.instagram}` : ''} placeholder="@minhaloja" className={inputBase} /><Err msg={errors.instagram} /></label>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Frete dos seus produtos próprios</span>
                <div className="flex items-center rounded-xl bg-white shadow-sm ring-1 ring-inset ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500">
                  <span className="pl-3.5 text-sm text-slate-400">R$</span>
                  <input value={ship} onChange={(e) => setShip(maskMoneyInput(e.target.value))} inputMode="numeric" placeholder="0,00" className="block w-full rounded-xl border-0 bg-transparent px-2 py-2.5 text-sm outline-none" />
                </div>
                <span className="mt-1.5 block text-xs text-slate-500">Valor fixo por pedido. Vazio = frete grátis. Produtos do fornecedor usam sempre o frete real do Drop System.</span>
                <Err msg={errors.shipping} />
              </label>
            </div>
          </Card>

          <div className="sticky bottom-4 z-10 flex justify-end">
            <button disabled={pending} className={`${btnPrimary} shadow-xl`}>{pending ? 'Salvando…' : 'Salvar aparência'}</button>
          </div>
        </form>

        <BannerManager banners={banners} products={products} categories={categories} storeUrl={store.url} />
      </div>

      <div className="space-y-4 xl:sticky xl:top-24 xl:self-start">
        <Card>
          <CardHeader title="Prévia ao vivo" subtitle="Muda na hora; vale na loja depois de salvar." action={<a href={store.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-800"><IconExternal className="size-4" /> Ver loja</a>} />
          <div className="p-4"><Preview s={look} sample={sample} logo={imgs.logoUrl} logoLight={imgs.logoLightUrl} /></div>
        </Card>
        <Card>
          <CardHeader title="Link da sua loja" />
          <div className="space-y-3 p-4">
            <p className="break-all rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-700 ring-1 ring-inset ring-slate-200">{store.url}</p>
            <div className="flex gap-2"><CopyButton value={store.url} label="Copiar link" /><a href={store.url} target="_blank" rel="noopener" className={btnSecondary}><IconExternal className="size-4" /> Abrir</a></div>
          </div>
        </Card>
      </div>
    </div>
  )
}
