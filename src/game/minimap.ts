import * as THREE from 'three'
import { LANDMARKS, type CustomPin, type NavDest } from './landmarks'
import { drawStreetMap } from './streetMap'

const INK = '#1b222c', RED = '#c43c2a', DEST = '#ff7a61', DONE = '#58d3a2', USER = '#f5b731'

/** El minimapa: plano vectorial de calles de Popayán que gira con la mirada. */
export class Minimap {
  private view: HTMLCanvasElement | null = null
  private range = 95
  attach(view: HTMLCanvasElement | null) { this.view = view }

  draw(
    dt: number,
    at: THREE.Vector3,
    look: number,
    heading: number,
    speed: number,
    spot: THREE.Vector3 | null,
    places: boolean,
    done: Set<string>,
    dest: NavDest,
    customPins: CustomPin[],
  ) {
    const v = this.view, g = v?.getContext('2d'); if (!v || !g) return
    const dpr = Math.min(window.devicePixelRatio, 2), css = v.clientWidth, px = Math.round(css * dpr); if (!px) return
    if (v.width !== px || v.height !== px) v.width = v.height = px

    const want = 85 + THREE.MathUtils.clamp(at.y, 0, 150) * 0.85 + THREE.MathUtils.clamp(speed - 10, 0, 20) * 2.3
    this.range += dt > 0 ? (want - this.range) * (1 - Math.exp(-1.5 * dt)) : 0
    const r = css / 2, rim = r - 2, m = rim / this.range, turn = look + Math.PI

    g.setTransform(dpr, 0, 0, dpr, r * dpr, r * dpr)
    g.clearRect(-r, -r, css, css)
    g.save()
    g.beginPath(); g.arc(0, 0, rim, 0, 7); g.clip()
    drawStreetMap(g, { cx: at.x, cz: at.z, scale: m, angle: turn, w: css, h: css, labels: css >= 140 })
    g.restore()

    // Cono suave de visión
    const cone = g.createRadialGradient(0, 0, 4, 0, 0, rim * 0.82)
    cone.addColorStop(0, 'rgb(27 34 44 / 0.16)')
    cone.addColorStop(1, 'rgb(27 34 44 / 0)')
    g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, rim * 0.82, -Math.PI / 2 - 0.58, -Math.PI / 2 + 0.58); g.fill()

    const cos = Math.cos(turn), sin = Math.sin(turn)
    const place = (x: number, z: number, max: number): [number, number] => {
      const a = (x - at.x) * m, b = (z - at.z) * m, l = Math.hypot(a, b), k = l > max ? max / l : 1
      return [(a * cos - b * sin) * k, (a * sin + b * cos) * k]
    }

    g.lineWidth = 4; g.strokeStyle = '#fff'; g.beginPath(); g.arc(0, 0, rim, 0, 7); g.stroke()
    if (spot) {
      const [x, y] = place(spot.x, spot.z, rim - 5)
      g.lineWidth = 2; g.strokeStyle = INK; g.beginPath(); g.arc(x, y, 4, 0, 7); g.stroke()
    }

    // Sitios oficiales activos
    LANDMARKS.forEach((p, i) => {
      const mark = dest?.kind === 'site' && dest.index === i
      if (!mark && (!places || Math.hypot(p.x - at.x, p.z - at.z) * m > rim - 10)) return
      const [x, y] = place(p.x, p.z, rim - 12)
      g.beginPath(); g.arc(x, y, mark ? 6.5 : 4.8, 0, 7)
      g.fillStyle = mark ? DEST : done.has(p.name) ? DONE : '#fff'
      g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke()
    })

    // Pines propios colocados por el jugador
    for (const p of customPins) {
      const mark = dest?.kind === 'pin' && dest.id === p.id
      if (!mark && Math.hypot(p.x - at.x, p.z - at.z) * m > rim - 10) continue
      const [x, y] = place(p.x, p.z, rim - 12)
      g.save()
      g.translate(x, y)
      const rad = mark ? 6.8 : 5.6
      g.beginPath()
      g.moveTo(0, -rad)
      g.lineTo(rad, 0)
      g.lineTo(0, rad)
      g.lineTo(-rad, 0)
      g.closePath()
      g.fillStyle = mark ? DEST : USER
      g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke()
      g.restore()
    }

    // Norte (-z)
    const nx = sin * (rim - 11), ny = -cos * (rim - 11)
    g.fillStyle = INK; g.beginPath(); g.arc(nx, ny, 9, 0, 7); g.fill()
    g.fillStyle = '#fff'; g.font = '700 11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText('N', nx, ny + 0.5)

    // La paloma en el centro
    g.save(); g.rotate(look - heading)
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7); g.closePath()
    g.fillStyle = RED; g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(); g.fill()
    g.restore()
  }
}
