import { track } from '@/components/track'

/** La misma dirección con otra consulta: evita la caché de la respuesta que falló. En el sitio publicado, además, salta el CDN. */
export const direct = (url: string) => `${url}${url.includes('?') ? '&' : '?'}directo=1`

/** Carga un archivo y, si falla (red, operador, DNS), lo pide una vez más. */
export async function load<T>(url: string, get: (url: string) => Promise<T>): Promise<T> {
  try { return await get(url) } catch (e) {
    track('respaldo', { archivo: url.split('/').pop()!.split('?')[0], motivo: String((e as Error)?.message ?? (e as Event)?.type ?? e).slice(0, 120) })
    return get(direct(url))
  }
}
