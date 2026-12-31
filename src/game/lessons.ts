import type { Bird } from './bird'
import type { Intent } from './input'

/** Lo que se enseña en el primer vuelo, de a una tecla. Cada paso pasa cuando se hace, o solo si no se hizo a tiempo. */
export const STEPS = 6
const PATIENCE = 15
export class Lessons {
  /** 0: apagados. */
  step = 0
  onStep?: (step: number) => void
  private t = 0; private a = 0
  constructor(private touch: boolean) {}

  go(step: number) { this.step = step > STEPS ? 0 : step; this.t = this.a = 0; this.onStep?.(this.step) }

  update(dt: number, i: Intent, bird: Bird, pooped: boolean) {
    if (!this.step) return
    this.t += dt
    const air = bird.mode !== 'suelo', held = (on: boolean, s: number) => { if (on) this.a += dt; return this.a > s }
    const moves = Math.hypot(i.x, i.y) > 0.3
    const ok = [
      () => (this.touch ? held(moves, 0.8) : air),
      () => (this.touch ? held(i.up > 0.3, 0.5) : held(air && moves, 1.5)),
      () => held(bird.fast && bird.mode === 'vuelo', 1),
      () => held(i.up < -0.3, 0.4),
      () => !air && this.t > 1,
      () => pooped,
    ][this.step - 1]()
    if (ok || this.t > PATIENCE) this.go(this.step + 1)
  }
}
