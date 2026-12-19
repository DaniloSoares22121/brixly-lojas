import { ImageResponse } from 'next/og'
import { getSettings } from '@/lib/settings'
import { readLanding } from '@/lib/landing'

export const dynamic = 'force-dynamic'

/** Imagem de compartilhamento (1200×630) da página de vendas: o título num cupom saindo da impressora. */
export async function GET() {
  const l = readLanding((await getSettings()).landing)
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#232428', padding: '70px 80px', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 640 }}>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 34, color: '#fff', fontWeight: 800 }}>
            <div style={{ width: 16, height: 16, borderRadius: 8, background: '#d22630', marginRight: 14 }} />{l.brand}
          </div>
          <div style={{ fontSize: 92, lineHeight: 0.95, color: '#fff', fontWeight: 900, marginTop: 36 }}>{l.headline}</div>
          <div style={{ fontSize: 30, color: '#b4b3ad', marginTop: 28 }}>Mercado Livre · Shopee → Drop System + aviso no WhatsApp</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: 330, background: '#f6f6f2', color: '#151515', padding: '28px 26px', fontSize: 20, fontFamily: 'monospace' }}>
          <div style={{ fontSize: 34, fontWeight: 900, textAlign: 'center', justifyContent: 'center', display: 'flex' }}>NOVO PEDIDO</div>
          <div style={{ borderTop: '2px dashed #9a9a93', margin: '14px 0' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>MERCADO LIVRE</span><span>R$ 79,90</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}><span>DROP SYSTEM</span><span style={{ color: '#d22630', fontWeight: 700 }}>ENVIADO</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}><span>WHATSAPP</span><span style={{ color: '#d22630', fontWeight: 700 }}>AVISADO</span></div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  )
}
