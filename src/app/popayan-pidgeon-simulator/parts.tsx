/* eslint-disable @next/next/no-img-element -- láminas y recortes ya vienen en webp a su tamaño */
import { BASE } from '@/game/config'
import { LANDMARKS } from '@/game/landmarks'
import { SPLAT } from '@/game/splat'
import css from './game.module.css'

export const TOTAL = LANDMARKS.length
export type Pose = 'lado' | 'atras' | 'vuela'

export const Splat = ({ className }: { className?: string }) => <svg className={className ? `${css.splat} ${className}` : css.splat} viewBox="0 0 24 24" aria-hidden><path d={SPLAT} /></svg>
export const Pigeon = ({ pose, className }: { pose: Pose; className: string }) => <img className={`${css.pigeon} ${className}`} src={`${BASE}/ui/ave-${pose}.webp`} alt="" draggable={false} />
/** La l9 era del Puente de la Custodia, que ya no es un sitio aparte. */
export const photo = (i: number) => `${BASE}/ui/l${i < 8 ? i + 1 : i + 2}.webp`

/** La foto de un sitio recién bautizado, con la cuenta. */
export const Sticker = ({ i, n }: { i: number; n: number }) => (
  <div className={css.sticker}><img src={photo(i)} alt="" draggable={false} /><Splat /><p><b>{LANDMARKS[i].name}</b> <span>{n} de {TOTAL}</span></p></div>
)
export const Title = ({ condor = false }: { condor?: boolean }) => (
  <h1 className={css.title}><span>Popayán</span> <span>{condor ? 'El vuelo del cóndor' : 'Pidgeon Simulator'}</span></h1>
)
