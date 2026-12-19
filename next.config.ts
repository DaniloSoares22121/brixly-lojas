import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // O servidor fica longe do Brasil: reaproveita no navegador a página já vista por 30 s
  // (voltar a uma aba do menu é instantâneo). Salvar algo invalida na hora (revalidatePath).
  // serverActions: até 10 fotos de 10 MB por envio (o nginx aceita 25 MB por pedido; o painel manda em lotes).
  // allowedOrigins: o checkout da vitrine roda em {slug}.brixly.com.br (Worker do Brixly Sites → este app).
  experimental: {
    staleTimes: { dynamic: 30, static: 300 },
    serverActions: { bodySizeLimit: '25mb', allowedOrigins: ['lojas.brixly.com.br', '*.brixly.com.br'] },
  },
  // Fotos da vitrine (WebP em /media) redimensionadas para o tamanho da tela; nomes por hash = nunca mudam.
  images: { formats: ['image/webp'], minimumCacheTTL: 2_592_000, deviceSizes: [384, 640, 828, 1080, 1200, 1600], imageSizes: [64, 96, 160, 256] },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig
