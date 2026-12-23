import type { DanceVideo } from './types'

/** Comptes de 1 à 8, en fonctions pures. Les temps sont ceux de la vidéo : ils restent justes à toutes les vitesses. */
export type Beat = NonNullable<DanceVideo['beat']>

export const MIN_TAPS = 8
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
const mod = (n: number, m: number) => ((n % m) + m) % m
export const periodOf = (b: Beat) => 60 / b.bpm

/** Ramène le « 1 » au tout premier de la vidéo. */
const normal = (bpm: number, one: number): Beat => ({ bpm, firstOneSec: mod(one, (8 * 60) / bpm) })

/** Tempo d'après les touches (temps de la vidéo). La première touche tombe sur un « 1 ». Une touche oubliée ou de trop ne fausse pas tout. */
export function tapTempo(taps: number[]): Beat | null {
  if (taps.length < MIN_TAPS) return null
  const first = taps[0]!
  const period = median(taps.slice(1).map((t, i) => t - taps[i]!))
  if (period < 0.2 || period > 2) return null
  // Droite la plus proche de toutes les touches : les petites avances et les petits retards se compensent.
  const points = taps.map((t) => [Math.round((t - first) / period), t] as const)
  const mk = points.reduce((n, [k]) => n + k, 0) / points.length
  const mt = points.reduce((n, [, t]) => n + t, 0) / points.length
  const slope = points.reduce((n, [k, t]) => n + (k - mk) * (t - mt), 0) / points.reduce((n, [k]) => n + (k - mk) ** 2, 0)
  const good = Math.abs(slope / period - 1) < 0.08 ? slope : period
  return normal(60 / good, mt - mk * good)
}

/** Déplace le « 1 » d'un ou plusieurs temps. */
export const shiftOne = (b: Beat, beats: number): Beat => normal(b.bpm, b.firstOneSec + beats * periodOf(b))
/** Le même tempo sur un autre repère de temps : la chanson calée sur la vidéo. */
export const shiftBeat = (b: Beat, sec: number): Beat => normal(b.bpm, b.firstOneSec + sec)
/** Deux fois plus vite, ou deux fois plus lent : on tape souvent un temps sur deux. */
export const scaleTempo = (b: Beat, by: number): Beat => normal(b.bpm * by, b.firstOneSec)

/** Numéro du temps en cours depuis le premier « 1 », puis le compte affiché. */
export const beatAt = (b: Beat, sec: number) => Math.floor((sec - b.firstOneSec) / periodOf(b) + 1e-6)
export const countOf = (beat: number) => mod(beat, 8) + 1
export const timeOfBeat = (b: Beat, beat: number) => b.firstOneSec + beat * periodOf(b)

/** Le « 1 » le plus proche. */
export function nearestOne(b: Beat, sec: number): number {
  const bar = 8 * periodOf(b)
  return b.firstOneSec + Math.round((sec - b.firstOneSec) / bar) * bar
}
