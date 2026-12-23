import type { DanceVideo, Take } from './types'

/** Passages d'un repère de temps à l'autre. Tout se ramène au temps de la vidéo du professeur (`ref`). */

type Clock = Pick<Take, 'refStartSec' | 'delaySec' | 'rate'>

/** Instant de la vidéo du professeur pour un instant de la prise. */
export const refOfTake = (t: Clock, takeSec: number) => t.refStartSec + (takeSec - t.delaySec) * t.rate
/** L'inverse. */
export const takeOfRef = (t: Clock, refSec: number) => (refSec - t.refStartSec) / t.rate + t.delaySec

export const musicOfRef = (v: Pick<DanceVideo, 'musicOffsetSec'>, refSec: number) => refSec + (v.musicOffsetSec ?? 0)

/** Passage de la vidéo du professeur que la prise couvre. */
export function rangeOfTake(t: Clock & Pick<Take, 'durationSec'>, videoSec: number): { startSec: number; endSec: number } {
  const startSec = Math.min(videoSec, Math.max(0, refOfTake(t, 0)))
  return { startSec, endSec: Math.max(startSec + 0.5, Math.min(videoSec, refOfTake(t, t.durationSec))) }
}

export const MARK_MARGIN_SEC = 3
/** Ce qu'on retravaille autour d'une erreur : 3 s avant, 3 s après. */
export const rangeOfMark = (refSec: number, videoSec: number) => ({ startSec: Math.max(0, refSec - MARK_MARGIN_SEC), endSec: Math.min(videoSec, refSec + MARK_MARGIN_SEC) })
