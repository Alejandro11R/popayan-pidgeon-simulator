'use client'

import { useCallback, useState, type PointerEvent, type RefObject } from 'react'

import type { Game, Hud, Mount } from '@/game/game'
import css from './game.module.css'
import { Sticker } from './parts'

type GameRef = RefObject<Game | null>
export type Fresh = { id: number; i: number; n: number }

/** El primer vuelo: una tecla y una palabra a la vez. */
const HINTS: { key: string; text: string; touch: string }[] = [
  { key: 'Espacio', text: 'Despega', touch: 'Empuja la palanca' },
  { key: 'W', text: 'Vuela hacia donde miras', touch: 'Sube con la palanca derecha' },
  { key: 'Shift', text: 'Más rápido', touch: 'Palanca al borde: más rápido' },
  { key: 'C', text: 'Baja', touch: 'Baja con la palanca derecha' },
  { key: 'Clic', text: 'Apunta a un techo y pósate', touch: 'Toca un techo para posarte' },
  { key: 'F', text: 'Bautiza un sitio', touch: 'Doble toque: bautiza un sitio' },
]

export function Flight({ game, mount, hud, meters, touch, step, fresh, almost, toppled, pause, skip }: {
  game: GameRef; mount: Mount; hud: Hud; meters: boolean; touch: boolean; step: number; fresh: Fresh | null; almost: { id: number; name: string; meters: number } | null; toppled: boolean
  pause: () => void; skip: () => void
}) {
  const landmarks = useCallback((el: HTMLDivElement | null) => mount('landmarks', el), [mount])
  const minimap = useCallback((el: HTMLCanvasElement | null) => mount('minimap', el), [mount])
  const first = !hud.condor && step === 1, hint = !hud.condor && HINTS[step - 1]
  return (
    <div data-condor={hud.condor ? true : undefined} className={touch ? `${css.flight} ${css.touch}` : css.flight}>
      <div ref={landmarks} className={css.places} aria-hidden />
      {!first && <button className={css.map} onClick={pause} aria-label="Abrir el mapa"><canvas ref={minimap} /></button>}
      {meters && !hud.condor && !first && <p className={css.meters} aria-hidden><span><b>{Math.round(hud.speed)}</b> km/h</span><span><b>{Math.round(hud.height)}</b> m</span></p>}
      {hud.condor && <CondorControls game={game} touch={touch} hud={hud} meters={meters} />}
      {touch && <Touch game={game} only={first} />}
      {touch && <button className={css.pause} onClick={pause} aria-label="Pausa"><svg viewBox="0 0 46 46" aria-hidden><path d="M18 15v16M28 15v16" /></svg></button>}
      {almost ? <p key={almost.id} className={css.almost} role="status"><b>Casi.</b> Te faltaron {almost.meters} m para {almost.name}.</p>
        : hint && !toppled && <p key={step} className={css.hint} data-first={first || undefined} role="status">{!touch && <kbd>{hint.key}</kbd>}{touch ? hint.touch : hint.text}<button onClick={skip} aria-label="Quitar las ayudas">{!touch && 'Enter'}<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button></p>}
      {fresh && <div key={fresh.id} className={css.fresh} role="status"><Sticker i={fresh.i} n={fresh.n} /></div>}
      {toppled && <p className={css.toppled} role="status"><strong>Se cayó Belalcázar.</strong> El 16 de septiembre de 2020 el pueblo Misak tumbó aquí esta estatua. El pedestal sigue vacío.</p>}
    </div>
  )
}

function CondorControls({ game, hud, touch, meters }: { game: GameRef; hud: Hud; touch: boolean; meters: boolean }) {
  const i = hud.controls
  const ground = hud.condor === 'En tierra' || hud.condor === 'Caminando'
  const release = (e: PointerEvent<HTMLButtonElement>) => game.current?.input.release(e.pointerId)
  const control = (code: string, key: string, label: string, active?: boolean) =>
    <button type="button" data-control={code} data-active={active || undefined} aria-label={label}
      onPointerDown={e => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        if (code === 'KeyE') game.current?.input.press(code)
        else game.current?.input.hold(e.pointerId, code)
      }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onContextMenu={e => e.preventDefault()}
      onClick={e => { if (e.detail === 0) game.current?.input.press(code) }}>
      {!touch && <kbd>{key}</kbd>}<span>{label}</span>
    </button>
  return <div className={css.condor} role="group" aria-label="Controles del cóndor">
    <div className={css.instruments}>
      <strong>{hud.condor}</strong>
      {meters && <><span>{Math.round(hud.speed)} km/h</span><span>{Math.round(hud.height)} m</span></>}
    </div>
    <div className={css.maneuvers}>
      {!touch && <>
        {control('KeyA', 'A', 'Izquierda', (i?.x ?? 0) < -0.08)}
        {control('KeyW', 'W', 'Avanzar', (i?.y ?? 0) > 0.08)}
        {control('KeyD', 'D', 'Derecha', (i?.x ?? 0) > 0.08)}
        {control('Space', 'Espacio', ground ? 'Despegar' : 'Subir', (i?.up ?? 0) > 0.08)}
        {control('Sprint', 'Shift', 'Acelerar', i?.fast)}
      </>}
      {control('KeyB', 'B', ground && touch ? 'Despegar' : 'Aletear', i?.flap)}
      {!touch && control('KeyS', 'S', 'Atrás', (i?.y ?? 0) < -0.08)}
      {control('KeyG', 'G', 'Planear', i?.glide)}
      {!touch && <>
        {control('KeyC', 'C', 'Bajar', (i?.up ?? 0) < -0.08)}
        {control('KeyE', 'E', 'Posarse', hud.condor === 'Aterrizando')}
      </>}
    </div>
    {!touch && <small>Arrastra para mirar · Mantén pulsado para volar</small>}
  </div>
}

const Arrow = ({ down }: { down?: boolean }) => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d={down ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} /></svg>

function Touch({ game, only }: { game: GameRef; only: boolean }) {
  const [knob, setKnob] = useState({ x: 0, y: 0, fast: false }), [lift, setLift] = useState(0)
  const send = (t: Partial<Game['input']['touch']>) => game.current?.input.setTouch(t)
  const stick = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId); else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1
    const l = Math.hypot(x, y), fast = l > 0.96; if (l > 1) { x /= l; y /= l }
    setKnob({ x, y, fast }); send({ x, y: -y, fast })
  }
  const drop = () => { setKnob({ x: 0, y: 0, fast: false }); send({ x: 0, y: 0, fast: false }) }
  const raise = (up: number) => { setLift(up); send({ up: Math.abs(up) < 0.12 ? 0 : up }) }
  const slide = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId); else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect(); raise(Math.max(-1, Math.min(1, (r.top + r.height / 2 - e.clientY) / 44)))
  }
  return (
    <>
      <div className={css.stick} data-fast={knob.fast || undefined} role="img" aria-label="Palanca para volar" onPointerDown={stick} onPointerMove={stick} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop}><span style={{ transform: `translate(${knob.x * 36}px, ${knob.y * 36}px)` }} /></div>
      {!only && <div className={css.lift} role="img" aria-label="Palanca para subir y bajar" onPointerDown={slide} onPointerMove={slide} onPointerUp={() => raise(0)} onPointerCancel={() => raise(0)} onLostPointerCapture={() => raise(0)}><Arrow /><Arrow down /><span style={{ transform: `translateY(${-lift * 44}px)` }} /></div>}
    </>
  )
}
