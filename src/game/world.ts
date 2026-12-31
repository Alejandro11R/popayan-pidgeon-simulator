import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { MeshBVH } from 'three-mesh-bvh'
import { CityDetail } from './cityDetail'
import { BASE } from './config'
import { load } from './files'

/** `tag`: qué fue lo que tocó, si es algo que reacciona. */
export type Hit = { point: THREE.Vector3; normal: THREE.Vector3; distance: number; tag?: string }
export type Collider = { bvh: MeshBVH; box: THREE.Box3; tag?: string }
/** `mejorado`: calles, plaza y edificios remodelados. `escaneo`: la fotogrametría original, tal cual. */
export type Version = 'mejorado' | 'escaneo'
type Layer = { group: THREE.Group; bounds: THREE.Box3; colliders: Collider[]; detail?: CityDetail }
const FILES: Record<Version, string> = { mejorado: 'popayan.glb?v=43', escaneo: 'escaneo.glb' }, WEIGHT: Record<Version, number> = { mejorado: 45066880, escaneo: 3_703_464 }

const _box = new THREE.Box3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _ray = new THREE.Ray(), _v = new THREE.Vector3()
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0))

/** El mapa: lo que se ve y contra lo que se choca. */
export class World {
  group = new THREE.Group()
  bounds = new THREE.Box3()
  version: Version = 'mejorado'
  /** Lo que se puede mover o quitar: hoy, la estatua del Morro. */
  extra = new Set<Collider>()
  private colliders: Collider[] = []
  private layers: Partial<Record<Version, Layer>> = {}
  private photo: Promise<THREE.Texture> | null = null
  private disposed = false
  private scan?: Promise<THREE.Group>
  distanceDetail = true

  /** Se comparte la descarga con la opción de ver el escaneo original. */
  private original(progress?: (e: ProgressEvent) => void) {
    if (!this.scan) {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      this.scan = load(`${BASE}/${FILES.escaneo}`, u => loader.loadAsync(u, progress))
        .then(model => model.scene).catch(error => { this.scan = undefined; throw error })
    }
    return this.scan
  }

  updateDetail(center: THREE.Vector3, samples: number) {
    return this.layers[this.version]?.detail?.update(center, this.distanceDetail, samples) ?? Infinity
  }

  /** Muestra una versión del mapa. La primera vez la descarga; después el cambio es inmediato. */
  async show(version: Version, renderer: THREE.WebGLRenderer, big: boolean, progress: (f: number, msg: string) => void) {
    const layer = this.layers[version] ?? await this.load(version, renderer, big, progress)
    if (this.disposed) return
    this.layers[version] = layer
    this.group.clear(); this.group.add(layer.group); this.bounds.copy(layer.bounds); this.colliders = layer.colliders; this.version = version
  }

  private async load(version: Version, renderer: THREE.WebGLRenderer, big: boolean, progress: (f: number, msg: string) => void): Promise<Layer> {
    const layer: Layer = { group: new THREE.Group(), bounds: new THREE.Box3(), colliders: [] }
    const part = { map: 0, tex: 0 }
    const report = () => progress(0.75 * (part.map * 0.5 + part.tex * 0.5), 'Trayendo Popayán…')
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
    this.photo ??= load(`${BASE}/ciudad-${big ? 8 : 4}k.webp`, (u) => new THREE.TextureLoader().loadAsync(u)).catch((e) => { this.photo = null; throw e })
    const onMap = (e: ProgressEvent) => { part.map = Math.min(1, e.loaded / WEIGHT[version]); report() }
    const [scene, tex] = await Promise.all([
      version === 'escaneo' ? this.original(onMap) :
        load(`${BASE}/${FILES.mejorado}`, u => loader.loadAsync(u, onMap)).then(model => model.scene),
      this.photo.then((t) => { part.tex = 1; report(); return t }),
    ])
    tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    const city = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 })
    if (version === 'mejorado') {
      roofs(city)
      const detail = layer.detail = new CityDetail()
      // Es opcional. Si fallan las dos rutas del escaneo se
      // mantiene la ciudad detallada completa, sin bloquear el despegue.
      void this.original().then(original => {
        if (!this.disposed) {
          detail.attach(layer.group, original, tex)
          renderer.shadowMap.needsUpdate = true
        }
      }, () => {})
    }
    scene.updateMatrixWorld(true)
    const meshes: THREE.Mesh[] = []
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh) })
    for (const m of meshes) {
      const mat = m.material as THREE.MeshStandardMaterial
      if (mat.name.startsWith('Escaneo')) { mat.dispose(); m.material = city; m.receiveShadow = true }
      else {
        m.castShadow = m.receiveShadow = true
        const name = mat.name
        if (name.startsWith('w_Teja')) mat.side = THREE.DoubleSide
        if (name === 'w_Farol') {
          mat.emissive.setRGB(0.95, 0.88, 0.68)
          mat.emissiveIntensity = 0.32
        }
        if (/Sillar|Ladrillo (puente|claro)/.test(name)) masonry(mat)
        else if (/Cal|Ladrillo|Laja|Gris|Teja|Terracota|Rojo|Granito|Hormigon|Piedra clara/.test(name)) weather(mat)
        if (/Anden|Arena/.test(name)) paving(mat)
        if (name.startsWith('w_Escalinata')) weather(mat)
        if (name.startsWith('w_Paso peatonal')) m.visible = false
        if (name.startsWith('w_Asfalto')) asphalt(mat)
        if (name.startsWith('w_Pintura ')) {
          m.castShadow = false
          roadPaint(mat)
        }
        if (name.includes('Empedrado')) riverStones(mat)
        if (name.includes('Losa grande')) bigSlabs(mat)
        if (name.includes('Muro piedra')) rubble(mat)
        if (name.startsWith('w_Escalinata Empedrado') || name.startsWith('w_Escalinata Muro piedra') || name.startsWith('w_Muro piedra oscuro')) hillStone(mat)
        if (name.startsWith('w_Recebo')) gravel(mat)
        if (name === 'w_Adoquin') cobbles(mat)
        if (name.startsWith('w_Prado')) lawn(mat)
        if (name.startsWith('w_Parque deportivo')) sportsSurface(mat)
        if (name === 'w_Follaje') leaves(mat)
        if (name.startsWith('w_Copa ribera')) {
          mat.side = THREE.DoubleSide
          leaves(mat)
        }
        if (name.startsWith('w_Agua rio')) river(mat)
        if (name === 'w_Piso') m.material = ground(mat)
      }
    }
    if (layer.detail && big) {
      const leaf = foliage(tex)
      for (const m of meshes) if (m.material === city) {
        const crown = crowns(m, leaf)
        if (crown) {
          layer.group.add(crown)
          layer.detail.add(crown, new THREE.Box3().setFromObject(crown).expandByScalar(1))
        }
      }
    }
    layer.group.add(scene)
    // Colisiones: geometría en metros y un árbol por bloque, cediendo el hilo entre uno y otro.
    for (let i = 0; i < meshes.length; i++) {
      if (this.disposed) return layer
      const m = meshes[i]
      // La pintura comparte la calzada. Su leve separación solo evita el parpadeo.
      // Los senderos escalonados tienen su propio perfil de circulación
      // entre las huellas y descansos. La esfera sigue el centro de la pisada.
      const materialName = (m.material as THREE.Material).name
      const visualOnly = materialName.startsWith('w_Pintura ') || materialName.startsWith('w_Escalinata')
      const src = m.geometry.attributes.position, pos = new Float32Array(src.count * 3)
      for (let j = 0; j < src.count; j++) { _v.fromBufferAttribute(src, j).applyMatrix4(m.matrixWorld); _v.toArray(pos, j * 3) }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      if (m.geometry.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.geometry.index.array), 1))
      const bvh = new MeshBVH(g), box = bvh.getBoundingBox(new THREE.Box3())
      layer.detail?.add(m, box, bvh)
      if (!visualOnly) { layer.colliders.push({ bvh, box }); layer.bounds.union(box) }
      progress(0.75 + 0.25 * ((i + 1) / meshes.length), 'Midiendo cornisas para posarse…')
      if (i % 3 === 0) await nextFrame()
    }
    return layer
  }

  private *solid() { yield* this.colliders; yield* this.extra }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, max: number, out: Hit): boolean {
    _ray.origin.copy(origin); _ray.direction.copy(dir)
    let best = max, found = false
    for (const c of this.solid()) {
      if (!c.box.containsPoint(origin)) { const q = _ray.intersectBox(c.box, _p); if (!q || q.distanceTo(origin) > best) continue }
      const h = c.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, best)
      if (h && h.distance < best) { best = h.distance; out.point.copy(h.point); out.normal.copy(h.face!.normal); out.distance = best; out.tag = c.tag; found = true }
    }
    if (found && out.normal.dot(dir) > 0) out.normal.negate()
    return found
  }

  /** Saca una esfera de todo lo que toque. Devuelve la normal más «piso» que encontró. */
  resolve(center: THREE.Vector3, radius: number, floor: THREE.Vector3): boolean {
    let touched = false; floor.set(0, -1, 0)
    for (const c of this.solid()) {
      _box.min.copy(center).subScalar(radius); _box.max.copy(center).addScalar(radius)
      if (!c.box.intersectsBox(_box)) continue
      c.bvh.shapecast({
        intersectsBounds: (b) => b.distanceToPoint(center) <= radius,
        intersectsTriangle: (t) => {
          t.closestPointToPoint(center, _p); _d.subVectors(center, _p)
          const l = _d.length()
          if (l < radius && l > 1e-7) { _d.divideScalar(l); center.addScaledVector(_d, radius - l); touched = true; if (_d.y > floor.y) floor.copy(_d) }
          return false
        },
      })
    }
    return touched
  }

  dispose() {
    this.disposed = true
    const resources = new Set<{ dispose(): void }>()
    for (const layer of Object.values(this.layers)) layer.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const mat = o.material as THREE.MeshStandardMaterial
      resources.add(o.geometry)
      resources.add(mat)
      if (mat.map) resources.add(mat.map)
      if (o instanceof THREE.InstancedMesh) resources.add(o)
    })
    for (const resource of resources) resource.dispose()
    this.scan = undefined
    this.layers = {}
    this.group.clear()
    this.colliders = []
  }
}

/** Manchas y chorreaduras sobre la cal, calculadas en el sombreador: sin texturas que descargar. */
function weather(mat: THREE.MeshStandardMaterial) {
  // La mugre del zócalo se mide desde la plaza; los sitios de más lejos están a otra altura.
  const foot = /crema|blanca|ocre|naranja|Terracota|Rojo|Granito/.test(mat.name) ? '0.' : 'smoothstep(2.1,.2,vW.y+n3(vW*1.6)*1.6)'
  mat.customProgramCacheKey = () => 'cal' + foot
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW;
      float h3(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1)),f.x),f.y),f.z);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float big=n3(vW*.55)*.6+n3(vW*2.1)*.4, run=n3(vec3(vW.x*4.,vW.y*.3,vW.z*4.)), fine=n3(vW*14.);
      float foot=${foot};
      diffuseColor.rgb*=mix(1.,.86,smoothstep(.35,.8,big))*mix(1.,.87,smoothstep(.55,.9,run))*(.96+.07*fine);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.72,.65,.56),foot*.7);`)
  }
}

const NOISE = `
      varying vec3 vW;
      float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n2(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1)),f.x),f.y);}`
/** Calzada peatonal del Parque Caldas: adoquín gris de fachada a fachada, trabado, con su canal de desagüe. Deja en `slab` el color y cuánto cubre. */
const SLABS = (cover: string) => `
        vec2 pq=mat2(.9455,.3256,-.3256,.9455)*vec2(vW.x,-vW.z), pc=abs(pq-vec2(43.8,60.8)); float pz=(${cover})*step(pc.x,57.)*step(pc.y,58.5);
        if(pz>0.){
          vec2 sz=vec2(.60,.30), s=pq/sz; s.x+=.5*mod(floor(s.y),2.); vec2 e=min(fract(s),1.-fract(s))*sz; float fw=max(fwidth(pq.x),fwidth(pq.y)), lejos=smoothstep(.05,.22,fw);
          float junta=mix(1.-smoothstep(.004+fw*.3,.013+fw,min(e.x,e.y)),.10,lejos), tono=mix(.86+.24*h2(floor(s)),.98,lejos)*(.86+.2*n2(pq*.22)+.08*n2(pq*1.3))*(.95+.09*n2(pq*31.)*(1.-lejos));
          vec2 ln=min(abs(pq-vec2(-5.6,11.)),abs(pq-vec2(91.6,109.6))); float canal=(1.-smoothstep(.05,.05+fw,min(ln.x,ln.y)))*step(-5.7,pq.x)*step(pq.x,91.7)*step(10.9,pq.y)*step(pq.y,109.7);
          slab=vec4(vec3(.300,.298,.288)*tono*(1.-.42*junta)*(1.-.45*canal),pz*.96); diffuseColor.rgb=mix(diffuseColor.rgb,slab.rgb,slab.a);
        }`
const vertexWorld = (v: string) => v.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;')

/** Sillares de cantera o hiladas de ladrillo, según el material, siguiendo la cara del muro. */
function masonry(mat: THREE.MeshStandardMaterial) {
  const brick = mat.name.includes('Ladrillo'), size = brick ? 'vec2(.38,.115)' : 'vec2(.78,.4)'
  mat.customProgramCacheKey = () => 'muro' + size
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 nw=normalize(cross(dFdx(vW),dFdy(vW))); vec2 t2=normalize(vec2(-nw.z,nw.x)+1e-5);
      // El muro gira por tramos rectos: con el ángulo redondeado a 1/8 de vuelta la junta no tiembla.
      float an=floor(atan(t2.y,t2.x)*8./3.14159+.5)*3.14159/8.; vec2 q=vec2(dot(vW.xz,vec2(cos(an),sin(an))),vW.y), sz=${size}, c=q/sz; c.x+=.5*mod(floor(c.y),2.);
      vec2 e=min(fract(c),1.-fract(c))*sz; float far=clamp(max(fwidth(q.x),fwidth(q.y))/sz.y*2.2,0.,1.), wall=smoothstep(.75,.5,abs(nw.y));
      float joint=mix(1.-smoothstep(.003,${brick ? '.012' : '.018'},min(e.x,e.y)),.06,far)*wall;
      diffuseColor.rgb*=mix(.74+.5*h2(floor(c)),1.,max(far*.75,1.-wall))*(.82+.34*n2(q*1.3))*(.9+.18*n2(q*11.)); diffuseColor.rgb*=1.-.42*joint;`)
  }
}

/** Hileras de teja sobre los techos del escaneo y grano en el follaje: la foto pone el color y esto, el detalle que ella no alcanza. */
function roofs(mat: THREE.MeshLambertMaterial) {
  mat.customProgramCacheKey = () => 'escaneo-techos'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader).replace('varying vec3 vW;', 'attribute vec4 color;\nvarying vec3 vW;\nvarying vec3 vG;\nvarying vec2 vK;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=mat3(modelMatrix)*normal;\nvK=color.rg;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}
      varying vec3 vG;
      varying vec2 vK;
      vec3 det=vec3(1.); vec4 slab=vec4(0.);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 g=normalize(vG), k=diffuseColor.rgb; float l=max(dot(k,vec3(.3,.6,.1)),.001);
        // La cuadrícula de la ciudad gira 19°: las aguas de los techos miran a uno de sus cuatro lados.
        mat2 R=mat2(.9455,.3256,-.3256,.9455); vec2 q=R*vec2(vW.x,-vW.z), d=R*vec2(g.x,-g.z); bool a=abs(d.x)>abs(d.y);
        vec2 c=(a?q.yx:q)/vec2(.4,.46); float w=max(fwidth(q.x),fwidth(q.y))/.4, near=1.-smoothstep(.18,.6,w), v=h2(floor(c));
        float rg=k.r/max(k.g,.001), gb=k.g/max(k.b,.001);      // el follaje seco es tan pardo como la teja, pero con menos azul
        float warm=smoothstep(1.12,1.4,k.r/max(k.b,.001))*smoothstep(1.04,1.16,rg)*(1.-smoothstep(1.55,2.1,gb)*smoothstep(1.7,1.35,rg)), up=smoothstep(.42,.6,abs(g.y))*smoothstep(1.,.985,abs(g.y));
        float roof=warm*up*vK.x*smoothstep(.5,.3,l), rib=.5-.5*cos(6.2832*c.x), row=fract(c.y);
        float t=(.52+.62*rib)*(.86+.3*v)*(1.-.3*smoothstep(.86,1.,row));
        det=mix(det,vec3(1.04,.98,.93)*mix(.96,t,near)*(.86+.28*n2(q*.9)),roof);
        float leaf=max(smoothstep(1.02,1.18,1./max(rg,.001)),smoothstep(1.55,2.1,gb)*smoothstep(1.7,1.35,rg))*(1.-roof), nl=1.-smoothstep(.25,1.2,w);
        det*=mix(1.,.62+.5*n2(vW.xz*3.1+vW.y*2.3)+.3*n2(vW.zy*8.3+vW.x*5.),leaf*nl);
        // A ras de calle solo el grano del pavimento, visto de cerca.
        det*=mix(1.,.86+.17*n2(vW.xz*6.)+.11*n2(vW.xz*23.),vK.y*(1.-smoothstep(.12,.5,w)));
        diffuseColor.rgb*=det;
        ${SLABS('max(vK.y*smoothstep(.9,.97,abs(g.y)),smoothstep(1.9,1.4,vW.y)*smoothstep(.55,.8,abs(g.y)))')}
      }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance=mix(totalEmissiveRadiance*det,slab.rgb*.22,slab.a);')
  }
}

const SHELLS = 5
/** Capas de hojas sobre las copas de un bloque del escaneo. El mapa marca en el azul del vértice qué es árbol. No cuentan para los choques. */
function crowns(block: THREE.Mesh, leaf: THREE.Material): THREE.InstancedMesh | null {
  const from = block.geometry, mark = from.attributes.color, index = from.index; if (!mark || !index) return null
  const keep: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
    if (mark.getZ(a) + mark.getZ(b) + mark.getZ(c) > 1.5) keep.push(a, b, c)
  }
  if (!keep.length) return null
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, from.attributes[k])
  g.setIndex(keep)
  const m = new THREE.InstancedMesh(g, leaf, SHELLS), I = new THREE.Matrix4()
  for (let i = 0; i < SHELLS; i++) m.setMatrixAt(i, I)
  m.applyMatrix4(block.matrixWorld); m.receiveShadow = true; return m
}

function foliage(tex: THREE.Texture) {
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 })
  mat.customProgramCacheKey = () => 'copas'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;\nvarying vec3 vW;\nvarying vec2 vH;')
      .replace('#include <project_vertex>', `
      // Cada capa se separa de la copa en metros del mundo, sin importar la escala del bloque.
      vec3 gn=normalize(mat3(modelMatrix)*normal); float lay=(float(gl_InstanceID)+1.)/${SHELLS}.;
      vec4 wp=modelMatrix*vec4(transformed,1.); wp.xyz+=gn*lay*.85*color.b; vW=wp.xyz; vH=vec2(lay,color.b);
      vec4 mvPosition=viewMatrix*wp; gl_Position=projectionMatrix*mvPosition;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec2 vH; vec3 det=vec3(1.);
      float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
      float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1)),f.x),f.y),f.z);}`)
      .replace('#include <map_fragment>', `
      float w=length(fwidth(vW)), n=n3(vW*1.7)*.45+n3(vW*5.3+7.)*.55;
      if(vH.y<.6||w>.55||n<.40+.27*vH.x) discard;
      #include <map_fragment>
      det=vec3(.98,1.,.88)*mix(.72,1.5,vH.x)*(.75+.5*n3(vW*9.)); diffuseColor.rgb*=det;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=det;')
  }
  return mat
}

/** Relleno bajo el escaneo: el color de la calle va en los vértices y recibe la misma luz que la foto. */
function ground(from: THREE.MeshStandardMaterial) {
  from.dispose()
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); mat.name = 'w_Piso'
  mat.customProgramCacheKey = () => 'relleno'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}\nvec4 slab=vec4(0.);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb*=.9+.13*n2(vW.xz*.7)+.07*n2(vW.xz*5.);${SLABS('1.')}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance=diffuseColor.rgb*.22;')
  }
  return mat
}

/** Grano fino y desgaste del asfalto. Se desvanece a distancia para evitar parpadeos. */
function asphalt(mat: THREE.MeshStandardMaterial) {
  mat.roughness = .96
  mat.customProgramCacheKey = () => 'asfalto'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p=vW.xz;
      float fw=max(fwidth(p.x),fwidth(p.y));
      float coarse=n2(.34*p)-.5;
      float wear=(n2(p*2.8)-.5)*(1.-smoothstep(.04,.35,fw));
      float grain=(n2(p*43.)-.5)*(1.-smoothstep(.003,.047,fw));
      float flecks=(h2(floor(p*115.))-.5)*(1.-smoothstep(.002,.012,fw));
      diffuseColor.rgb*=.94+.18*coarse+.13*wear+.26*grain+.25*flecks;`)
  }
}

/** Andenes y empedrado nuevos, alineados con el parque. */
function paving(mat: THREE.MeshStandardMaterial) {
  const slabs = mat.name.includes('Anden') ? 'vec2(1.5,1.2)' : mat.name.includes('Arena') ? 'vec2(.26,.115)' : 'vec2(.3,.24)'
  mat.customProgramCacheKey = () => 'piso' + slabs
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q=mat2(.9455,.3256,-.3256,.9455)*vec2(vW.x,-vW.z), sz=${slabs}, c=q/sz; c.x+=.5*mod(floor(c.y),2.);
      vec2 e=min(fract(c),1.-fract(c))*sz; float far=clamp(fwidth(c.y)*1.6,0.,1.);
      float joint=mix(1.-smoothstep(.004,.016,min(e.x,e.y)),.06,far);
      diffuseColor.rgb*=mix(.84+.26*h2(floor(c)),.97,far)*(.88+.2*n2(q*.3))*(.94+.1*n2(q*9.)); diffuseColor.rgb*=1.-.5*joint;`)
  }
}

/**
 * Adoquín en abanico de los senderos del Parque Caldas: cada baldosa trae un cuarto de círculo y cuatro lo completan.
 * El color del vértice no es color: rojo y verde dicen el punto del paño, y el azul, cuántas baldosas tiene a lo largo y a lo ancho.
 */
function cobbles(mat: THREE.MeshStandardMaterial) {
  // Adoquín y ladrillo se recortan por la misma arista en el modelo.
  mat.customProgramCacheKey = () => 'adoquin'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `
      float cd=floor(vColor.b*63.+.5); vec2 nt=vec2(floor(cd/8.)+1.,mod(cd,8.)+1.), t=vColor.rg*nt;
      // Las cuatro baldosas comparten el centro (1,1) de cada paño de 2 × 2.
      vec2 q=abs(mod(t,2.)-1.);
      float w=max(fwidth(t.x),fwidth(t.y)), far=smoothstep(.05,.22,w), r=length(q)*6., k=floor(r);
      // Dentro del círculo, hiladas curvas con las piedras trabadas; en las esquinas, cuadradas.
      float n=floor(k*1.45+1.), an=atan(q.y,max(q.x,1e-6))/1.5707963*n; vec2 c=vec2(fract(an),fract(r)), id=vec2(floor(an),k); vec2 e=min(c,1.-c)*vec2(1.5708*max(r,.5)/n,1.);
      if(r>=6.){ vec2 g=q*6.; id=floor(g)+31.; e=min(fract(g),1.-fract(g)); e.x=min(e.x,max(r-6.,0.)); }
      vec2 b=min(fract(t),1.-fract(t))*6.;
      float joint=1.-smoothstep(.05,.05+.09+w*5.,min(min(e.x,e.y),min(b.x,b.y))), v=h2(id+floor(t)*17.+floor(vW.xz*.6));
      vec3 stone=vec3(.160,.152,.140)*mix(.72+.56*v,1.,far)*(.86+.28*n2(vW.xz*1.1))*(.9+.2*n2(vW.xz*38.));
      diffuseColor.rgb=mix(mix(stone,vec3(.035,.034,.032),joint*.85),vec3(.126,.120,.111)*(.88+.24*n2(vW.xz*1.1)),far);`)
  }
}

/** Losas grandes de concreto lavado, con la junta oscura. */
function bigSlabs(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'losas'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q=mat2(.9455,.3256,-.3256,.9455)*vec2(vW.x,-vW.z)/1.45, e=min(fract(q),1.-fract(q))*1.45; float w=max(fwidth(vW.x),fwidth(vW.z)), far=smoothstep(.12,.7,w);
      float joint=mix(1.-smoothstep(.012+w*.4,.03+w*1.4,min(e.x,e.y)),.05,far);
      diffuseColor.rgb*=mix(.80+.34*h2(floor(q)),.97,far)*(.80+.32*n2(vW.xz*.7))*(.93+.13*n2(vW.xz*23.)*(1.-far))*(1.-.55*joint);`)
  }
}

/** Muro de piedra partida: bloques irregulares con la junta hundida. */
function rubble(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'piedra-partida'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 nw=normalize(cross(dFdx(vW),dFdy(vW))); vec2 q=(abs(nw.y)>.6?vW.xz:vec2(abs(nw.x)>abs(nw.z)?vW.z:vW.x,vW.y))/vec2(.34,.25), ci=floor(q), id=ci; float w=max(fwidth(q.x),fwidth(q.y)), far=smoothstep(.25,.9,w), d1=9., d2=9.;
      if(far<1.) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=ci+vec2(i,j), o=g+.5+(vec2(h2(g),h2(g+37.))-.5)*.75-q; float d=length(o); if(d<d1){d2=d1;d1=d;id=g;} else d2=min(d2,d); }
      float joint=1.-smoothstep(.02,.10+w*.6,(d2-d1)*.5);
      diffuseColor.rgb*=mix(mix(vec3(.62+.85*h2(id+3.)),vec3(1.35,1.3,1.2),joint*.6),vec3(1.05),far)*(.78+.36*n2(vW.xz*.8+vW.y));`)
  }
}

/** Empedrado de piedra redonda de río, cada una de su tamaño y tono, asentada en argamasa oscura. */
function riverStones(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'empedrado'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q=vW.xz/vec2(.21,.17), ci=floor(q), id=ci; float w=max(fwidth(q.x),fwidth(q.y)), far=smoothstep(.25,.9,w), d1=9., d2=9.;
      if(far<1.) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=ci+vec2(i,j), o=g+.5+(vec2(h2(g),h2(g+37.))-.5)*.62-q; float d=length(o); if(d<d1){d2=d1;d1=d;id=g;} else d2=min(d2,d); }
      float v=h2(id+5.), edge=(d2-d1)*.5, joint=1.-smoothstep(.03,.12+w*.6,edge), dome=.80+.34*smoothstep(.04,.38,edge), dirt=.80+.36*n2(vW.xz*.45);
      vec3 stone=mix(vec3(.86,.84,.80),vec3(1.12,1.0,.82),step(.72,h2(id+11.)))*(.62+.72*v)*dome;
      diffuseColor.rgb*=mix(mix(stone,vec3(.36,.33,.29),joint),vec3(.78,.75,.70),far)*dirt;`)
  }
}

/** Piedra de río de los Quingos. El empedrado de la huella se proyecta
 * desde arriba. Los frentes de cada grada y los muros tienen su propio
 * plano de proyección para que la piedra no se estire en vertical. */
function hillStone(mat: THREE.MeshStandardMaterial) {
  const wall = mat.name.includes('Muro piedra')
  mat.roughness = .94
  mat.customProgramCacheKey = () => 'quingos-' + (wall ? 'muro' : 'paso')
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 slope=abs(normalize(cross(dFdx(vW),dFdy(vW))));
      vec2 plane=slope.y>.58 ? vW.xz : vec2(slope.x>slope.z?vW.z:vW.x,vW.y);
      vec2 grid=plane/${wall ? 'vec2(.268,.211)' : 'vec2(.174,.143)'};
      float spread=max(fwidth(grid.x),fwidth(grid.y));
      float far=smoothstep(.21,.87,spread);
      float grain=(1.-smoothstep(.054,.29,spread))*(n2(plane*38.)-.5);
      float patina=n2(plane*1.77+.30*n2(plane*3.51));
      vec2 xy=grid+.20*vec2(n2(grid*1.35),n2(grid*1.24+52.1))+.11*grain;
      vec2 at=floor(xy), id=at, norm=vec2(0.);
      float d1=9.,d2=9.;
      if(far<1.) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
        vec2 cell=at+vec2(i,j), offset=cell+.5+(vec2(h2(cell),h2(cell+37.))-.5)*.86-xy;
        float d=length(offset);
        if(d<d1){d2=d1;d1=d;id=cell;norm=offset;}
        else d2=min(d2,d);
      }
      float radius=min((d2-d1)*.5,.6-.82*d1);
      float joint=1.-smoothstep(.007,.065+spread*.51,radius);
      float roundness=smoothstep(.012,.235,radius);
      float tone=h2(id+8.);
      float highlight=(.56+roundness*.43-.37*norm.y+.20*norm.x);
      vec3 rock=mix(vec3(.66,.69,.67),vec3(1.18,1.08,.93),tone);
      rock*=highlight*(.56+.88*h2(id+17.));
      vec3 fill=${wall ? 'vec3(.24,.229,.21)' : 'vec3(.53,.50,.46)'};
      vec3 rough=mix(mix(rock,fill,joint),vec3(.699,.67,.636),far);
      float moss=smoothstep(.63,.94,patina+.19*grain+.092*joint);
      vec3 wet=mix(vec3(1.),vec3(.54,.742,.268),moss*${wall?'1.':'.46'});
      diffuseColor.rgb*=wet*rough*(.73+.4*patina+.44*grain+.15*n2(plane*6.3));`)
  }
}

/** Recebo en los accesos sin pavimento. El grano fino se filtra al alejarse. */
function gravel(mat: THREE.MeshStandardMaterial) {
  mat.roughness = .99
  mat.customProgramCacheKey = () => 'recebo'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p=vW.xz;
      float pixel=max(fwidth(p.x),fwidth(p.y));
      float terrain=n2(p*1.05+.66*n2(p*1.81));
      float pebble=(n2(p*19.)-.5)*(1.-smoothstep(.02,.106,pixel));
      float chip=(h2(floor(p*63.))-.5)*(1.-smoothstep(.007,.02,pixel));
      vec3 mud=mix(vec3(.46,.434,.407),vec3(1.,.97,.94),smoothstep(.01,.7,terrain));
      diffuseColor.rgb*=mud*(.928+.22*(n2(p*5.)-.5)+.55*pebble+.35*chip);`)
  }
}

/** Hojas de los árboles del parque: dejan pasar algo de sol, así la sombra no queda negra. */
function leaves(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'hojas'
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(.62,.60,.40);') }
}

/** Mismo color y coordenadas en el parque y en el talud que llega al sendero. */
const GRASS = `
      vec3 grassAt(vec3 color) {
        float w=max(fwidth(vW.x),fwidth(vW.z));
        float fine=mix(n2(vW.xz*17.)*.6+n2(vW.xz*41.)*.4,.5,clamp(w*9.,0.,1.));
        vec3 blades=color*(.62+.55*n2(vW.xz*.55))*(.6+.85*fine);
        return mix(blades,vec3(.10,.07,.045),smoothstep(.70,.9,n2(vW.xz*.9+9.))*.6);
      }`

/** Prado de las jardineras. */
function lawn(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'prado'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}${GRASS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb=grassAt(diffuseColor.rgb);`)
  }
}

/** Colores continuos de la pista, las losas y el césped a ambos lados del sendero. */
function sportsSurface(mat: THREE.MeshStandardMaterial) {
  mat.roughness = .91
  mat.customProgramCacheKey = () => 'parque-deportivo'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}${GRASS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p=mat2(.94551858,.32556815,-.32556815,.94551858)*vec2(vW.x,-vW.z);
      float fw=max(fwidth(p.x),fwidth(p.y));
      vec3 tone=diffuseColor.rgb;
      float small=mix(n2(p*25.)*.62+n2(p*43.)*.38,.5,smoothstep(.007,.114,fw));
      float cloud=n2(p*.33)*.55+n2(p*.105)*.45;
      if(tone.g>tone.r*1.33 && tone.b<.068) {
        diffuseColor.rgb=grassAt(vec3(.075,.15,.035));
      } else if(tone.g>tone.r*1.33 && tone.b<.107) {
        float trim=.035*sin(dot(p,vec2(-.4458,.8951))*1.6);
        vec3 turf=tone*(.49+.51*cloud+.54*small+trim);
        diffuseColor.rgb=mix(turf,vec3(.155,.107,.063),.05*smoothstep(.60,.88,n2(p*.83)));
      } else if(tone.r>tone.g*3.) {
        vec2 delta=p-vec2(826.91,-251.28);
        float u=dot(delta,vec2(.95891,-.28370)),v=dot(delta,vec2(.28370,.95891));
        float lane=length(vec2(max(abs(u)-28.94,0.),v));
        float wear=1.-smoothstep(.3,2.3,abs(lane-16.9));
        diffuseColor.rgb=tone*(.78+.21*cloud+.18*small+.065*wear);
      } else {
        vec2 q=mat2(.95891,.28370,-.28370,.95891)*(p-vec2(826.91,-251.28));
        vec2 cell=vec2(2.49,2.71);
        vec2 grid=abs(fract(q/cell+.5)-.5)*cell;
        float cut=(1.-smoothstep(.006,.015+.84*fw,min(grid.x,grid.y)))*(1.-smoothstep(.047,.25,fw));
        float delta=h2(floor(q/cell))-.5;
        diffuseColor.rgb=tone*(.69+.29*cloud+.13*small+.078*n2(p*3.7)+.069*delta-.22*cut);
      }`)
  }
}

/** Río Molino. La pendiente del cauce está en la malla, el brillo depende de la mirada. */
function river(mat: THREE.MeshStandardMaterial) {
  mat.roughness = .41
  mat.customProgramCacheKey = () => 'molino'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 channel=mat2(.9455,.3256,-.3256,.9455)*vec2(vW.x,-vW.z);
      float fw=max(fwidth(channel.x),fwidth(channel.y));
      float bed=n2(channel*vec2(.45,.95));
      vec2 warp=channel+vec2(.35,.09)*bed;
      float wave=(n2(warp*vec2(1.25,6.0))-.5)*(1.-smoothstep(.048,.38,fw));
      float swell=(n2(warp*vec2(4.,22.))-.5)*(1.-smoothstep(.016,.1,fw));
      vec3 look=normalize(cameraPosition-vW);
      float glint=pow(clamp(1.-abs(look.y)+.75*wave+.52*swell,0.,1.),4.);
      vec3 stream=mix(vec3(.049,.083,.059),vec3(.102,.133,.087),bed);
      diffuseColor.rgb=mix(stream,vec3(.27,.38,.42),.44*glint)*(.96+.25*wave+.28*swell);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance+=glint*vec3(.033,.042,.062);`)
  }
}

/** Pintura de tráfico. Atenuar el grano y los pequeños desconchones al alejarse. */
function roadPaint(mat: THREE.MeshStandardMaterial) {
  mat.roughness = .86
  mat.polygonOffset = true
  mat.polygonOffsetFactor = -1
  mat.polygonOffsetUnits = -1
  mat.customProgramCacheKey = () => 'pintura-vial'
  mat.onBeforeCompile = (s) => {
    s.vertexShader = vertexWorld(s.vertexShader)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p=vW.xz;
      float fw=max(fwidth(p.x),fwidth(p.y));
      float wear=n2(p*2.1)*.5+n2(p*11.)*.33+n2(p*37.)*.17;
      float chips=smoothstep(.53,.69,wear)*(1.-smoothstep(.021,.19,fw));
      diffuseColor.rgb=mix(diffuseColor.rgb*(.84+.16*n2(p*1.3)),vec3(.196,.196,.188),chips*.82);`)
  }
}
