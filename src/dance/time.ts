import type { DanceVideo, Take } from './types'

/** Passages d'un repère de temps à l'autre. Tout se ramène au temps de la vidéo du professeur (`ref`). */

type Clock = Pick<Take, 'refStartSec' | 'delaySec' | 'rate'>

/** Instant de la vidéo du professeur pour un instant de la prise. */
export const refOfTake = (t: Clock, takeSec: number) => t.refStartSec + (takeSec - t.delaySec) * t.rate
/** L'inverse. */
export const takeOfRef = (t: Clock, refSec: number) => (refSec - t.refStartSec) / t.rate + t.delaySec

/**
 * Le fichier s'arrête avec l'enregistrement, mais ne commence pas forcément avec lui : la caméra met un moment à donner sa
 * première image. La différence de durée dit combien. Un écart invraisemblable vient d'une durée mal lue : on l'ignore.
 */
export function takeTiming(measuredSec: number, fileSec: number | null): { durationSec: number; leadSec: number } {
  const lead = fileSec === null ? 0 : measuredSec - fileSec
  return lead > -0.3 && lead < 1.5 && fileSec !== null ? { durationSec: fileSec, leadSec: lead } : { durationSec: measuredSec, leadSec: 0 }
}

/** Retard habituel de l'image filmée sur le geste (caméra) et du geste sur l'image du prof (écran), avant tout réglage. */
export const USUAL_DELAY_SEC = 0.1
const DELAY_KEY = 'danse-retard-camera'
const LAST_KEY = 'danse-derniere-prise'
/** Retard à prévoir pour une prise filmée ici : celui de la dernière prise calée à la main sur cet appareil. */
export function usualDelay(store: Pick<Storage, 'getItem'>): number {
  const n = Number(store.getItem(DELAY_KEY) ?? NaN)
  return Number.isFinite(n) && Math.abs(n) <= 1 ? n : USUAL_DELAY_SEC
}
/** Prise filmée avant cette mesure : on la recale une fois, à la première ouverture. */
export function retime(t: Take, fileSec: number): Partial<Take> | null {
  if (t.timed || !Number.isFinite(fileSec)) return null
  const { durationSec, leadSec } = takeTiming(t.durationSec, fileSec)
  return { durationSec, refStartSec: t.refStartSec + leadSec * t.rate, delaySec: t.delaySec || USUAL_DELAY_SEC, timed: true }
}
export const filmedHere = (store: Pick<Storage, 'setItem'>, takeId: string) => store.setItem(LAST_KEY, takeId)
/** Ne retient que la dernière prise filmée ici : une prise venue d'un autre appareil a une autre caméra. */
export function keepDelay(store: Pick<Storage, 'getItem' | 'setItem'>, takeId: string, delaySec: number): void {
  if (store.getItem(LAST_KEY) === takeId) store.setItem(DELAY_KEY, String(delaySec))
}

export const musicOfRef = (v: Pick<DanceVideo, 'musicOffsetSec'>, refSec: number) => refSec + (v.musicOffsetSec ?? 0)

/** Passage de la vidéo du professeur que la prise couvre. */
export function rangeOfTake(t: Clock & Pick<Take, 'durationSec'>, videoSec: number): { startSec: number; endSec: number } {
  const startSec = Math.min(videoSec, Math.max(0, refOfTake(t, 0)))
  return { startSec, endSec: Math.max(startSec + 0.5, Math.min(videoSec, refOfTake(t, t.durationSec))) }
}

export const MARK_MARGIN_SEC = 3
/** Ce qu'on retravaille autour d'une erreur : 3 s avant, 3 s après. */
export const rangeOfMark = (refSec: number, videoSec: number) => ({ startSec: Math.max(0, refSec - MARK_MARGIN_SEC), endSec: Math.min(videoSec, refSec + MARK_MARGIN_SEC) })
