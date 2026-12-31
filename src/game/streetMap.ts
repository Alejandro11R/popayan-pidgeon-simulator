import { BUILDINGS, PARKS, RIVERS, ROADS, STREET_LABELS } from './streetsData'

type Paths = {
  parks: Path2D
  rivers: Path2D
  buildings: Path2D
  major: Path2D
  streets: Path2D
  paths: Path2D
  bridgesMajor: Path2D
  bridgesPath: Path2D
}

let cached: Paths | null = null

function addPoly(target: Path2D, pts: number[], close: boolean, clip = false) {
  let pen = false
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], z = pts[i + 1]
    if (clip && (x < -1500 || x > 1800 || z < -1500 || z > 1300)) { pen = false; continue }
    if (!pen) { target.moveTo(x, z); pen = true } else target.lineTo(x, z)
  }
  if (close && pen) target.closePath()
}

function getPaths(): Paths {
  if (cached) return cached
  const parks = new Path2D(), rivers = new Path2D(), buildings = new Path2D()
  const major = new Path2D(), streets = new Path2D(), paths = new Path2D()
  const bridgesMajor = new Path2D(), bridgesPath = new Path2D()

  for (const p of PARKS) addPoly(parks, p, true)
  for (const r of RIVERS) addPoly(rivers, r, false, true)
  for (const b of BUILDINGS) addPoly(buildings, b, true)
  for (const r of ROADS) {
    if (r.b) addPoly(r.t === 1 ? bridgesPath : bridgesMajor, r.p, false)
    else if (r.t === 3) addPoly(major, r.p, false)
    else if (r.t === 2) addPoly(streets, r.p, false)
    else addPoly(paths, r.p, false)
  }
  cached = { parks, rivers, buildings, major, streets, paths, bridgesMajor, bridgesPath }
  return cached
}

export type MapCamera = {
  /** Coordenada mundo (x, z) en el centro del lienzo. */
  cx: number
  cz: number
  /** Píxeles CSS por metro. */
  scale: number
  /** Giro del mapa en radianes (0 = norte arriba). */
  angle: number
  /** Ancho y alto del lienzo en píxeles CSS. */
  w: number
  h: number
  /** Mostrar nombres de calles cuando el zoom lo permite. */
  labels?: boolean
}

/**
 * Dibuja el plano vectorial de calles, parques, río Molino y edificios de Popayán
 * centrado en `cam` sobre un contexto 2D cuya matriz base ya incluye `dpr` con origen en (w/2, h/2).
 */
export function drawStreetMap(g: CanvasRenderingContext2D, cam: MapCamera) {
  const P = getPaths()
  const { cx, cz, scale: s, angle, w, h, labels = true } = cam
  const diag = Math.hypot(w, h) / 2 + 4

  // Fondo de manzanas (cal cálida de la ciudad blanca)
  g.fillStyle = '#e7e2d7'
  g.fillRect(-diag, -diag, diag * 2, diag * 2)

  g.save()
  g.rotate(angle)
  g.scale(s, s)
  g.translate(-cx, -cz)
  g.lineCap = 'round'
  g.lineJoin = 'round'

  // Parques y zonas verdes
  g.fillStyle = '#bfd2a5'
  g.fill(P.parks)
  g.strokeStyle = '#a5bc87'
  g.lineWidth = Math.max(0.8, 1 / s)
  g.stroke(P.parks)

  // Río Molino
  g.strokeStyle = '#96c0dc'
  g.lineWidth = 9
  g.stroke(P.rivers)

  // Bordes/andenes de las calles (casing cartográfico)
  const rim = Math.max(1.1, 1.8 / s)
  g.strokeStyle = '#c5bfb2'
  g.lineWidth = 7.4 + rim
  g.stroke(P.streets)
  g.lineWidth = 10.2 + rim
  g.stroke(P.major)

  // Senderos peatonales (Parque Caldas, Mosquera, escalinatas)
  if (s >= 0.32) {
    g.strokeStyle = '#f5f2eb'
    g.lineWidth = Math.max(2.2, 1.5 / s)
    g.stroke(P.paths)
  }

  // Calzadas blancas limpias
  g.strokeStyle = '#ffffff'
  g.lineWidth = 7.4
  g.stroke(P.streets)
  g.strokeStyle = '#fffdf7'
  g.lineWidth = 10.2
  g.stroke(P.major)

  // Puentes sobre el río Molino (Humilladero, Custodia, etc.)
  g.strokeStyle = '#9e9688'
  g.lineWidth = 10.5 + rim
  g.stroke(P.bridgesMajor)
  g.lineWidth = 6.2 + rim
  g.stroke(P.bridgesPath)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 9.5
  g.stroke(P.bridgesMajor)
  g.strokeStyle = '#f7f4ec'
  g.lineWidth = 5.2
  g.stroke(P.bridgesPath)

  // Huellas de edificios patrimoniales e iglesias
  g.fillStyle = '#d3ccc0'
  g.fill(P.buildings)
  g.strokeStyle = '#b1a99b'
  g.lineWidth = Math.max(0.7, 1 / s)
  g.stroke(P.buildings)

  g.restore()

  // Rótulos de calles orientados para leerse siempre al derecho
  if (labels && s >= 0.42) {
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const fontPx = s > 1.3 ? 11.5 : s > 0.75 ? 10.5 : 9.5
    g.save()
    g.font = `600 ${fontPx}px system-ui, -apple-system, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineWidth = 2.6
    g.strokeStyle = 'rgb(255 255 255 / 0.88)'
    g.fillStyle = '#525c6b'
    const pad = 28
    const placed: [number, number][] = []
    const minSep = s > 1.1 ? 58 : 72

    for (const lb of STREET_LABELS) {
      const dx = (lb.x - cx) * s, dz = (lb.z - cz) * s
      const sx = dx * cos - dz * sin, sy = dx * sin + dz * cos
      if (Math.abs(sx) > w / 2 - pad || Math.abs(sy) > h / 2 - pad) continue
      if (placed.some(([px, py]) => Math.hypot(px - sx, py - sy) < minSep)) continue
      placed.push([sx, sy])
      let a = lb.a + angle
      while (a > Math.PI) a -= Math.PI * 2
      while (a <= -Math.PI) a += Math.PI * 2
      if (a > Math.PI / 2) a -= Math.PI
      else if (a < -Math.PI / 2) a += Math.PI
      g.save()
      g.translate(sx, sy)
      g.rotate(a)
      g.strokeText(lb.n, 0, 0)
      g.fillText(lb.n, 0, 0)
      g.restore()
    }
    g.restore()
  }
}
