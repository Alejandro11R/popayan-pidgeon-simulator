import { BASE } from './config'
import { direct } from './files'

/** «OneDotFive», de Julián Medina, en bucle. Se va descargando mientras suena, y solo si va a sonar. */
export class Music {
  private el = new Audio(); private out: GainNode
  private volume = 0.5; private low = false; private muted = false; private awake = true
  constructor(private ctx: AudioContext, to: AudioNode) {
    this.el.crossOrigin = 'anonymous'; this.el.preload = 'none'; this.el.loop = true; this.el.src = `${BASE}/onedotfive.m4a`
    this.el.addEventListener('error', () => { this.el.src = direct(`${BASE}/onedotfive.m4a`); this.apply() }, { once: true })
    this.out = ctx.createGain(); this.out.gain.value = 0; ctx.createMediaElementSource(this.el).connect(this.out).connect(to)
  }
  setVolume(v: number) { this.volume = v; this.apply() }
  /** En la pausa baja sin callarse. */
  setLow(low: boolean) { this.low = low; this.apply() }
  setMuted(m: boolean) { this.muted = m; this.apply() }
  setAwake(on: boolean) { this.awake = on; this.apply() }
  /** El navegador puede negarse si aún no hubo un toque; el siguiente lo vuelve a intentar. */
  apply() {
    this.out.gain.setTargetAtTime(this.volume * (this.low ? 0.4 : 1), this.ctx.currentTime, 0.4)
    const on = this.awake && !this.muted && this.volume > 0
    if (!on) this.el.pause(); else if (this.el.paused) this.el.play().catch(() => {})
  }
  dispose() { this.el.pause(); this.el.removeAttribute('src'); this.el.load() }
}
