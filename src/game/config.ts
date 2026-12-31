/** Todo lo que se ajusta al tacto vive aquí. Unidades: metros, segundos, radianes. */
export const BASE = '/popayan-pidgeon-simulator'

export const BIRD = {
  radius: 0.13,
  walk: 1.3,
  run: 3.2,
  cruise: 12,
  fast: 30,
  vertical: 7,
  /** Qué tan rápido la velocidad persigue a la deseada (1/s). */
  accel: 2.4,
  accelFast: 1.5,
  brake: 3.4,
  gravity: 14,
  takeoff: 4.6,
  /** Tiempo tras despegar en el que no se vuelve a posar. */
  noLand: 0.45,
  /** Inclinación máxima en la que se puede parar (normal.y mínima). */
  standable: 0.5,
  perchRange: 45,
  /** Tocando la pantalla se señala más lejos. */
  tapRange: 80,
}

export const CAMERA = { near: 0.06, far: 3200, fov: 62, fovFast: 84, ground: 0.95, fly: 1.6, fast: 2.3, sens: 0.0021, touchSens: 0.0052 }

export const LIMITS = { ceiling: 320, margin: 40, floor: -40 }

/** El plano local de la plaza: +y mira al norte (parque), +x al oriente. */
const A = (-19 * Math.PI) / 180
export const plaza = (x: number, y: number, z: number): [number, number, number] => [
  x * Math.cos(A) - y * Math.sin(A), z, -(x * Math.sin(A) + y * Math.cos(A)),
]
const DOME = [44.08, -34.1], ring = (a: number) => plaza(DOME[0] + 1.3 * Math.cos(a), DOME[1] + 1.3 * Math.sin(a), 33.1)
/** Se empieza en lo alto de la cúpula de la Catedral, en el alero de la linterna, mirando al parque. `ring`: puntos de ese alero, del preferido al último. */
export const SPAWN = { pos: ring(0.35), look: plaza(46, 55, 12), top: plaza(DOME[0], DOME[1], 39), ring: [0.35, 2.8, 1.57, -0.4, 3.6, 4.7].map(ring) }

/** El vuelo del cóndor (`?vuelo=condor`). Su modelo sale de un paquete de otro autor y no viene en el repositorio: con un `condor.glb` propio en `public`, pasar a `true` (ver README). */
export const CONDOR: boolean = false
