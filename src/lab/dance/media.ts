/** Outils communs aux tests de la section Danse (phase D0). */
export type Media = HTMLMediaElement & { webkitPreservesPitch?: boolean }

export const RATES = [0.5, 0.75, 1]
export const fmtRate = (r: number) => `${String(r).replace('.', ',')}x`

/** Change la vitesse en gardant la hauteur du son. Renvoie faux si le navigateur ne connaît pas ce réglage. */
export function applyRate(m: Media, rate: number): boolean {
  const known = 'preservesPitch' in m || 'webkitPreservesPitch' in m
  if ('preservesPitch' in m) m.preservesPitch = true
  if ('webkitPreservesPitch' in m) m.webkitPreservesPitch = true
  m.playbackRate = rate
  return known
}

/** Place un média à un instant et attend qu'il y soit (3 s au plus). */
export function seek(m: HTMLMediaElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { window.clearTimeout(timer); m.removeEventListener('seeked', done); resolve() }
    const timer = window.setTimeout(done, 3000)
    m.addEventListener('seeked', done)
    m.currentTime = t
  })
}

/** Même chose, et renvoie le temps mis en millisecondes. */
export async function timedSeek(m: HTMLMediaElement, t: number): Promise<number> {
  const t0 = performance.now()
  await seek(m, t)
  return performance.now() - t0
}

export const summary = (xs: number[]) => {
  if (!xs.length) return 'aucune mesure'
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length
  return `moyenne ${avg.toFixed(0)} ms, maximum ${Math.max(...xs).toFixed(0)} ms (${xs.length} mesures)`
}

/** Durée utilisable, même quand le fichier filmé n'annonce pas la sienne. */
export const safeDuration = (m: HTMLMediaElement) => (Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0)

export const errText = (e: unknown) => `${(e as Error).name} ${(e as Error).message}`
