import * as THREE from 'three'
import { BIRD, LIMITS, SPAWN } from './config'
import type { Intent } from './input'
import type { View } from './landmarks'
import type { Hit, World } from './world'

export type Mode = 'suelo' | 'vuelo' | 'quieta' | 'posandose'
const DOWN = new THREE.Vector3(0, -1, 0)
const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Cómo se mueve la paloma. No sabe nada de dibujo: solo posición, velocidad y postura. */
export class Bird {
  pos = new THREE.Vector3(...SPAWN.pos)
  prev = new THREE.Vector3(...SPAWN.pos)
  vel = new THREE.Vector3()
  mode: Mode = 'quieta'
  yaw = 0; pitch = 0; roll = 0
  speed = 0
  fast = false
  effort = 0
  /** Dónde se posaría si se fija la mira ahora mismo. */
  spot: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0 }
  hasSpot = false
  /** El sitio ya fijado, adonde va mientras se posa. */
  goal: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0 }
  /** Lo que se venía oprimiendo al fijar la mira no cuenta hasta soltarlo. */
  private held: { x: number; y: number; up: number } | null = null; private stay = false
  groundNormal = new THREE.Vector3(0, 1, 0)
  event: null | 'despegar' | 'posar' = null
  private target = new THREE.Vector3(); private landing = new THREE.Vector3(0, 1, 0)
  private air = 0; private perching = 0; private settle = 0; private steep = 0
  private f = new THREE.Vector3(); private r = new THREE.Vector3(); private want = new THREE.Vector3(); private n = new THREE.Vector3(); private o = new THREE.Vector3()
  private hit: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }

  private inside: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }

  constructor(private world: World) { this.reset() }

  reset() {
    this.vel.set(0, 0, 0); this.speed = 0; this.pitch = 0; this.roll = 0; this.effort = 0; this.fast = false; this.hasSpot = false; this.air = 0; this.settle = 0; this.steep = 0
    this.yaw = Math.atan2(SPAWN.look[0] - SPAWN.pos[0], SPAWN.look[2] - SPAWN.pos[2])
    // Posada en el alero de la linterna de la Catedral (o flotando sobre la cúpula, si en ese mapa no hay dónde pararse).
    for (const [px, , pz] of SPAWN.ring) {
      this.o.set(px, LIMITS.ceiling + 50, pz)
      if (!this.world.raycast(this.o, DOWN, LIMITS.ceiling + 70, this.hit) || this.hit.point.y < 25 || this.hit.normal.y < 0.8) continue
      this.groundNormal.copy(this.hit.normal); this.pos.copy(this.hit.point).addScaledVector(this.hit.normal, BIRD.radius); this.mode = 'suelo'
      this.prev.copy(this.pos); return
    }
    this.o.set(SPAWN.top[0], LIMITS.ceiling + 50, SPAWN.top[2])
    const roof = this.world.raycast(this.o, DOWN, LIMITS.ceiling + 70, this.hit) ? this.hit.point.y : SPAWN.top[1]
    this.pos.set(SPAWN.top[0], roof + 0.6, SPAWN.top[2]); this.groundNormal.set(0, 1, 0); this.mode = 'quieta'
    this.prev.copy(this.pos)
  }

  /** Viaje rápido hasta un punto (x, z) del mapa, quedando frente a él en aire despejado. */
  teleportTo(x: number, z: number, view?: View): { pitch: number } {
    this.vel.set(0, 0, 0); this.speed = 0; this.pitch = 0; this.roll = 0; this.effort = 0; this.fast = false; this.hasSpot = false; this.air = 0.35; this.settle = 0; this.steep = 0
    if (view) {      // sitio con fachada: se llega de frente, si nada tapa la vista
      const [ex, ey, ez, tx, ty, tz] = view, far = Math.hypot(tx - ex, ty - ey, tz - ez)
      this.o.set(ex, ey, ez); this.want.set((tx - ex) / far, (ty - ey) / far, (tz - ez) / far)
      if (!this.world.raycast(this.o, this.want, far * 0.6, this.hit)) {
        this.pos.copy(this.o); this.prev.copy(this.pos); this.mode = 'quieta'; this.groundNormal.set(0, 1, 0); this.yaw = Math.atan2(tx - ex, tz - ez)
        return { pitch: THREE.MathUtils.clamp(Math.asin((ty - ey) / far), -0.45, 0.2) }
      }
    }
    let targetTop = -20
    for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) {
      this.o.set(x + dx, LIMITS.ceiling + 50, z + dz)
      if (this.world.raycast(this.o, DOWN, LIMITS.ceiling + 100, this.hit)) targetTop = Math.max(targetTop, this.hit.point.y)
    }
    if (targetTop <= -19) targetTop = 0

    // Elegir la dirección de aproximación (a 22 m) con el terreno más despejado para no aparecer tras un muro o árbol.
    const dist = 22
    let bestAx = x, bestAz = z + dist, bestGround = Infinity
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4
      const ax = x + Math.sin(ang) * dist, az = z + Math.cos(ang) * dist
      this.o.set(ax, LIMITS.ceiling + 50, az)
      const g = this.world.raycast(this.o, DOWN, LIMITS.ceiling + 100, this.hit) ? this.hit.point.y : targetTop
      if (g < bestGround) { bestGround = g; bestAx = ax; bestAz = az }
    }
    if (!Number.isFinite(bestGround)) bestGround = targetTop
    const ay = Math.min(LIMITS.ceiling - 8, Math.max(targetTop + 8.5, bestGround + 8.5))

    this.pos.set(bestAx, ay, bestAz)
    this.prev.copy(this.pos)
    this.mode = 'quieta'
    this.groundNormal.set(0, 1, 0)
    this.yaw = Math.atan2(x - bestAx, z - bestAz)
    const lookY = targetTop + 1.2
    return { pitch: THREE.MathUtils.clamp(Math.atan2(lookY - ay, dist), -0.45, -0.06) }
  }

  /** El mapa cambió debajo: si ahora quedó dentro o debajo de algo, vuelve a la plaza; si no, sigue en el aire. */
  rehome() {
    this.mode = 'quieta'; this.vel.set(0, 0, 0); this.speed = 0; this.hasSpot = false; this.pos.y += 0.6; this.prev.copy(this.pos)
    this.o.copy(this.pos).setY(LIMITS.ceiling + 50)
    if (this.world.raycast(this.o, DOWN, this.o.y - this.pos.y, this.hit)) this.reset()
  }

  /** Busca un sitio donde pararse mirando al centro de la cámara. */
  aim(cam: THREE.Vector3, dir: THREE.Vector3) { this.hasSpot = this.mode !== 'suelo' && this.find(cam, dir, BIRD.perchRange) }

  /** Deja en `spot` dónde pararse en esa dirección, si lo hay. */
  find(cam: THREE.Vector3, dir: THREE.Vector3, range: number): boolean {
    if (!this.world.raycast(cam, dir, range, this.hit)) return false
    if (this.hit.normal.y < BIRD.standable) {
      // Apunta a un muro: probar la cornisa o el alero que haya justo encima.
      this.o.copy(this.hit.point).addScaledVector(this.hit.normal, -0.12); this.o.y += 2.2; this.want.copy(this.hit.normal).setY(0).normalize()
      if (!this.world.raycast(this.o, DOWN, 2.1, this.hit) || this.hit.normal.y < BIRD.standable) return false
      // Los edificios son huecos: el sitio tiene que dar al aire libre, no quedar por dentro del muro.
      this.o.copy(this.hit.point); this.o.y += 0.18
      if (this.world.raycast(this.o, this.want, 0.6, this.inside)) return false
    }
    if (this.hit.point.distanceTo(this.pos) < 0.5) return false
    this.spot.point.copy(this.hit.point); this.spot.normal.copy(this.hit.normal); return true
  }

  /** Fija `spot` y se va a posar allá. */
  lock() {
    if (this.mode === 'suelo') { this.vel.y = BIRD.takeoff; this.air = BIRD.noLand }
    this.mode = 'posandose'; this.perching = 0; this.held = null; this.stay = true
    this.goal.point.copy(this.spot.point); this.goal.normal.copy(this.spot.normal)
    this.target.copy(this.spot.point).addScaledVector(this.spot.normal, BIRD.radius); this.landing.copy(this.spot.normal)
  }

  /** ¿Sigue oprimido lo mismo que cuando se fijó la mira? */
  private holding(i: Intent) {
    if (!this.stay) return false
    this.held ??= { x: i.x, y: i.y, up: i.up }
    const h = this.held; if (Math.hypot(i.x, i.y, i.up) < 0.08 || Math.hypot(i.x - h.x, i.y - h.y, i.up - h.up) > 0.6) this.stay = false
    return this.stay
  }

  step(dt: number, i: Intent, camYaw: number, camPitch: number) {
    this.prev.copy(this.pos); this.event = null; this.air = Math.max(0, this.air - dt)
    this.f.set(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch))
    this.r.set(-Math.cos(camYaw), 0, Math.sin(camYaw))
    if (i.reset) { this.reset(); return }
    if (i.perch && this.hasSpot && this.mode !== 'suelo') this.lock()
    if (this.holding(i)) i = { ...i, x: 0, y: 0, up: 0, fast: false }
    if (this.mode === 'suelo') this.walk(dt, i, camYaw); else this.fly(dt, i)
    this.speed = this.vel.length()
    if (this.pos.y < LIMITS.floor) this.reset()
  }

  private walk(dt: number, i: Intent, camYaw: number) {
    if (i.up > 0.3) { this.takeoff(); return }
    this.pitch = damp(this.pitch, 0, 12, dt); this.roll = damp(this.roll, 0, 12, dt); this.effort = 0
    if (this.settle > 0) { // los últimos centímetros, hasta quedar justo donde apuntó
      this.settle -= dt; this.vel.set(0, 0, 0); this.pos.lerp(this.target, 1 - Math.exp(-16 * dt)); if (this.settle <= 0) this.pos.copy(this.target); return
    }
    const m = Math.hypot(i.x, i.y), top = i.fast ? BIRD.run : BIRD.walk
    this.fast = i.fast && m > 0.1
    // Quieta se agarra: ni resbala por la teja ni la empuja la pared.
    if (m < 0.1 && Math.hypot(this.vel.x, this.vel.z) < 0.05) { this.vel.set(0, 0, 0); return }
    this.want.set(Math.sin(camYaw), 0, Math.cos(camYaw)).multiplyScalar(i.y).addScaledVector(this.r, i.x).multiplyScalar(top)
    this.vel.x = damp(this.vel.x, this.want.x, 12, dt); this.vel.z = damp(this.vel.z, this.want.z, 12, dt); this.vel.y = 0
    if (m > 0.1) this.yaw += wrap(Math.atan2(this.want.x, this.want.z) - this.yaw) * (1 - Math.exp(-10 * dt))
    this.pos.addScaledVector(this.vel, dt)
    // El cuerpo choca un poco más arriba que las patas: así las tejas no la empujan de lado.
    this.o.copy(this.pos); this.o.y += 0.07; this.world.resolve(this.o, 0.1, this.n); this.pos.x = this.o.x; this.pos.z = this.o.z
    // Pegarse a la superficie: sube bordillos y tejas, y si se acaba el piso, echa a volar.
    this.o.copy(this.pos); this.o.y += 0.22
    const floor = this.world.raycast(this.o, DOWN, 0.75, this.hit)
    this.steep = floor && this.hit.normal.y < BIRD.standable * 0.8 ? this.steep + dt : 0
    if (floor && this.steep < 0.18) {
      this.pos.y = damp(this.pos.y, this.hit.point.y + BIRD.radius / Math.max(0.6, this.hit.normal.y), 25, dt)
      if (this.hit.normal.y > 0.35) this.groundNormal.lerp(this.hit.normal, 1 - Math.exp(-7 * dt)).normalize()
    } else { this.mode = 'vuelo'; this.air = 0.3; this.event = 'despegar' }
  }

  private takeoff() { this.mode = 'vuelo'; this.vel.y = BIRD.takeoff; this.vel.x *= 1.4; this.vel.z *= 1.4; this.air = BIRD.noLand; this.event = 'despegar' }

  private fly(dt: number, i: Intent) {
    const moving = Math.hypot(i.x, i.y) > 0.08 || Math.abs(i.up) > 0.08
    if (this.mode === 'posandose') {
      this.perching += dt
      this.want.subVectors(this.target, this.pos); const d = this.want.length()
      if ((moving && this.perching > 0.25) || this.perching > 12) this.mode = 'vuelo'
      else {
        // Llega por encima y baja al final, para no enredarse con el filo de la cornisa.
        const flat = Math.hypot(this.want.x, this.want.z); this.want.y += Math.min(0.9, flat * 0.35)
        this.want.normalize().multiplyScalar(Math.min(BIRD.cruise, 0.7 + d * 2.2))
        if (d < 0.16) { this.pos.copy(this.target); this.land(this.landing); return }
      }
    }
    if (this.mode !== 'posandose') {
      this.fast = i.fast && i.y > 0.1
      let s = this.fast ? BIRD.fast : BIRD.cruise
      if (i.y > 0) s *= this.f.y < 0 ? 1 - this.f.y * 0.45 : 1 - this.f.y * 0.35 // picar acelera, subir cuesta
      this.want.copy(this.f).multiplyScalar(i.y >= 0 ? i.y * s : i.y * BIRD.cruise * 0.45).addScaledVector(this.r, i.x * (this.fast ? 0.5 : 0.75) * BIRD.cruise)
      this.want.y += i.up * BIRD.vertical
      this.mode = moving ? 'vuelo' : 'quieta'
    } else this.fast = false
    const k = this.mode === 'posandose' ? 6 : !moving ? BIRD.brake : this.fast ? BIRD.accelFast : BIRD.accel
    const vy = this.vel.y
    this.vel.lerp(this.want, 1 - Math.exp(-k * dt))
    this.limits(dt)
    // Subpasos: nunca avanzar más de medio cuerpo sin mirar si hay pared.
    const n = Math.min(16, Math.max(1, Math.ceil((this.vel.length() * dt) / (BIRD.radius * 0.5))))
    for (let j = 0; j < n; j++) {
      this.pos.addScaledVector(this.vel, dt / n)
      if (!this.world.resolve(this.pos, BIRD.radius, this.n)) continue
      const into = this.vel.dot(this.n)
      // Ya está tocando y casi en el sitio: una paloma se acomoda, no exige el centímetro exacto.
      if (this.mode === 'posandose' && this.perching > 0.3 && this.pos.distanceTo(this.target) < 0.55) { this.land(this.landing); return }
      if (this.n.y > BIRD.standable && this.air <= 0 && this.vel.y <= 0.4 && (this.mode === 'posandose' || i.up < 0 || this.vel.length() < BIRD.cruise * 0.85 || this.f.y < -0.25)) { this.land(this.n); return }
      if (into < 0) this.vel.addScaledVector(this.n, -into)
    }
    // Seguro: entre columnas muy juntas la podrían empujar al otro lado del muro. Si pasó, se devuelve.
    this.want.subVectors(this.pos, this.prev); const gone = this.want.length()
    if (gone > 1e-3 && this.world.raycast(this.prev, this.want.divideScalar(gone), gone, this.inside)) { this.pos.copy(this.prev); this.vel.multiplyScalar(0.2).addScaledVector(this.inside.normal, 1.5) }
    const h = Math.hypot(this.vel.x, this.vel.z), before = this.yaw
    const face = h > 1.2 && i.y >= 0 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(this.f.x, this.f.z)
    if (this.mode !== 'posandose' || h > 0.5) this.yaw += wrap(face - this.yaw) * (1 - Math.exp(-(h > 1.2 ? 7 : 3.5) * dt))
    const rate = wrap(this.yaw - before) / dt
    this.roll = damp(this.roll, THREE.MathUtils.clamp(-rate * 0.055 * Math.min(h, 22), -1.15, 1.15), 5, dt)
    const slow = 1 - Math.min(1, h / 7)
    this.pitch = damp(this.pitch, Math.atan2(this.vel.y, Math.max(h, 5)) * (1 - slow * 0.6) + slow * 0.55, 5, dt)
    this.effort = damp(this.effort, THREE.MathUtils.clamp(slow + (this.vel.y - vy) * 0.4 + Math.max(0, this.vel.y) * 0.09 + (this.fast ? 0.35 : 0), 0, 1), 6, dt)
  }

  private land(n: THREE.Vector3) { this.settle = this.mode === 'posandose' ? 0.3 : 0; this.steep = 0; this.mode = 'suelo'; this.groundNormal.copy(n); this.vel.multiplyScalar(0.15); this.vel.y = 0; this.event = 'posar'; this.fast = false }

  /** El borde del mapa empuja de vuelta con suavidad, sin muro invisible. */
  private limits(dt: number) {
    const b = this.world.bounds, m = LIMITS.margin
    if (b.isEmpty()) return
    const push = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? hi - v : 0)
    this.vel.x += push(this.pos.x, b.min.x - m, b.max.x + m) * 2 * dt; this.vel.z += push(this.pos.z, b.min.z - m, b.max.z + m) * 2 * dt
    this.vel.y += push(this.pos.y, -1e9, LIMITS.ceiling) * 2 * dt
  }
}
