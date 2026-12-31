import * as THREE from 'three'
import type { Bird } from './bird'
import { BIRD } from './config'
import { LANDMARKS } from './landmarks'
import type { Hit, World } from './world'

const LIVE = 24, STAINS = 240, COOLDOWN = 0.16, UP = new THREE.Vector3(0, 1, 0)
type Drop = { pos: THREE.Vector3; vel: THREE.Vector3; age: number }
/** `almost`: si no contó, el sitio sin bautizar más cercano y los metros que faltaron. `place`: el sitio de interés al que le cayó, si le cayó a alguno; `fresh`, si es la primera vez. */
export type Splat = { place: string | null; fresh: boolean; far: number; almost: { name: string; meters: number } | null }

/** Lo que hacen las palomas: una gota que hereda el vuelo, cae y deja mancha donde toque. */
export class Poop {
  group = new THREE.Group()
  /** Cuántas van y a qué sitios les cayó. Quien juega puede traerlos de otra visita. */
  count = 0; places = new Set<string>()
  onSplat?: (s: Splat) => void
  /** Le cayó a la estatua: recibe la velocidad y una mancha suelta para llevársela puesta. */
  onStatue?: (vel: THREE.Vector3, stain?: THREE.Object3D) => void
  atFeet?: (p: THREE.Vector3) => boolean
  private drops: Drop[] = []; private wait = 0; private next = 0; private stains: THREE.InstancedMesh; private falling: THREE.InstancedMesh; private map = paint()
  private hit: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private d = new THREE.Vector3(); private x = new THREE.Vector3(); private y = new THREE.Vector3()

  constructor() {
    this.stains = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ map: this.map, alphaTest: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), STAINS)
    this.falling = new THREE.InstancedMesh(new THREE.SphereGeometry(0.034, 8, 6), new THREE.MeshLambertMaterial({ color: 0xf3f1e6 }), LIVE)
    for (const mesh of [this.stains, this.falling]) { mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh) }
  }

  /** Suelta una. Devuelve falso si todavía no se puede. */
  drop(bird: Bird): boolean {
    if (this.wait > 0 || this.drops.length >= LIVE) return false
    this.wait = COOLDOWN
    // Sale por debajo de la cola y un poco hacia atrás, con el impulso que traía.
    const back = this.d.set(-Math.sin(bird.yaw), 0, -Math.cos(bird.yaw))
    this.drops.push({ pos: bird.pos.clone().addScaledVector(back, 0.1).addScaledVector(UP, bird.mode === 'suelo' ? 0.02 : -0.06), vel: bird.vel.clone().addScaledVector(back, 0.7).addScaledVector(UP, -0.6), age: 0 })
    this.count++
    return true
  }

  step(dt: number, world: World) {
    this.wait = Math.max(0, this.wait - dt)
    this.drops = this.drops.filter((p) => {
      p.age += dt; p.vel.y -= BIRD.gravity * dt; p.vel.multiplyScalar(1 - 0.12 * dt)
      const go = p.vel.length() * dt; this.d.copy(p.vel).normalize()
      if (world.raycast(p.pos, this.d, go, this.hit)) { this.stain(p); return false }
      p.pos.addScaledVector(p.vel, dt)
      return p.age < 12 && p.pos.y > -60
    })
  }

  private stain(p: Drop) {
    const { point, normal } = this.hit, wall = 1 - Math.abs(normal.y)
    // En un muro la mancha escurre hacia abajo; en el piso queda en cualquier dirección.
    this.y.copy(UP).addScaledVector(normal, -normal.y)
    if (wall < 0.3 || this.y.lengthSq() < 1e-4) { const a = Math.random() * Math.PI * 2; this.y.set(Math.cos(a), 0, Math.sin(a)); this.y.addScaledVector(normal, -this.y.dot(normal)) }
    this.y.normalize(); this.x.crossVectors(this.y, normal).normalize()
    const size = (0.34 + Math.min(0.42, p.vel.length() * 0.015)) * (0.8 + Math.random() * 0.45)
    this.m.makeBasis(this.x, this.y, this.s.copy(normal)); this.m.scale(this.s.set(size, size * (1 + wall * 0.9), 1))
    this.m.setPosition(this.d.copy(point).addScaledVector(normal, 0.012).addScaledVector(this.y, -size * wall * 0.35))
    if (this.hit.tag === 'estatua' && this.onStatue) {
      const own = new THREE.Mesh(this.stains.geometry, this.stains.material); this.m.decompose(own.position, own.quaternion, own.scale); own.receiveShadow = true
      this.onStatue(p.vel, own)
    } else {
      if (this.atFeet?.(point)) this.onStatue?.(p.vel)
      this.stains.setMatrixAt(this.next, this.m); this.stains.instanceMatrix.needsUpdate = true
      this.next = (this.next + 1) % STAINS; this.stains.count = Math.max(this.stains.count, this.next || STAINS)
    }
    let place: string | null = null, near = 0, almost: Splat['almost'] = null, miss = 40
    for (const l of LANDMARKS) {
      // Lo que falta para contar: 24 m alrededor del sitio o 14 m alrededor de su fachada.
      const gap = Math.min(Math.hypot(l.x - point.x, l.z - point.z) - 24, l.view ? Math.hypot(l.view[3] - point.x, l.view[5] - point.z) - 14 : Infinity)
      if (gap < near) { near = gap; place = l.name }
      if (gap < miss && !this.places.has(l.name)) { miss = gap; almost = { name: l.name, meters: Math.max(1, Math.ceil(gap)) } }
    }
    const fresh = place !== null && !this.places.has(place); if (place) this.places.add(place)
    this.onSplat?.({ place, fresh, far: p.age, almost: place ? null : almost })
  }

  draw() {
    this.falling.count = this.drops.length
    this.drops.forEach((p, i) => { const v = p.vel.length(); this.m.compose(p.pos, this.q.setFromUnitVectors(UP, this.d.copy(p.vel).divideScalar(v || 1)), this.s.set(1, 1 + Math.min(2.5, v * 0.12), 1)); this.falling.setMatrixAt(i, this.m) })
    if (this.drops.length) this.falling.instanceMatrix.needsUpdate = true
  }

  /** Vaciar el álbum: vuelve a empezar la cuenta. */
  forget() { this.places.clear(); this.count = 0 }
  /** Al cambiar de mapa las manchas quedarían flotando. */
  clear() { this.drops = []; this.next = this.stains.count = this.falling.count = 0 }
  dispose() { this.map.dispose(); for (const mesh of [this.stains, this.falling]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose() } }
}

/** La mancha: un charco blanco con salpicaduras y el centro verdoso. */
function paint() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  // El borde transparente también es claro, para que al alejarse no se le vea un filo negro.
  g.fillStyle = 'rgba(240,238,226,0.01)'; g.fillRect(0, 0, 128, 128)
  const blob = (x: number, y: number, r: number, rough: number) => {
    g.beginPath()
    for (let i = 0; i <= 22; i++) { const a = ((i % 22) / 22) * Math.PI * 2, k = r * (1 + rough * (Math.sin(a * 3 + x) * 0.5 + Math.sin(a * 7 + y) * 0.35)); g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k) }
    g.fill()
  }
  // Dos pasadas: primero el borde oscuro, luego la cal. Sin él no se vería en una ciudad blanca.
  for (const [color, grow] of [['#77745a', 2.6], ['#fbfaf2', 0]] as const) {
    seed = 7; g.fillStyle = color; blob(64, 56, 29 + grow, 0.32)
    for (let i = 0; i < 15; i++) { const a = rnd() * 6.283, r = 36 + rnd() * 20; blob(64 + Math.cos(a) * r, 60 + Math.sin(a) * r, 2.2 + rnd() * 4 + grow * 0.6, 0.2) }
    g.fillRect(52 - grow / 2, 70, 7 + grow, 34); blob(55.5, 104, 5.5 + grow / 2, 0.1); g.fillRect(71 - grow / 2, 66, 6 + grow, 26); blob(74, 92, 4.5 + grow / 2, 0.1)
  }
  g.fillStyle = '#bdbd95'; blob(61, 55, 17, 0.35); g.fillStyle = '#6f6f4a'; blob(59, 53, 10, 0.4); g.fillStyle = '#43452f'; blob(57, 52, 5, 0.4)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
