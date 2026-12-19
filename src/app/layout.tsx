import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { cookies, headers } from 'next/headers'
import './globals.css'
import { THEME_COOKIE, THEME_SCRIPT } from '@/lib/theme'
import { AREA_HEADER } from '@/lib/storefront/reserved'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  title: { default: 'Brixly Lojas', template: '%s · Brixly Lojas' },
  robots: { index: false, follow: false },
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Vitrine (lojas.brixly.com.br/{slug}) é a identidade da loja: sempre clara, sem o tema escolhido no painel.
  const storefront = (await headers()).get(AREA_HEADER) === 'loja'
  // Painel: "dark" escolhido = já vem do servidor com a classe; "system" é resolvido pelo script antes da pintura.
  const theme = storefront ? 'light' : (await cookies()).get(THEME_COOKIE)?.value
  return (
    <html lang="pt-BR" className={`${inter.variable}${theme === 'dark' ? ' dark' : ''}`} style={{ colorScheme: theme === 'dark' ? 'dark' : storefront ? 'light' : undefined }} suppressHydrationWarning>
      <head>
        {!storefront && <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />}
      </head>
      <body className={storefront ? 'font-sans bg-white' : 'font-sans'}>{children}</body>
    </html>
  )
}
