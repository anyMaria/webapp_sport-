/** Comment ramener la vidéo sur la musique, selon son écart (positif : la vidéo est en avance). Pur, testé. */
export const JUMP_SEC = 0.25
export const DEAD_SEC = 0.015
const MAX_NUDGE = 0.15

export type Fix = { kind: 'jump' } | { kind: 'rate'; rate: number }

/** Petit écart : la vidéo accélère ou ralentit un peu, sans saut visible. Grand écart : elle saute. */
export function correction(errorSec: number, rate: number): Fix {
  if (Math.abs(errorSec) > JUMP_SEC) return { kind: 'jump' }
  if (Math.abs(errorSec) < DEAD_SEC) return { kind: 'rate', rate }
  const nudge = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, errorSec * 1.5))
  return { kind: 'rate', rate: rate * (1 - nudge) }
}

/** Écart entre deux positions d'une même boucle, en passant par le raccord si c'est plus court. */
export function loopError(videoSec: number, musicSec: number, lenSec: number): number {
  const d = videoSec - musicSec
  return d > lenSec / 2 ? d - lenSec : d < -lenSec / 2 ? d + lenSec : d
}
