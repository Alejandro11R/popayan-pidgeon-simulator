import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { Bird } from './bird'
import { BASE, BIRD } from './config'
import { Condor } from './condor'
import type { World } from './world'
import { load } from './files'

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)
const _q = new THREE.Quaternion(), _a = new THREE.Quaternion()
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** Un esqueleto que se mueve en los ejes de la paloma: +X su izquierda, +Y arriba, +Z adelante. */
class Rig {
  root = new THREE.Group()
  private bones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion; frame: THREE.Quaternion; inv: THREE.Quaternion }>()
  constructor(scene: THREE.Object3D, tune: (m: THREE.MeshStandardMaterial) => void) {
    scene.updateMatrixWorld(true)
    scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; tune(m.material as THREE.MeshStandardMaterial) }
      if ((o as THREE.Bone).isBone && o.parent) { const frame = o.parent.getWorldQuaternion(new THREE.Quaternion()); this.bones.set(o.name.replace(/_\d+$/, ''), { bone: o, rest: o.quaternion.clone(), frame, inv: frame.clone().invert() }) }
    })
    this.root.add(scene)
  }
  /** Gira un hueso desde su reposo: x cabecea, y vira, z alabea. */
  turn(name: string, x: number, y = 0, z = 0) {
    const b = this.bones.get(name); if (!b) throw new Error(`Falta el hueso ${name}`)
    _q.setFromAxisAngle(Y, y).multiply(_a.setFromAxisAngle(Z, z)).multiply(_a.setFromAxisAngle(X, x))
    b.bone.quaternion.copy(b.inv).multiply(_q).multiply(b.frame).multiply(b.rest)
  }
}

function release(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    mesh.skeleton?.dispose()
    const m = mesh.material as THREE.MeshStandardMaterial
    m.map?.dispose(); m.roughnessMap?.dispose(); m.dispose()
  })
}

/** La paloma: una figura para el suelo y otra, de alas abiertas, para el vuelo. */
export class Pigeon {
  root = new THREE.Group()
  private condor: Condor | null = null
  private selected = false
  private disposed = false
  private walker: Rig | null = null; private flyer: Rig | null = null
  private phase = 0; private spread = 1; private stride = 0; private idle = 0; private bob = 0; private peck = 0; private glide = 0; private look = 0; private legs = 0; private fan = 0; private tuck = 0
  private q = new THREE.Quaternion(); private tilt = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ')
  /** Segundos que le quedan de levantar la cola. */
  private lift = 0
  poop() { this.lift = 0.35 }
  onFlap?: (force: number) => void

  async load(withCondor = false) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const model = (file: string) => load(`${BASE}/${file}`, (url) => loader.loadAsync(url))
    // La partida normal solo necesita las dos poses de la paloma.
    const [ground, air, condor] = await Promise.all([
      model('paloma-posada.glb'),
      model('paloma-volando.glb'),
      withCondor ? model('condor.glb?v=2') : null,
    ])
    if (this.disposed) { release(ground.scene); release(air.scene); if (condor) release(condor.scene); return }
    if (condor) {
      this.condor = new Condor(condor)
      this.root.add(this.condor.root)
    }
    this.walker = new Rig(ground.scene, (m) => { m.metalness = 0; m.roughness = 0.7; m.color.setScalar(1.25) })
    this.walker.root.scale.setScalar(0.38); this.walker.root.position.y = -BIRD.radius
    this.flyer = new Rig(air.scene, (m) => { m.metalness = 0; m.roughness = 0.8; m.side = THREE.DoubleSide; if (m.map) { m.transparent = false; m.alphaTest = 0.45; m.depthWrite = true } })
    this.flyer.root.scale.setScalar(0.92)
    this.root.add(this.walker.root, this.flyer.root)
  }

  selectCondor(on: boolean) {
    this.selected = on && !!this.condor
    this.condor?.reset()
  }

  get wide() { return this.selected }
  get flight() { return this.selected ? this.condor : null }

  update(dt: number, bird: Bird, at: THREE.Vector3, world?: World) {
    const { walker, flyer } = this; if (!walker || !flyer) return
    const ground = bird.mode === 'suelo', landing = bird.mode === 'posandose'
    this.root.position.copy(at); this.idle += dt; this.lift = Math.max(0, this.lift - dt)
    this.spread += ((ground ? 0 : 1) - this.spread) * ease(ground ? 11 : 9, dt)
    // Orientación: en el suelo sigue la inclinación del tejado.
    if (ground && this.wide) this.e.set(0, bird.yaw, 0)
    else this.e.set(-bird.pitch, bird.yaw, bird.roll)
    this.q.setFromEuler(this.e)
    if (ground) { this.tilt.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, bird.groundNormal); this.q.premultiply(_q.identity().slerp(this.tilt, this.wide ? 1 : 0.6)) }
    this.root.quaternion.slerp(this.q, ease(18, dt))
    if (this.flight && world) {
      this.flight.update(dt, bird, at, world, this.lift, this.onFlap)
      walker.root.visible = flyer.root.visible = false
      return
    }
    // Las patas van al plano donde pisa, no al eje del cuerpo: en un tejado no se entierran.
    if (ground) walker.root.position.copy(bird.groundNormal).multiplyScalar(-BIRD.radius).applyQuaternion(_q.copy(this.root.quaternion).invert())
    walker.root.visible = this.spread < 0.3; flyer.root.visible = !walker.root.visible
    if (flyer.root.visible) this.fly(dt, bird, flyer, landing); else this.walk(dt, bird, walker)
  }

  private fly(dt: number, bird: Bird, rig: Rig, landing: boolean) {
    const diving = bird.vel.y < -6 && bird.speed > 14, shut = 1 - this.spread
    // Aleteo: al planear descansa, al sostenerse quieta se esfuerza.
    const need = diving ? 0.02 : bird.fast ? 0.8 : Math.max(bird.effort, 0.3 + 0.25 * Math.sin(this.idle * 0.9))
    this.glide += (need - this.glide) * ease(5, dt)
    const last = this.phase, turn = Math.PI * 2; this.phase += dt * turn * (4 + this.glide * 4.2)
    if (this.glide > 0.18 && Math.floor(last / turn) !== Math.floor(this.phase / turn)) this.onFlap?.(this.glide)
    this.tuck += ((diving ? 0.8 : bird.fast ? 0.2 : 0) - this.tuck) * ease(6, dt)
    const amp = 0.07 + this.glide * 0.78, p = this.phase
    const arm = Math.sin(p) * amp, elbow = Math.sin(p - 0.7) * amp, hand = Math.sin(p - 1.3) * amp
    // Al subir, la mano se recoge; al bajar, se abre y empuja.
    const up = Math.max(0, Math.cos(p - 0.5)) * this.glide, fold = this.tuck + shut * 1.3
    for (const [s, k] of [['L', 1], ['R', -1]] as const) {
      const bank = bird.roll * k * -0.12
      rig.turn(`Wing${s}`, -Math.cos(p) * this.glide * 0.28, k * (fold * 0.35 + up * 0.12), k * (0.1 + arm * 0.8 + bank - shut * 0.3))
      rig.turn(`Wing001${s}`, 0, k * (-fold * 0.15 - up * 0.18), k * (elbow * 0.4 - 0.04))
      rig.turn(`Wing002${s}`, 0, k * (fold * 1.05 + up * 0.6), k * (hand * 0.5 - 0.02 + this.tuck * 0.05))
      rig.turn(`w_feather001${s}`, 0, k * fold * 0.3, k * hand * 0.25)
    }
    this.fan += ((landing ? 0.8 : bird.effort * 0.55) - this.fan) * ease(7, dt)
    rig.turn('spine', this.fan * 0.5 + bird.pitch * 0.15 + Math.sin(p) * this.glide * -0.07 - Math.sin((this.lift / 0.35) * Math.PI) * 0.35, 0, bird.roll * -0.25)
    rig.turn('t_featherL', 0, this.fan * -0.3); rig.turn('t_featherR', 0, this.fan * 0.3)
    // La cabeza se queda nivelada aunque el cuerpo se incline.
    rig.turn('spine006', bird.pitch * 0.3, 0, -bird.roll * 0.2); rig.turn('neck001', bird.pitch * 0.25, 0, -bird.roll * 0.2); rig.turn('head', bird.pitch * 0.25 + Math.sin(p) * this.glide * 0.05, 0, -bird.roll * 0.2)
    this.legs += ((landing ? -0.45 : 1.15 - bird.effort * 0.45) - this.legs) * ease(8, dt)
    for (const s of ['L', 'R']) { rig.turn(`thigh${s}`, this.legs); rig.turn(`foot${s}`, landing ? -0.2 : 0.5) }
    rig.root.position.y = Math.sin(p) * -0.022 * this.glide
  }

  private walk(dt: number, bird: Bird, rig: Rig) {
    // Caminar: la cabeza se queda clavada en el aire y luego alcanza al cuerpo.
    const v = bird.speed; this.stride += v * dt * 8.5
    const st = this.stride % 1, step = Math.floor(this.stride) % 2, lock = Math.min(1, v * 2)
    this.bob += (lock * (st < 0.72 ? 0.5 - st / 0.72 : -0.5 + (st - 0.72) / 0.28) - this.bob) * ease(40, dt)
    const still = v < 0.08; if (still && this.peck <= 0 && Math.random() < dt * 0.22) this.peck = 1.1
    this.peck = still ? Math.max(0, this.peck - dt) : 0
    const pk = Math.sin(Math.min(1, this.peck / 1.1) * Math.PI) ** 2, breath = Math.sin(this.idle * 2.6) * 0.012
    const glance = still ? Math.round(Math.sin(this.idle * 0.7) * 1.6 + Math.sin(this.idle * 1.9) * 0.7) * 0.45 : 0
    this.look += (glance * (1 - pk) - this.look) * ease(16, dt)
    const strain = Math.sin((this.lift / 0.35) * Math.PI), lean = pk * 0.55 + breath + strain * 0.22
    rig.turn('Chicken_ROOTSHJnt', lean)
    rig.turn('Chicken_Neck_01_01SHJnt', this.bob * 0.55 + pk * 0.75, this.look * 0.25)
    rig.turn('Chicken_Neck_01_02SHJnt', this.bob * 0.15 + pk * 0.45, this.look * 0.35)
    rig.turn('Chicken_Neck_01_03SHJnt', -this.bob * 0.7 - pk * 0.1, this.look * 0.5)
    rig.turn('Chicken_Tail_01_01SHJnt', -lean * 0.6 + strain * 0.5 + Math.sin(st * Math.PI * 2) * 0.03 * lock)
    for (const [i, s] of (['l', 'r'] as const).entries()) {
      const swing = step === i, a = (swing ? -1 : 1) * Math.cos(st * Math.PI) * 0.5 * lock, lift = swing ? Math.sin(st * Math.PI) * lock : 0
      rig.turn(`Chicken_${s}_Leg_HipSHJnt`, a - lean - lift * 0.35); rig.turn(`Chicken_${s}_Leg_KneeSHJnt`, lift * 0.9); rig.turn(`Chicken_${s}_Leg_AnkleSHJnt`, -a - lift * 0.3)
    }
  }

  dispose() { this.disposed = true; this.condor?.dispose(); release(this.root) }
}
