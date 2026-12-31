import * as THREE from 'three'
import { CAMERA } from './config'
import type { Bird } from './bird'
import type { Intent } from './input'
import type { Hit, World } from './world'

/** Cámara al hombro: se gira a mano, se aleja con la velocidad y no atraviesa muros. */
export class Follow {
  cam: THREE.PerspectiveCamera
  yaw = 0; pitch = -0.08
  viewportHeight = 800
  dir = new THREE.Vector3()
  private dist = CAMERA.fly; private lift = 0.26; private focus = new THREE.Vector3(); private back = new THREE.Vector3(); private roll = 0; private peek = 0; private sidestep = 0
  private landed = 0; private swing: { yaw: number; pitch: number } | null = null
  private hit: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }
  constructor(aspect: number, private readonly touch = false) { this.cam = new THREE.PerspectiveCamera(CAMERA.fov, aspect, CAMERA.near, CAMERA.far) }
  look(i: Intent) { if (i.lookX || i.lookY) this.swing = null; this.yaw -= i.lookX; this.pitch = THREE.MathUtils.clamp(this.pitch - i.lookY, -1.45, 1.35) }
  update(dt: number, at: THREE.Vector3, bird: Bird, world: World, wide = false) {
    const k = 1 - Math.exp(-4 * dt), ground = bird.mode === 'suelo', q = THREE.MathUtils.clamp((bird.speed - 11) / 20, 0, 1)
    let distance = ground ? CAMERA.ground : THREE.MathUtils.lerp(CAMERA.fly, CAMERA.fast, q)
    let targetLift = this.touch ? (ground ? 0.08 : 0.16) : (ground ? 0.16 : 0.3)
    if (wide) {
      // Caben los 3,08 m de ala a ala incluso con el celular en vertical.
      const halfWidth = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2)) * this.cam.aspect
      distance = ground ? Math.max(1.34, 0.54 / halfWidth) : Math.max(3.05 + 0.7 * q, 2.04 / halfWidth)
      // Dejar libre la franja inferior de los mandos también al bajar el ala.
      const compact = this.touch ? 0 : 1 - THREE.MathUtils.smoothstep(this.viewportHeight, 460, 800)
      if (!ground) distance += 0.65 * compact
      targetLift = ground ? 0.19 : distance * (this.touch ? 0.085 : 0.038 - compact * 0.09)
    }
    this.dist += (distance - this.dist) * k
    this.lift += (targetLift - this.lift) * k
    // Al posarse de cara a un muro, la cámara gira sola hacia donde hay campo; mover el ratón manda.
    const before = this.landed
    this.landed = ground ? this.landed + dt : 0
    if (!ground) this.swing = null
    else if (before < 0.4 && this.landed >= 0.4) this.swing = this.open(at, world) // ya se acomodó
    if (this.swing !== null) {
      const turn = Math.atan2(Math.sin(this.swing.yaw - this.yaw), Math.cos(this.swing.yaw - this.yaw)), tilt = this.swing.pitch - this.pitch
      this.yaw += turn * k; this.pitch += tilt * k
      if (Math.abs(turn) + Math.abs(tilt) < 0.02) this.swing = null
    }
    this.dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
    if (wide && !ground) this.inFlight(at, world, k)
    else this.standardView(at, world, ground, k)
    this.roll += (bird.roll * 0.16 - this.roll) * k
    this.cam.up.set(0, 1, 0); this.cam.lookAt(this.focus); this.cam.rotateZ(-this.roll)
    const fov = THREE.MathUtils.lerp(CAMERA.fov, CAMERA.fovFast, q)
    if (Math.abs(fov - this.cam.fov) > 0.05) { this.cam.fov += (fov - this.cam.fov) * k; this.cam.updateProjectionMatrix() }
  }
  private standardView(at: THREE.Vector3, world: World, ground: boolean, k: number) {
    this.sidestep = 0
    this.focus.copy(at); this.focus.y += this.lift
    // Posada en un rincón: si atrás no hay campo, la cámara se asoma por encima.
    let want = 0
    const reach = (p: number) => {
      const a = THREE.MathUtils.clamp(this.pitch - p, -1.5, 1.35); this.back.set(-Math.sin(this.yaw) * Math.cos(a), -Math.sin(a), -Math.cos(this.yaw) * Math.cos(a))
      return world.raycast(this.focus, this.back, this.dist + 0.2, this.hit) ? Math.max(0.35, this.hit.distance - 0.2) : this.dist
    }
    if (ground) for (let p = 0, best = 0; p < 1.5; p += 0.3) { const r = reach(p); if (r > best + 0.1) { best = r; want = p } if (r > this.dist * 0.76) break }
    this.peek += (want - this.peek) * k
    const d = reach(this.peek)
    this.cam.position.copy(this.focus).addScaledVector(this.back, d)
    this.focus.y -= this.lift * (1 - d / this.dist)
    this.focus.addScaledVector(this.peek > 0.02 ? this.back : this.dir, this.peek > 0.02 ? -10 : 10)
  }

  /** Comprobar la línea desde el ave. El punto elevado de la cámara puede quedar encima de una rama. */
  private inFlight(at: THREE.Vector3, world: World, k: number) {
    // La cámara puede esquivar una rama o el canto de un portal sin cambiar el rumbo del ave.
    const reach = (peek: number, side: number) => {
      const pitch = THREE.MathUtils.clamp(this.pitch - peek, -1.5, 1.35), yaw = this.yaw + side
      this.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      this.back.copy(this.dir).multiplyScalar(-this.dist)
      this.back.y += this.lift
      const length = this.back.length()
      this.back.multiplyScalar(1 / length)
      return world.raycast(at, this.back, length + 0.16, this.hit) ? Math.max(0.08, this.hit.distance - 0.16) : length
    }
    let tilt = this.peek * (1 - k), side = this.sidestep * (1 - k)
    let d = reach(tilt, side)
    if (d < this.dist * 0.81) {
      const step = Math.min(0.11, k * 0.85)
      const probe = (p: number, s: number) => {
        if (d > this.dist * 0.88 || Math.abs(p) > 0.72 || Math.abs(s) > 0.32) return
        const r = reach(p, s)
        if (r > d + 0.06) { tilt = p; side = s; d = r }
      }
      probe(this.peek, this.sidestep)
      probe(this.peek - step, this.sidestep)
      probe(this.peek + step, this.sidestep)
      probe(this.peek, this.sidestep - step)
      probe(this.peek, this.sidestep + step)
      d = reach(tilt, side)
    }
    this.peek = tilt; this.sidestep = side
    this.cam.position.copy(at).addScaledVector(this.back, d)
    this.focus.copy(this.cam.position).addScaledVector(this.dir, 10)
  }

  /** El giro más corto con espacio para la cámara, o null si ya lo hay. */
  private open(at: THREE.Vector3, world: World) {
    this.focus.copy(at); this.focus.y += 0.2
    let best = 0, found: { yaw: number; pitch: number } | null = null
    for (const pitch of [this.pitch, -0.3, -0.7, -1.1]) for (let n = 0; n < 16; n++) {
      const y = this.yaw + Math.ceil(n / 2) * (n % 2 ? 1 : -1) * (Math.PI / 8), c = Math.cos(pitch)
      this.back.set(-Math.sin(y) * c, -Math.sin(pitch), -Math.cos(y) * c)
      const room = world.raycast(this.focus, this.back, 1.45, this.hit) ? this.hit.distance : 1.45
      if (room > best + 0.1) { best = room; found = { yaw: y, pitch } }
      if (best >= 1.2) return found
    }
    return found
  }
}
