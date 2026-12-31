import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
import { BASE } from './config'
import type { Collider, World } from './world'
import { load } from './files'

/** El pedestal del Morro de Tulcán: centro de su cara de arriba y hacia dónde mira la estatua, a la ciudad. */
const TOP = new THREE.Vector3(745.8, 53.6, -351.6), YAW = (158 * Math.PI) / 180
/** Medio ancho de la base, por donde bascula, y cota de la explanada (contada desde el pedestal) donde cae. */
const EDGE = 0.42, GROUND = 48.78 - 53.6, G = 9.8, PUFFS = 34

/**
 * Sebastián de Belalcázar a caballo, que el pueblo Misak tumbó el 16 de septiembre de 2020.
 * Una sola cagada la tumba: bascula sobre el borde de la base, cae de cabeza en la explanada y se acuesta de lado.
 */
export class Statue {
  group = new THREE.Group()
  state: 'ausente' | 'en pie' | 'cayendo' | 'en el suelo' = 'ausente'
  onHit?: (heavy: boolean) => void
  onDown?: () => void
  private body = new THREE.Group(); private mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  private points: THREE.Vector3[] = []; private collider?: Collider
  private side = 1; private t = 0; private angle = 0; private spin = 0; private phase: 'basculando' | 'en el aire' | 'acostándose' = 'basculando'
  private pos = new THREE.Vector3(); private vel = new THREE.Vector3(); private rest = Math.PI / 2; private turn = 0
  private dust: THREE.InstancedMesh; private puffs: { p: THREE.Vector3; v: THREE.Vector3; age: number; size: number }[] = []
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3()

  constructor(private world: World) {
    this.group.position.copy(TOP); this.group.rotation.y = YAW; this.group.visible = false
    this.dust = new THREE.InstancedMesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: 0xd3c7b2, map: haze(), transparent: true, opacity: 0.8, depthWrite: false }), PUFFS)
    this.dust.count = 0; this.dust.frustumCulled = false
    this.group.add(this.body, this.dust)
  }

  async load() {
    const gltf = await load(`${BASE}/belalcazar.glb`, (u) => new GLTFLoader().loadAsync(u))
    gltf.scene.updateMatrixWorld(true)
    gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> })
    const mesh = this.mesh; if (!mesh) return
    mesh.geometry.applyMatrix4(mesh.matrixWorld); mesh.removeFromParent(); mesh.position.set(0, 0, 0); mesh.quaternion.identity(); mesh.scale.setScalar(1)
    mesh.material = new THREE.MeshStandardMaterial({ color: 0x857e60, metalness: 0.12, roughness: 0.46, vertexColors: true })
    mesh.castShadow = mesh.receiveShadow = true; this.body.add(mesh)
    // Unos cientos de puntos bastan para saber dónde toca el piso.
    const a = mesh.geometry.attributes.position, jump = Math.max(1, Math.floor(a.count / 700))
    for (let i = 0; i < a.count; i += jump) this.points.push(new THREE.Vector3().fromBufferAttribute(a, i))
  }

  /** De nuevo en su pedestal. El escaneo original no tiene pedestal: ahí no sale. */
  reset(present: boolean) {
    for (const o of [...this.body.children]) if (o !== this.mesh) this.body.remove(o)
    const on = present && !!this.mesh
    this.state = on ? 'en pie' : 'ausente'; this.group.visible = on
    this.body.position.set(0, 0, 0); this.body.rotation.set(0, 0, 0); this.puffs = []; this.dust.count = 0
    this.collide(on)
  }

  private collide(on: boolean) {
    if (this.collider) this.world.extra.delete(this.collider)
    this.collider = undefined
    if (!on || !this.mesh) return
    this.group.updateMatrixWorld(true)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', (this.mesh.geometry.attributes.position as THREE.BufferAttribute).clone()); g.setIndex(this.mesh.geometry.index!.clone()); g.applyMatrix4(this.body.matrixWorld)
    const bvh = new MeshBVH(g)
    this.collider = { bvh, box: bvh.getBoundingBox(new THREE.Box3()), tag: 'estatua' }
    this.world.extra.add(this.collider)
  }

  /** ¿Cayó a sus pies, sobre el pedestal? También vale: no hay que ser tan estrictos. */
  atFeet(p: THREE.Vector3) { return this.state === 'en pie' && p.y > TOP.y - 0.3 && Math.hypot(p.x - TOP.x, p.z - TOP.z) < 2.2 }

  /** Le cayó una. `stain` ya está en el mundo: si le dio a ella, se le pega para que caiga con ella. */
  topple(vel: THREE.Vector3, stain?: THREE.Object3D) {
    if (stain) { this.group.updateMatrixWorld(true); this.body.attach(stain) }
    if (this.state !== 'en pie') return
    const right = this.v.copy(vel).applyQuaternion(this.q.copy(this.group.quaternion).invert()).z
    this.side = Math.abs(right) > 0.4 ? Math.sign(right) : Math.random() < 0.5 ? 1 : -1
    this.state = 'cayendo'; this.phase = 'basculando'; this.t = 0; this.angle = 0.02; this.spin = 0; this.turn = 0
    // Se acuesta en la postura más baja que encuentre cerca de quedar de lado.
    let low = Infinity
    for (let a = 1.3; a < 2; a += 0.02) { const h = this.v.set(0, 1.55, 0).applyAxisAngle(X, a * this.side).y - this.lowest(a); if (h < low) { low = h; this.rest = a } }
    this.collide(false); this.puff(0, 0, 0, 6, 0.5)
  }

  private lowest(angle: number) {
    const c = Math.cos(angle), s = Math.sin(angle) * this.side; let y = Infinity
    for (const p of this.points) y = Math.min(y, p.y * c - p.z * s)
    return y
  }

  step(dt: number) {
    if (this.state !== 'cayendo') return
    this.t += dt
    const { side } = this
    if (this.phase === 'basculando') {
      if (this.t < 0.45) this.angle = 0.02 + 0.02 * Math.sin(this.t * 34) * (1 - this.t)      // primero tiembla
      else { this.spin += 4.6 * Math.sin(this.angle + 0.13) * dt; this.angle += this.spin * dt }
      const k = this.angle
      // Gira sobre el borde de la base, que resbala hacia afuera a medida que se vence.
      this.pos.set(0, EDGE * Math.sin(k), side * (EDGE - EDGE * Math.cos(k) + 0.75 * THREE.MathUtils.smoothstep(k, 0.5, 1.35)))
      // Al sur hay gradas al pie: para ese lado cae más lejos.
      if (k > 1.32) { this.phase = 'en el aire'; this.vel.set(0, 0.2, side * (side > 0 ? 2.1 : 3)) }
    } else if (this.phase === 'en el aire') {
      this.vel.y -= G * dt; this.pos.addScaledVector(this.vel, dt); this.spin = Math.max(0.55, this.spin - 1.6 * dt); this.angle += this.spin * dt; this.turn += 0.22 * dt
      const floor = GROUND - this.lowest(this.angle)
      if (this.pos.y <= floor) { this.pos.y = floor; this.phase = 'acostándose'; this.spin = 0; this.thud(true) }
    } else {
      // Queda clavada de cabeza un instante y se desploma sobre el costado, con un rebote.
      this.spin += (this.rest - this.angle) * 13 * dt; this.angle += this.spin * dt
      if ((this.rest - this.angle) * this.spin > 0 ? false : Math.abs(this.angle - this.rest) < 0.4 && this.spin < 0 && this.angle <= this.rest) {
        this.angle = this.rest
        if (this.spin < -0.35) { this.thud(false); this.spin *= -0.24 } else this.land()
      }
      if (this.t > 9) this.land()
      this.pos.y = GROUND - this.lowest(this.angle)
    }
    this.body.position.copy(this.pos); this.body.quaternion.setFromAxisAngle(X, this.angle * side).premultiply(this.q.setFromAxisAngle(Y, this.turn))
  }

  private land() {
    this.angle = this.rest; this.pos.y = GROUND - this.lowest(this.angle); this.state = 'en el suelo'
    this.body.position.copy(this.pos); this.body.quaternion.setFromAxisAngle(X, this.angle * this.side).premultiply(this.q.setFromAxisAngle(Y, this.turn))
    this.collide(true); this.onDown?.()
  }

  private thud(heavy: boolean) {
    this.puff(0, GROUND, this.pos.z + this.side * 1.6, heavy ? 18 : 14, heavy ? 1.25 : 0.95); this.onHit?.(heavy)
  }

  private puff(x: number, y: number, z: number, n: number, force: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 1.5
      this.puffs.push({ p: new THREE.Vector3(x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r), v: new THREE.Vector3(Math.cos(a) * 2.4 * force, 0.5 + Math.random() * force, Math.sin(a) * 2.4 * force), age: 0, size: (0.25 + Math.random() * 0.4) * force })
    }
    this.puffs = this.puffs.slice(-PUFFS)
  }

  draw(dt: number, camera: THREE.Camera) {
    if (!this.puffs.length) return
    // El polvo siempre de frente a quien mira.
    this.q.copy(this.group.quaternion).invert().multiply(camera.quaternion)
    this.puffs = this.puffs.filter((p) => (p.age += dt) < 2.2)
    this.puffs.forEach((p, i) => {
      p.v.multiplyScalar(Math.exp(-2.2 * dt)); p.p.addScaledVector(p.v, dt)
      const k = p.age / 2.2
      this.dust.setMatrixAt(i, this.m.compose(p.p, this.q, this.s.setScalar(p.size * (0.5 + 1.5 * Math.sqrt(k)) * (1 - k * k))))
    })
    this.dust.count = this.puffs.length; this.dust.instanceMatrix.needsUpdate = true
  }

  dispose() { this.mesh?.geometry.dispose(); this.mesh?.material.dispose(); this.dust.geometry.dispose(); const d = this.dust.material as THREE.MeshBasicMaterial; d.map?.dispose(); d.dispose(); this.dust.dispose() }
}
/** Una nubecita de borde difuso. */
function haze() {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,0.8)'); r.addColorStop(0.45, 'rgba(255,255,255,0.38)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0)
