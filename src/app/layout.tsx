import type { Metadata } from 'next'
import { Anybody, Instrument_Sans } from 'next/font/google'

import './globals.css'

const display = Anybody({ subsets: ['latin'], axes: ['wdth'], display: 'swap', variable: '--font-display' })
const body = Instrument_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-body' })

export const metadata: Metadata = { metadataBase: new URL(process.env.SITE_URL ?? 'http://localhost:3000') }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es" className={`${display.variable} ${body.variable}`}><body>{children}</body></html>
}
