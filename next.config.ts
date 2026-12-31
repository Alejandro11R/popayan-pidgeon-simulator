import type { NextConfig } from 'next'

const GAME = '/popayan-pidgeon-simulator'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/', destination: GAME, permanent: false }]
  },
  async headers() {
    // El mapa lleva su versión en la dirección: quien vuelve no lo baja otra vez.
    return [{ source: `${GAME}/popayan.glb`, has: [{ type: 'query', key: 'v' }], headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }]
  },
}

export default nextConfig
