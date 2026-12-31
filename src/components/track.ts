type Umami = { track: (event: string, data?: Record<string, string | number>) => void }

/** Cuenta algo que pasó en la página. Si las métricas no cargaron, no hace nada. */
export function track(event: string, data?: Record<string, string | number>) {
  try { (window as unknown as { umami?: Umami }).umami?.track(event, data) } catch { /* las métricas nunca estorban */ }
}
