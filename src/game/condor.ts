import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Bird } from './bird'
import type { Intent } from './input'
import type { Follow } from './follow'
import { BIRD } from './config'
import type { Hit, World } from './world'

const DOWN = new THREE.Vector3(0, -1, 0)
const smooth = THREE.MathUtils.smoothstep
const TAU = 2 * Math.PI

/** Superpone el timón de cola, cuello y puntas a los clips, sin acumular rotación. */
class Joint {
  private bone: THREE.Object3D
  private saved: THREE.Quaternion
  private axes: THREE.Quaternion
  private inverse: THREE.Quaternion
  private rot = new THREE.Quaternion()
  private euler = new THREE.Euler()

  constructor(model: THREE.Group, name: string) {
    const bone = model.getObjectByName(name)
    if (!bone?.parent) throw new Error('Falta la articulación ' + name)
    this.bone = bone
    this.saved = bone.quaternion.clone()
    this.axes = bone.parent.getWorldQuaternion(new THREE.Quaternion())
    this.inverse = this.axes.clone().invert()
  }

  restore() { this.bone.quaternion.copy(this.saved) }
  turn(x: number, y: number, z: number) {
    this.saved.copy(this.bone.quaternion)
    this.rot.setFromEuler(this.euler.set(x, y, z)).premultiply(this.inverse).multiply(this.axes)
    this.bone.quaternion.premultiply(this.rot)
  }
}

/** El mismo jugador, con el esqueleto y los vuelos del águila de Unity adaptados al cóndor. */
export class Condor {
  readonly root = new THREE.Group()
  private model: THREE.Group
  private mixer: THREE.AnimationMixer
  private glide: THREE.AnimationAction
  private beat: THREE.AnimationAction
  private perch: THREE.AnimationAction
  private walk: THREE.AnimationAction
  private tuck: THREE.AnimationAction
  private reach = new THREE.Vector3()
  private origin = new THREE.Vector3()
  private narrow = 0
  private hit: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }
  private elapsed = 0
  private folded = 0
  private effort = 0
  private stepping = 0
  private tail: Joint
  private head: Joint
  private left: Joint
  private right: Joint
  private bank = 0
  private burst = 0
  private gliding = false
  private launching = false

  constructor(asset: GLTF) {
    this.model = asset.scene
    this.tail = new Joint(this.model, 'Bone004')
    this.head = new Joint(this.model, 'Bone003')
    this.left = new Joint(this.model, 'Bone014')
    this.right = new Joint(this.model, 'Bone009')
    this.mixer = new THREE.AnimationMixer(this.model)
    const play = (name: string) => {
      const clip = THREE.AnimationClip.findByName(asset.animations, name)
      if (!clip) throw new Error('Falta la animación del cóndor ' + name)
      return this.mixer.clipAction(clip).play()
    }
    this.glide = play('Glide')
    this.beat = play('Fly')
    this.perch = play('Idle')
    this.walk = play('Walk')
    this.tuck = play('Tuck')
    this.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.frustumCulled = false }
    })
    this.root.add(this.model)
    this.reset()
  }

  reset() {
    this.root.visible = false
    this.elapsed = this.effort = this.folded = this.stepping = this.narrow = 0
    this.cancel()
    this.launching = true
    this.beat.time = 0.2
    this.walk.time = 0
  }

  stopImpulse() { this.burst = 0; this.launching = false }

  cancel() {
    this.stopImpulse()
    this.bank = 0
    this.gliding = false
  }

  /** Avanzar conserva la altura aunque se mire abajo. Los giros describen arcos, incluso con una sola tecla. */
  steer(dt: number, i: Intent, bird: Bird, follow: Follow) {
    const ground = bird.mode === 'suelo'
    if (i.reset || i.perch || (bird.mode === 'posandose' && !i.flap)) { this.cancel(); return i }
    if (ground || i.flap || i.glide || Math.hypot(i.x, i.y, i.up) > 0.08) this.launching = false
    if (i.flap) this.burst = 0.64
    if (i.up < -0.08 || i.y < -0.08 || (i.glide && !i.flap)) this.burst = 0
    this.gliding = !!i.glide && !ground && this.burst <= 0 && i.up <= 0 && i.y >= 0
    if (ground && !this.burst) { this.bank = 0; return i }
    const turn = Math.abs(i.x) > 0.08 ? i.x : 0
    this.bank = THREE.MathUtils.damp(this.bank, turn, 9, dt)
    follow.yaw -= this.bank * (i.fast ? 1.12 : 1.66) * dt
    let up = i.up, y = i.y
    if (y >= 0) y = Math.max(y, 0.65 * Math.abs(turn))
    if (this.burst > 0) {
      y = Math.max(y, 0.95)
      up = Math.max(up, 0.85 * smooth(this.burst, 0, 0.32))
      this.burst = Math.max(0, this.burst - dt)
    } else if (this.gliding) {
      y = Math.max(y, 0.92)
      up = Math.min(up, -0.12)
    } else if (this.launching && this.elapsed < 1.95) {
      // La primera batida del vuelo se cancela al tocar los mandos.
      y = 0.83 * (1 - smooth(this.elapsed, 1.38, 1.95))
      up = 0.46 * (1 - smooth(this.elapsed, 0.8, 1.3))
    }
    return { ...i, x: 0, y, up }
  }

  activity(bird: Bird) {
    if (bird.mode === 'suelo') return bird.speed > 0.1 ? 'Caminando' : 'En tierra'
    if (bird.mode === 'posandose') return 'Aterrizando'
    if (this.tuck.weight > 0.5) return 'Alas recogidas'
    if (this.gliding) return 'Planeo'
    if (this.burst > 0) return 'Impulso'
    if (bird.vel.y > 1.2) return 'Ascenso'
    if (bird.vel.y < -1.2) return 'Descenso'
    if (Math.abs(this.bank) > 0.17) return this.bank < 0 ? 'Giro izquierdo' : 'Giro derecho'
    if (bird.fast) return 'Vuelo rápido'
    return this.beat.weight > 0.46 ? 'Aleteo' : 'Planeo'
  }

  update(dt: number, bird: Bird, at: THREE.Vector3, world: World, lift: number, flap?: (force: number) => void) {
    const grounded = bird.mode === 'suelo', landing = bird.mode === 'posandose'
    if (this.elapsed === 0) this.folded = grounded ? 1 : 0
    if (this.elapsed === 0 && dt > 0 && !grounded) flap?.(1)
    this.elapsed += dt
    this.root.visible = true
    // Antes de tocar el tejado, recoge el ala y deja de batir hacia abajo.
    const room = grounded ? BIRD.radius : world.raycast(at, DOWN, 1.6, this.hit) ? this.hit.distance : 1.6
    const fold = grounded ? 1 : landing ? 1 - smooth(room, 0.24, 0.95) : 0
    this.folded = THREE.MathUtils.damp(this.folded, fold, grounded ? 21 : 12, dt)
    const moving = grounded ? smooth(bird.speed, 0.03, 0.42) : 0
    this.stepping = THREE.MathUtils.damp(this.stepping, moving, 16, dt)
    this.walk.timeScale = Math.min(1.8, bird.speed / 0.86)
    this.walk.weight = this.folded * this.stepping
    this.perch.weight = this.folded - this.walk.weight

    // En crucero alterna varias batidas con un planeo corto. Sólo G sostiene el planeo.
    const climb = smooth(bird.vel.y, 0.6, 5), dive = smooth(-bird.vel.y, 1, 6)
    const rest = smooth(Math.cos(this.elapsed * 1.26 + 0.5), 0.34, 0.95)
    const cruise = (0.86 - 0.56 * rest) * (1 - 0.62 * dive)
    const need = Math.max(cruise, climb, 1 - smooth(bird.speed, 2, 10), bird.fast ? 0.92 : 0,
      Math.abs(this.bank) * 0.78, this.burst > 0 ? 1 : bird.effort * 0.75)
    this.effort = THREE.MathUtils.damp(this.effort, grounded || this.gliding ? 0 : need, 8, dt)
    this.beat.timeScale = 0.55 + this.effort * 0.4 + (this.burst > 0 ? 0.22 : climb * 0.1)
    // Al pasar junto a una torre cierra las plumas largas y las abre de nuevo poco a poco.
    const close = grounded ? 0 : this.obstacle(at, bird, world)
    this.narrow = Math.max(close, this.narrow * Math.exp(-7 * dt))
    this.tuck.weight = this.narrow * (1 - this.folded)
    const open = (1 - this.narrow) * (1 - this.folded)
    this.beat.weight = this.effort * open * smooth(room, 0.34, 1.42) * (1 - smooth(this.narrow, 0, 0.28))
    this.glide.weight = open - this.beat.weight
    const phase = this.beat.time / this.beat.getClip().duration
    this.tail.restore(); this.head.restore(); this.left.restore(); this.right.restore()
    this.mixer.update(dt)
    const next = this.beat.time / this.beat.getClip().duration
    if (this.beat.weight > 0.2 && phase < 0.58 && next >= 0.58) flap?.(this.beat.weight)

    const air = open * smooth(room, 0.4, 1.1), rhythm = next * TAU
    const flex = air * (0.044 * Math.sin(2.9 * this.elapsed) + 0.062 * this.beat.weight * Math.sin(rhythm - 1.3))
    const bank = THREE.MathUtils.clamp(this.bank * 0.7 + bird.roll * 0.42, -1, 1) * air
    this.left.turn(0, -bank * 0.055, flex + bank * 0.12)
    this.right.turn(0, -bank * 0.055, -flex + bank * 0.12)
    this.tail.turn(air * (0.05 * Math.cos(rhythm) + 0.15 * (climb - dive)), bank * 0.32, -bank * 0.18)
    this.head.turn(air * bird.pitch * 0.48, -bank * 0.26 + 0.095 * this.folded * Math.sin(this.elapsed * 1.6), -bank * 0.34)

    const bob = -0.056 * this.beat.weight * Math.cos(rhythm)
    const feet = (0.189 - BIRD.radius) * this.folded
    const clearance = Math.max(0, 0.19 + Math.sin((this.folded + this.tuck.weight) * Math.PI) * 0.27 - room - feet)
    this.model.position.y = feet + clearance + bob
    this.model.rotation.x = Math.sin(lift / 0.35 * Math.PI) * 0.14 + Math.sin(this.elapsed * 2.2) * 0.012
    this.model.rotation.z = -0.04 * this.stepping * Math.sin(this.walk.time / this.walk.getClip().duration * TAU)
  }

  private obstacle(at: THREE.Vector3, bird: Bird, world: World) {
    // Altura de los hombros, anticipando un poco el desplazamiento de la siguiente batida.
    this.origin.copy(at).addScaledVector(bird.vel, 0.025)
    this.origin.y += 0.06
    this.reach.set(1, 0, 0)
    if (this.root.parent) this.reach.applyQuaternion(this.root.parent.quaternion)
    let span = 1.72
    if (world.raycast(this.origin, this.reach, span, this.hit)) span = this.hit.distance
    if (world.raycast(this.origin, this.reach.negate(), span, this.hit)) span = this.hit.distance
    return THREE.MathUtils.clamp((1.72 - span) / 1.47, 0, 1)
  }

  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.model)
  }
}
