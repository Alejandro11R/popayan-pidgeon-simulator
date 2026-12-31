'use client'

import dynamic from 'next/dynamic'

/** El juego toca WebGL y audio desde que nace: solo existe en el navegador. */
export default dynamic(() => import('./GameView'), { ssr: false })
