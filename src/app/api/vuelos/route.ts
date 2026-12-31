import { Pool } from 'pg'

export const dynamic = 'force-dynamic'

/** Tramos por minuto entre todo el mundo, puntos por tramo y tamaño al que se deja de guardar. */
const PER_MINUTE = 400, MAX_POINTS = 64, MAX_BYTES = 500_000_000, SHOWN = 6000
/** Hasta dónde llega el mapa, en decímetros: x, y, z. */
const LOW = [-15000, -500, -15000], HIGH = [18000, 3600, 13000]

let pool: Pool | null = null, ready: Promise<unknown> | null = null
function db() {
  if (!process.env.VUELOS_DATABASE_URL) return null
  pool ??= new Pool({ connectionString: process.env.VUELOS_DATABASE_URL, max: 4, connectionTimeoutMillis: 4000 })
  ready ??= pool.query('create table if not exists vuelos (id bigint generated always as identity primary key, dia date not null default current_date, metros integer not null, puntos smallint[] not null)').catch((e) => { ready = null; throw e })
  return ready.then(() => pool!)
}

let minute = 0, count = 0, full = false, checked = 0

/** Recibe un tramo: una lista plana x, y, z en decímetros. No se guarda ni la dirección IP ni la hora, solo el día. */
export async function POST(req: Request) {
  const no = (status: number) => new Response(null, { status })
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return no(403)
  if (Number(req.headers.get('content-length') ?? Infinity) > 4000) return no(413)
  const now = Math.floor(Date.now() / 60_000); if (now !== minute) { minute = now; count = 0 }
  if (++count > PER_MINUTE || full) return no(429)
  let p: unknown; try { p = JSON.parse((await req.text()).slice(0, 4000)) } catch { return no(400) }
  if (!Array.isArray(p) || p.length % 3 || p.length < 9 || p.length > MAX_POINTS * 3) return no(400)
  if (!p.every((v, i) => Number.isInteger(v) && v >= LOW[i % 3] && v <= HIGH[i % 3])) return no(400)
  let length = 0
  for (let i = 3; i < p.length; i += 3) { const d = Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]); if (d > 420) return no(400); length += d }
  try {
    const c = await db(); if (!c) return no(204)
    if (now - checked > 60) { checked = now; full = Number((await c.query("select pg_total_relation_size('vuelos') as n")).rows[0].n) > MAX_BYTES }
    await c.query('insert into vuelos (metros, puntos) values ($1, $2)', [Math.round(length / 10), p])
    return no(204)
  } catch (e) { console.error('vuelos', (e as Error).message); return no(503) }
}

let shown: { at: number; body: string } | null = null
/** Los tramos más recientes, vistos desde arriba (x, z en metros), y los kilómetros que suman todos. */
export async function GET() {
  try {
    if (!shown || Date.now() - shown.at > 60_000) {
      const c = await db(); if (!c) return Response.json({ km: 0, tramos: [] })
      const [all, rows] = await Promise.all([c.query('select coalesce(sum(metros), 0) as m from vuelos'), c.query('select puntos from vuelos order by id desc limit $1', [SHOWN])])
      const tramos = rows.rows.map(({ puntos: p }: { puntos: number[] }) => { const o: number[] = []; for (let i = 0; i < p.length; i += 3) o.push(Math.round(p[i] / 10), Math.round(p[i + 2] / 10)); return o })
      shown = { at: Date.now(), body: JSON.stringify({ km: Math.round(Number(all.rows[0].m) / 100) / 10, tramos }) }
    }
    return new Response(shown.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })
  } catch (e) { console.error('vuelos', (e as Error).message); return new Response(null, { status: 503 }) }
}
