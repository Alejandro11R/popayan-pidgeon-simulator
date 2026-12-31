import * as THREE from 'three'
import { CONTAINED, type MeshBVH } from 'three-mesh-bvh'

// El radio interior cubre la cámara, los aterrizajes y el alcance de un toque.
// Cuatro metros de margen permiten reutilizar los cortes entre cuadros.
const NEAR = 128, FAR = 184, STRIDE = 4
const CELL = 42, BATCH = 100
const size = new THREE.Vector3()
const width = (box: THREE.Box3) => { box.getSize(size); return Math.max(size.x, size.y, size.z) }
type Section = { start: number; count: number; box: THREE.Box3 }

/**
 * Los edificios no están separados por manzanas. Un solo material puede
 * atravesar toda la ciudad. El BVH ya ordenó sus triángulos por proximidad.
 * Compartimos su índice sin tocar las posiciones usadas para las colisiones.
 */
class Block {
  private readonly sections: Section[] = []
  private readonly draws: THREE.Mesh[]
  private readonly inverse: THREE.Matrix4
  private readonly area = new THREE.Box3()

  constructor(private mesh: THREE.Mesh, private box: THREE.Box3, bvh?: MeshBVH) {
    this.draws = [mesh]
    this.inverse = mesh.matrixWorld.clone().invert()
    if (!bvh || width(box) <= CELL) return
    bvh.shapecast({
      intersectsBounds: (b, leaf, score, depth) => depth >= 13 || width(b) <= CELL ? CONTAINED : true,
      intersectsRange: (offset, count, contained, depth, node, b) => {
        this.sections.push({ start: offset * 3, count: count * 3, box: b.clone() })
        return false
      },
    })
    if (this.sections.length > 1) mesh.geometry.setIndex(bvh.geometry.index)
    else this.sections.length = 0
  }

  // Cada rango contiguo tiene su propia esfera de descarte para la cámara y
  // las sombras. Los atributos e índices de WebGL se comparten entre rangos.
  private range(i: number, start: number, count: number, box: THREE.Box3) {
    const src = this.mesh
    let m = this.draws[i]
    if (!m) {
      const g = new THREE.BufferGeometry()
      for (const [key, attribute] of Object.entries(src.geometry.attributes)) g.setAttribute(key, attribute)
      g.setIndex(src.geometry.index)
      m = new THREE.Mesh(g, src.material)
      m.name = src.name
      m.castShadow = src.castShadow
      m.receiveShadow = src.receiveShadow
      m.matrixAutoUpdate = false
      m.matrix.copy(src.matrix)
      m.matrixWorld.copy(src.matrixWorld)
      src.parent!.add(m)
      this.draws.push(m)
    }
    m.visible = true
    const g = m.geometry
    g.setDrawRange(start, count)
    g.boundingSphere ??= new THREE.Sphere()
    box.getBoundingSphere(g.boundingSphere).applyMatrix4(this.inverse)
  }

  select(focus: THREE.Vector3, radius: number) {
    const inside = this.box.distanceToPoint(focus) <= radius
    if (!this.sections.length) { this.mesh.visible = inside; return }
    let n = 0, start = 0, count = 0
    const area = this.area
    if (inside && radius === Infinity) {
      this.range(n++, 0, Infinity, this.box)
    } else if (inside) {
      for (const s of this.sections) {
        if (s.box.distanceToPoint(focus) > radius) continue
        // Unificar vecinos evita enviar una orden de dibujo por celda.
        if (count && (start + count !== s.start || width(area) >= BATCH)) {
          this.range(n++, start, count, area)
          count = 0
        }
        if (!count) { start = s.start; area.copy(s.box) }
        else area.union(s.box)
        count += s.count
      }
      if (count) this.range(n++, start, count, area)
    }
    for (; n < this.draws.length; n++) this.draws[n].visible = false
  }
}

/** La foto conserva la profundidad relativa del propio escaneo. Empujarla
 * hacia el fondo evita que un techo antiguo tape la fachada detallada. La
 * franja de cambio usa la cobertura de muestras de WebGL cuando está activa. */
function transition(material: THREE.Material, focus: THREE.Vector4, scan: boolean) {
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + (scan ? '|scan' : '|city')
  if (!scan) material.alphaToCoverage = true
  material.onBeforeCompile = function (s, renderer) {
    compile.call(this, s, renderer)
    s.uniforms.cityFocus = { value: focus }
    s.vertexShader = 'varying vec3 cityPoint;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncityPoint = (modelMatrix * vec4(transformed, 1.)).xyz;')
    s.fragmentShader = 'varying vec3 cityPoint;\nuniform vec4 cityFocus;\n' + s.fragmentShader
    if (scan) {
      s.vertexShader = s.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ngl_Position.z = mix(gl_Position.z, gl_Position.w, .5);')
      s.fragmentShader = s.fragmentShader.replace('void main() {',
        `void main() { if (distance(cityPoint, cityFocus.xyz) < ${NEAR - 20}.0) discard;`)
    } else {
      s.fragmentShader = s.fragmentShader.replace('void main() {', `void main() {
        float cityDistance = cityFocus.w > 0. ? distance(cityPoint, cityFocus.xyz) : 0.;
        if (cityDistance >= ${FAR}.0) discard;
        float cityCoverage = 1.;
        if (cityDistance > ${NEAR}.0) {
          float fade = smoothstep(${NEAR}.0, ${FAR}.0, cityDistance);
          float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715))));
          if (cityFocus.w == 1. && noise < fade) discard;
          cityCoverage = clamp(1. - fade + (noise - .5)/cityFocus.w, 0., 1.);
        }`).replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = cityCoverage;')
    }
  }
  material.needsUpdate = true
}

export class CityDetail {
  private blocks: Block[] = []
  private materials = new Set<THREE.Material>()
  private last = new THREE.Vector3(Infinity, Infinity, Infinity)
  private focus = new THREE.Vector4(0, 0, 0, 0)
  private scan?: THREE.Group

  add(mesh: THREE.Mesh, box: THREE.Box3, bvh?: MeshBVH) {
    if (!mesh.visible) return
    this.blocks.push(new Block(mesh, box, bvh))
    this.materials.add(mesh.material as THREE.Material)
  }

  // La vista original conserva sus propios materiales y colisiones. La copia
  // lejana sólo necesita la fotografía y comparte los búferes del escaneo.
  attach(parent: THREE.Group, original: THREE.Group, photo: THREE.Texture) {
    const scan = original.clone(true)
    const mat = new THREE.MeshLambertMaterial({
      name: 'Escaneo lejano', map: photo, side: THREE.DoubleSide, emissive: 0xffffff,
      emissiveMap: photo, emissiveIntensity: 0.22,
    })
    transition(mat, this.focus, true)
    scan.traverse(o => {
      if (o instanceof THREE.Mesh) { o.material = mat; o.renderOrder = 1; o.receiveShadow = false; o.castShadow = false }
    })
    scan.visible = false
    parent.add(scan)
    this.scan = scan
  }

  update(center: THREE.Vector3, enabled: boolean, samples: number) {
    if (!this.scan) return Infinity
    const changed = this.scan.visible !== enabled
    if (!enabled && !changed) return Infinity
    this.scan.visible = enabled
    if (this.materials.size) {
      for (const mat of this.materials) transition(mat, this.focus, false)
      this.materials.clear()
    }
    this.focus.set(center.x, center.y, center.z, enabled ? Math.max(samples, 1) : 0)
    if (changed || this.last.distanceToSquared(center) >= STRIDE * STRIDE) {
      this.last.copy(center)
      for (const block of this.blocks) block.select(center, enabled ? FAR + STRIDE : Infinity)
    }
    return enabled ? FAR : Infinity
  }
}
