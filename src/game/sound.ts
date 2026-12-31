import { Music } from './music'

/** La música, y el viento, el aleteo y el arrullo sintetizados aquí mismo. */
export class Sound {
  private ctx?: AudioContext; private master?: GainNode; private wind?: GainNode; private filter?: BiquadFilterNode; private noise?: AudioBuffer
  muted = false
  private music?: Music; private tune = 0.5; private low = false
  /** De 0 a 1; el tope conserva la mezcla de siempre. */
  private volume = 0.8
  private get gain() { return this.muted ? 0 : this.volume * 0.875 }
  start() {
    if (this.ctx) { void this.ctx.resume(); this.music?.apply(); return }
    const C = window.AudioContext; if (!C) return
    const c = (this.ctx = new C()); this.master = c.createGain(); this.master.gain.value = this.gain; this.master.connect(c.destination)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true
    this.filter = c.createBiquadFilter(); this.filter.type = 'bandpass'; this.filter.Q.value = 0.6; this.wind = c.createGain(); this.wind.gain.value = 0
    s.connect(this.filter).connect(this.wind).connect(this.master); s.start()
    this.music = new Music(c, this.master); this.music.setMuted(this.muted); this.music.setLow(this.low); this.music.setVolume(this.tune)
  }
  setMuted(m: boolean) { this.muted = m; this.music?.setMuted(m); this.apply() }
  setMusic(v: number) { this.tune = v; this.music?.setVolume(v) }
  setLow(low: boolean) { this.low = low; this.music?.setLow(low) }
  /** Con la pestaña escondida no suena nada. */
  setAwake(on: boolean) { this.music?.setAwake(on); if (on) void this.ctx?.resume(); else void this.ctx?.suspend() }
  setVolume(v: number) { this.volume = v; this.apply() }
  private apply() { if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.gain, this.ctx.currentTime, 0.05) }
  update(speed: number) {
    if (!this.ctx || !this.wind || !this.filter) return
    const q = Math.min(1, speed / 34), t = this.ctx.currentTime
    this.wind.gain.setTargetAtTime(q * q * 0.22, t, 0.12); this.filter.frequency.setTargetAtTime(240 + q * 760, t, 0.12)
  }
  flap(force: number, wide = false) {
    if (!this.ctx || !this.noise || !this.master) return
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    // El cóndor desplaza el aire con un golpe de ala más grave y largo.
    const span = wide ? 2.8 : 1
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime((wide ? 0.56 : 1) * (900 + force * 700), t); f.frequency.exponentialRampToValueAtTime(180, t + 0.09 * span)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 + force * 0.13, t + 0.012 * span); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1 * span)
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.12 * span)
  }
  coo() {
    if (!this.ctx || !this.master) return
    const c = this.ctx, notes = [[0, 0.16, 300, 330], [0.2, 0.55, 330, 405], [0.8, 0.3, 350, 300]]
    for (const [at, len, a, b] of notes) {
      const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain()
      o.type = 'triangle'; o.frequency.setValueAtTime(a, t); o.frequency.linearRampToValueAtTime(b, t + len * 0.5); o.frequency.linearRampToValueAtTime(a, t + len)
      l.frequency.value = 27; lg.gain.value = 16; l.connect(lg).connect(o.frequency)
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.05); g.gain.setTargetAtTime(0, t + len * 0.7, 0.05)
      o.connect(g).connect(this.master); o.start(t); l.start(t); o.stop(t + len + 0.25); l.stop(t + len + 0.25)
    }
  }
  /** La mira que se cierra: dos toques secos. */
  lock() {
    if (!this.ctx || !this.master) return
    const c = this.ctx
    for (const [at, hz] of [[0, 880], [0.07, 1318]]) {
      const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = hz
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09); o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1)
    }
  }
  /** El apretón: corto, húmedo y sin dignidad. */
  squirt() {
    if (!this.ctx || !this.noise || !this.master) return
    const c = this.ctx, t = c.currentTime, k = 0.9 + Math.random() * 0.3, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain()
    o.type = 'sawtooth'; o.frequency.setValueAtTime(210 * k, t); o.frequency.exponentialRampToValueAtTime(95 * k, t + 0.13); f.type = 'lowpass'; f.frequency.value = 700
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15)
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 0.17)
  }
  /** El golpe contra el piso, más suave cuanto más lejos cayó. */
  splat(far: number) {
    if (!this.ctx || !this.noise || !this.master) return
    const c = this.ctx, t = c.currentTime, v = 0.32 / (1 + far * 0.9), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(320, t + 0.08)
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13)
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.15)
  }
  /** El bronce contra la piedra: un golpe sordo y la campanada fea de algo hueco. */
  crash(heavy: boolean, far: number) {
    if (!this.ctx || !this.noise || !this.master) return
    const c = this.ctx, t = c.currentTime, v = (heavy ? 0.9 : 0.6) / (1 + far * 0.03), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(70, t + 0.5)
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7); s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.75)
    for (const [hz, k, len] of [[58, 0.7, 0.45], [174, 0.16, 1.5], [263, 0.12, 1.9], [417, 0.08, 1.3], [689, 0.05, 0.8]]) {
      const o = c.createOscillator(), a = c.createGain(); o.frequency.setValueAtTime(hz * (heavy ? 1 : 1.12), t); o.frequency.exponentialRampToValueAtTime(hz * 0.94, t + len)
      a.gain.setValueAtTime(v * k, t); a.gain.exponentialRampToValueAtTime(0.0005, t + len); o.connect(a).connect(this.master); o.start(t); o.stop(t + len + 0.05)
    }
  }
  dispose() { this.music?.dispose(); void this.ctx?.close() }
}
