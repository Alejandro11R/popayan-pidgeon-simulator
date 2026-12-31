import * as THREE from 'three'
import { plaza } from './config'
import { SPLAT } from './splat'
import type { Hit, World } from './world'

const [TX, , TZ] = plaza(-1.5, 0, 0), [CX, , CZ] = plaza(43.4, -14, 0)
/** Metros al oriente (x) y al sur (z) de la Torre del Reloj. Posiciones de OpenStreetMap; las de lo remodelado, del modelo. */
/** Llegada con vista a la fachada: ojo (x, y, z) y punto al que mira. */
export type View = [number, number, number, number, number, number]
export const LANDMARKS: { name: string; x: number; z: number; view?: View }[] = [
  { name: 'Torre del Reloj', x: TX, z: TZ }, { name: 'Catedral', x: CX, z: CZ, view: [47.9, 9, -5.7, 41, 8.5, 14.1] },
  { name: 'Parque Caldas', x: 62, z: -46, view: [3, 13, -18, 31.9, 6, -31.3] }, { name: 'Panteón de los Próceres', x: 56, z: -152, view: [44.2, 6.5, -151, 51.3, 6.5, -148.6] }, { name: 'Teatro Guillermo Valencia', x: 76, z: -171, view: [46, 15, -208, 68, 5.5, -186] },
  { name: 'Gobernación del Cauca', x: 102, z: -120, view: [67, 8, -90.1, 95.7, 5.5, -87.6] }, { name: 'Museo Guillermo Valencia', x: 191, z: -204 }, { name: 'Puente del Humilladero', x: 200, z: -358, view: [168, 3, -295, 193, -6, -321] },
  { name: 'Parque Mosquera', x: 389, z: -493, view: [360, 13, -468, 381, 5, -486] }, { name: 'Morro de Tulcán', x: 746, z: -352, view: [733, 56.6, -345.5, 745.8, 55, -351.6] },
  { name: 'San Francisco', x: -188, z: -201, view: [-168.3, 6.5, -195.8, -188.8, 4, -197.6] }, { name: 'San José', x: -110, z: -66, view: [-113.4, 9, -40.9, -111.7, 5.5, -61.5] }, { name: 'Santo Domingo', x: 239, z: -24, view: [215.4, 12, -26.2, 235.9, 8.5, -24.4] }, { name: 'La Encarnación', x: 161, z: 48, view: [176.9, 7, 45.4, 157.3, 6.6, 44.4] },
  { name: 'San Agustín', x: 0, z: 214, view: [24, 11, 196, 4, 5, 210] }, { name: 'La Ermita', x: 454, z: 137, view: [429.9, 16.4, 135.4, 450.5, 13.5, 135.7] }, { name: 'Belén', x: 824, z: 235, view: [782, 44.5, 221, 805, 44.5, 230.5] },
]
/** Cuánto se cuenta de cada sitio mientras se vuela. */
export type Labels = 'nombres' | 'puntos' | 'nada'
export type CustomPin = { id: string; name: string; x: number; z: number }
export type NavDest = { kind: 'site'; index: number } | { kind: 'pin'; id: string } | null

const DOWN = new THREE.Vector3(0, -1, 0), _v = new THREE.Vector3(), REACH = 300, CLOSE = 60, NAMES = 2
/** Apuntar a un sitio: de frente, con holgura hacia los lados y más hacia arriba y abajo (el rótulo va sobre el techo). */
const AIM_SIDE = 0.16, AIM_UP = 0.42, _f = new THREE.Vector3()
const PIN_ICON = 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z'
type Tag = { el: HTMLElement; far: HTMLElement; labelNode: Text; name: string; at: THREE.Vector3; w: number; meters: number; look: string; custom?: string }

/** Rótulos con nombre y distancia sobre los sitios y pines propios en la ciudad. */
export class Landmarks {
  private box: HTMLElement | null = null
  private tags: Tag[] = []
  private customTags = new Map<string, Tag>()
  private tops: number[] = []
  private worldRef: World | null = null

  private sampleTop(world: World, x: number, z: number): number {
    const hit: Hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 }
    let top = -20
    for (const [a, b] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
      if (world.raycast(_v.set(x + a, 300, z + b).clone(), DOWN, 400, hit)) top = Math.max(top, hit.point.y)
    }
    return (top > -19 ? top : 0) + 2
  }

  /** Apoya cada rótulo en lo más alto que haya en su sitio, según el mapa que se esté viendo. */
  measure(world: World) {
    this.worldRef = world
    this.tops = LANDMARKS.map(({ x, z }) => this.sampleTop(world, x, z))
    this.tags.forEach((t, i) => { t.at.y = this.tops[i] })
    for (const t of this.customTags.values()) t.at.y = this.sampleTop(world, t.at.x, t.at.z)
  }

  private makeTag(name: string, x: number, y: number, z: number, customId?: string): Tag {
    const el = document.createElement('div'), sign = document.createElement('span'), far = document.createElement('small')
    sign.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="${customId ? PIN_ICON : SPLAT}"/></svg>`
    const labelNode = document.createTextNode(name)
    sign.append(labelNode, far); el.append(sign); this.box?.append(el)
    return { el, far, labelNode, name, at: new THREE.Vector3(x, y, z), w: (sign.offsetWidth || name.length * 8 + 36) + 44, meters: -1, look: '', custom: customId }
  }

  attach(box: HTMLElement | null) {
    this.box = box; this.tags = []; this.customTags.clear(); if (!box) return
    box.replaceChildren()
    LANDMARKS.forEach((p, i) => {
      this.tags.push(this.makeTag(p.name, p.x, this.tops[i] ?? 20, p.z))
    })
  }

  syncCustom(pins: CustomPin[]) {
    if (!this.box) return
    const keep = new Set(pins.map((p) => p.id))
    for (const [id, tag] of this.customTags) {
      if (!keep.has(id)) { tag.el.remove(); this.customTags.delete(id) }
    }
    for (const p of pins) {
      const ex = this.customTags.get(p.id)
      if (!ex) {
        const y = this.worldRef ? this.sampleTop(this.worldRef, p.x, p.z) : 14
        const t = this.makeTag(p.name, p.x, y, p.z, p.id)
        this.customTags.set(p.id, t)
      } else {
        if (ex.name !== p.name) { ex.name = p.name; ex.labelNode.textContent = p.name; ex.w = p.name.length * 8 + 80 }
        if (ex.at.x !== p.x || ex.at.z !== p.z) {
          ex.at.x = p.x; ex.at.z = p.z
          if (this.worldRef) ex.at.y = this.sampleTop(this.worldRef, p.x, p.z)
        }
      }
    }
  }

  draw(cam: THREE.PerspectiveCamera, from: THREE.Vector3, labels: Labels, done: Set<string>, dest: NavDest, customPins: CustomPin[]) {
    const box = this.box; if (!box) return
    this.syncCustom(customPins)
    const W = box.clientWidth, H = box.clientHeight, used: [number, number, number][] = []
    let names = 0
    cam.getWorldDirection(_f); const yaw = Math.atan2(_f.x, _f.z), pitch = Math.asin(_f.y)
    const goalTag = dest?.kind === 'site' ? this.tags[dest.index] : dest?.kind === 'pin' ? (this.customTags.get(dest.id) ?? null) : null
    const allTags = [...this.tags, ...this.customTags.values()]
    // Cuánto se aparta un sitio de lo que se está mirando: menos de 1 es apuntarle.
    const aim = (t: Tag) => {
      const x = t.at.x - cam.position.x, y = t.at.y - cam.position.y, z = t.at.z - cam.position.z
      let a = Math.atan2(x, z) - yaw; a = Math.atan2(Math.sin(a), Math.cos(a))
      return Math.hypot(a / AIM_SIDE, (Math.atan2(y, Math.hypot(x, z)) - pitch) / AIM_UP)
    }
    const rank = (t: Tag) => (t === goalTag ? -1 : aim(t))

    for (const t of allTags.sort((a, b) => rank(a) - rank(b))) {
      const isGoal = t === goalTag
      const d = t.at.distanceTo(from), seen = isGoal || (d < REACH && (d < CLOSE || aim(t) < 1)); _v.copy(t.at).project(cam)
      let x = (_v.x * 0.5 + 0.5) * W, y = (0.5 - _v.y * 0.5) * H
      let look = _v.z < 1 && x > -40 && x < W + 40 && y > 0 && y < H && seen && (labels !== 'nada' || isGoal || t.custom) ? 'punto' : ''
      if (look && (isGoal || t.custom || (labels === 'nombres' && names < NAMES && x > t.w / 2 - 14 && x < W - t.w / 2 + 14 && y > (W < 560 ? 136 : H < 500 ? 76 : 40) && !used.some(([a, b, w]) => Math.abs(a - x) < (w + t.w) / 2 && Math.abs(b - y) < 38)))) {
        look = isGoal ? 'destino' : t.custom ? 'pin' : done.has(t.name) ? 'hecho' : 'nombre'
      } else if (look && used.some(([a, b, w]) => (w ? Math.abs(a - x) < w / 2 && y > b - 58 && y < b + 6 : Math.hypot(a - x, b - y) < 14))) {
        look = ''
      }
      if (look === 'nombre' || look === 'hecho') names++
      // El destino y los pines propios no se cortan en el borde ni quedan detrás del minimapa del celular.
      if (look === 'destino' || look === 'pin') { x = Math.max(t.w / 2 - 14, Math.min(W - t.w / 2 + 14, x)); y = Math.max(W < 560 ? 150 : 48, y) }
      if (look !== t.look) { t.look = look; t.el.dataset.look = look }
      if (!look) continue
      used.push([x, y, look === 'punto' ? 0 : t.w])
      const m = d < 100 ? Math.round(d / 5) * 5 : Math.round(d / 10) * 10; if (m !== t.meters) { t.meters = m; t.far.textContent = `${m} m` }
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    }
  }
}
