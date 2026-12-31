import * as THREE from 'three'
import type { Hit } from './world'

const Z = new THREE.Vector3(0, 0, 1)
/** La mira fijada: se cierra de golpe sobre el sitio, suelta una onda y se queda ahí hasta que la paloma llega. */
export class Aim {
  group = new THREE.Group()
  private spin = new THREE.Group(); private wave: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>
  private paint = new THREE.MeshBasicMaterial({ color: 0xf5b731, transparent: true, depthTest: false, side: THREE.DoubleSide }); private edge = new THREE.MeshBasicMaterial({ color: 0x1b222c, transparent: true, depthTest: false, side: THREE.DoubleSide })
  private t = 0; private seen = 0
  constructor() {
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, order: number) => { const o = new THREE.Mesh(g, m); o.renderOrder = order; o.frustumCulled = false; to.add(o) }
    // Cuatro arcos que se cierran, y el punto donde cae.
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.3; add(this.spin, new THREE.RingGeometry(0.2, 0.29, 16, 1, a - 0.03, 1.03), this.edge, 6); add(this.spin, new THREE.RingGeometry(0.215, 0.275, 16, 1, a, 0.97), this.paint, 7) }
    add(this.group, new THREE.CircleGeometry(0.085, 24), this.edge, 6); add(this.group, new THREE.CircleGeometry(0.065, 24), this.paint, 7)
    this.wave = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.29, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, side: THREE.DoubleSide })); this.wave.renderOrder = 6; this.wave.frustumCulled = false
    this.group.add(this.spin, this.wave); this.group.visible = false
  }
  start() { this.t = 0; this.seen = 1 }
  update(dt: number, on: boolean, at: Hit, cam: THREE.Camera) {
    this.t += dt; if (!on) this.seen = Math.max(0, this.seen - dt * 4)
    this.group.visible = this.seen > 0; if (!this.group.visible) return
    this.group.position.copy(at.point).addScaledVector(at.normal, 0.03); this.group.quaternion.setFromUnitVectors(Z, at.normal)
    this.group.scale.setScalar(Math.max(0.6, at.point.distanceTo(cam.position) * 0.17))
    const q = Math.min(1, this.t / 0.28), shut = 1 - (1 - q) ** 3, over = 1 + 1.6 * (1 - shut) - 0.18 * Math.sin(q * Math.PI)
    this.spin.scale.setScalar(over * (1 + 0.05 * Math.sin(this.t * 6) * q)); this.spin.rotation.z = (1 - shut) * 1.6 + this.t * 0.5
    const w = Math.min(1, Math.max(0, this.t - 0.14) / 0.5); this.wave.scale.setScalar(1 + w * 2.4); this.wave.material.opacity = (1 - w) * 0.9 * +(w > 0) * this.seen
    this.paint.opacity = this.seen; this.edge.opacity = 0.55 * this.seen
  }
}
