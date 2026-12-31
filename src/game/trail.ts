import type { Bird } from './bird'

/** Cada cuánto se anota un punto y cada cuántos puntos sale un tramo. */
const EVERY = 0.5, FULL = 60, URL = '/api/vuelos'

/**
 * El rastro del vuelo, para dibujar algún día los de todo el mundo.
 * Sale en tramos sueltos de medio minuto: solo posiciones, sin nada que diga de quién son ni que los una entre sí.
 */
export class Trail {
  on = true
  private points: number[] = []; private wait = 0

  step(dt: number, bird: Bird) {
    if (!this.on) return
    this.wait -= dt; if (this.wait > 0) return
    this.wait = EVERY
    const p = [bird.pos.x, bird.pos.y, bird.pos.z].map((v) => Math.round(v * 10)), n = this.points.length
    if (n) {
      const d = Math.hypot(p[0] - this.points[n - 3], p[1] - this.points[n - 2], p[2] - this.points[n - 1])
      if (d < 8) return            // quieta: no hay nada que dibujar
      if (d > 400) this.send()     // viaje rápido o vuelta a la cúpula: no es un vuelo
    }
    this.points.push(...p)
    if (this.points.length >= FULL * 3) { this.send(); this.points = p }
  }

  /** Manda lo que haya. También al pausar o cerrar la página. */
  send() {
    const p = this.points; this.points = []
    if (!this.on || p.length < 9) return
    try { navigator.sendBeacon(URL, new Blob([JSON.stringify(p)], { type: 'application/json' })) } catch { /* se pierde el tramo, no el juego */ }
  }
  forget() { this.points = [] }
}
