import type { Metadata, Viewport } from 'next'

import GameLoader from './GameLoader'

const title = 'Popayán Pidgeon Simulator'
const description = 'Sé una paloma sobre el centro histórico de Popayán: vuela, planea, quédate quieta en el aire y pósate en la Torre del Reloj.'

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/popayan-pidgeon-simulator' },
  manifest: '/popayan-pidgeon-simulator/juego.webmanifest',
  appleWebApp: { capable: true, title: 'Popayán', statusBarStyle: 'black-translucent' },
  icons: { icon: '/popayan-pidgeon-simulator/ui/icono-192.png', apple: '/popayan-pidgeon-simulator/ui/icono-180.png' },
  openGraph: { type: 'website', url: '/popayan-pidgeon-simulator', title, description, locale: 'es_CO', images: ['/popayan-pidgeon-simulator/portada.jpg'] },
  twitter: { card: 'summary_large_image', title, description, images: ['/popayan-pidgeon-simulator/portada.jpg'] },
}
export const viewport: Viewport = { themeColor: '#b9cfe0', colorScheme: 'light', width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover' }

export default function Page() {
  return <GameLoader />
}
