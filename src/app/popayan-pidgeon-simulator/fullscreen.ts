/** Safari de iPad y de Mac viejo todavía usa su propio nombre. El iPhone no deja: ahí toca agregarla a la pantalla de inicio. */
type Old = { webkitRequestFullscreen?: () => void; webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element }
type Keys = { keyboard?: { lock?: (k: string[]) => Promise<void> } }

export const canFill = () => typeof document !== 'undefined' && !!(document.documentElement.requestFullscreen || (document.documentElement as Old).webkitRequestFullscreen)
export const installed = () => window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches
const filled = () => !!(document.fullscreenElement ?? (document as Old).webkitFullscreenElement)

export async function fill(on: boolean) {
  if (!canFill() || on === filled()) return
  const root = document.documentElement
  try {
    if (!on) { await (document.exitFullscreen ? document.exitFullscreen() : (document as Old).webkitExitFullscreen?.()); return }
    await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : (root as Old).webkitRequestFullscreen?.())
    // Donde se puede, Esc pausa sin sacar el juego de la pantalla completa. Mantenerla oprimida sí sale.
    await (navigator as Keys).keyboard?.lock?.(['Escape'])
  } catch { /* el juego sigue en la ventana */ }
}
