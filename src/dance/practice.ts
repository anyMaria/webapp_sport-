import type { DancePart } from './types'

/** Moteur de répétition, pur : quoi lire, à quelle vitesse, combien de fois. Il ne touche ni à la vidéo ni au son. */

export const RATES = [0.25, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5]
export const GAPS = [0, 3, 5, 10]

export type PracticePart = Pick<DancePart, 'id' | 'videoId' | 'name' | 'startSec' | 'endSec' | 'bestRate'>
export interface Range { startSec: number; endSec: number }

/** « Vitesse qui monte » : de `from` à `to`, par `step`, après `loops` boucles. En centièmes de vitesse (50 = 0,5x). */
export interface Climb { from: number; to: number; step: number; loops: number }
export const DEFAULT_CLIMB: Climb = { from: 50, to: 100, step: 25, loops: 3 }

export interface PracticeState {
  status: 'ready' | 'gap' | 'playing' | 'paused'
  /** Ce qui était en cours au moment de la pause. */
  pausedFrom: 'gap' | 'playing'
  parts: PracticePart[]
  index: number
  /** « Enchaîner » : de la première partie de la vidéo jusqu'à la partie en cours. */
  chain: boolean
  /** « Mélanger » : une autre partie de la même vidéo, au hasard, à chaque boucle. */
  shuffle: boolean
  /** Parties choisies une par une (musique seule) ; remplace `index` et `chain`. */
  picked: string[] | null
  rate: number
  gapSec: number
  climb: Climb
  climbOn: boolean
  /** Boucles finies depuis le début, puis depuis le dernier changement de vitesse. */
  loops: number
  stepLoops: number
  /** Change à chaque fois que la lecture doit repartir du début de l'extrait. */
  run: number
}

export type PracticeEvent =
  | { type: 'START' }
  | { type: 'LOOP_END' }
  | { type: 'GAP_DONE' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'RESTART' }
  | { type: 'NEXT_PART' }
  | { type: 'PREV_PART' }
  | { type: 'GO'; index: number }
  | { type: 'STEP_OK' }
  | { type: 'SET_RATE'; rate: number }
  | { type: 'SET_GAP'; gapSec: number }
  | { type: 'SET_CLIMB'; on: boolean; climb?: Partial<Climb> }
  | { type: 'SET_CHAIN'; on: boolean }
  | { type: 'SET_SHUFFLE'; on: boolean }
  | { type: 'PICK'; ids: string[] }
  | { type: 'SET_PARTS'; parts: PracticePart[] }

export function initPractice(parts: PracticePart[], partId?: string | null, mode: 'video' | 'music' = 'video'): PracticeState {
  const music = mode === 'music'
  const index = Math.max(0, parts.findIndex((p) => p.id === partId))
  return {
    status: 'ready', pausedFrom: 'playing', parts, index, picked: music ? parts.filter((p) => !partId || p.id === parts[index]?.id).map((p) => p.id) : null,
    chain: false, shuffle: false, rate: 1, gapSec: music ? 0 : 3, climb: DEFAULT_CLIMB, climbOn: false, loops: 0, stepLoops: 0, run: 0,
  }
}

/** Première partie de la même vidéo : on n'enchaîne pas d'une vidéo à l'autre. */
const chainStart = (s: Pick<PracticeState, 'parts' | 'index'>) => s.parts.findIndex((p) => p.videoId === s.parts[s.index]?.videoId)
export const activeParts = (s: Pick<PracticeState, 'parts' | 'index' | 'chain' | 'picked'>) => s.picked ? s.parts.filter((p) => s.picked!.includes(p.id)) : s.parts.slice(s.chain ? chainStart(s) : s.index, s.index + 1)

/** Passages à lire, dans l'ordre. Deux parties qui se touchent n'en font qu'un : pas de saut entre elles. */
export function rangesOf(s: Pick<PracticeState, 'parts' | 'index' | 'chain' | 'picked'>): Range[] {
  const out: Range[] = []
  for (const p of activeParts(s)) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.endSec - p.startSec) < 0.05) last.endSec = p.endSec
    else out.push({ startSec: p.startSec, endSec: p.endSec })
  }
  return out
}

const sameParts = (a: PracticePart[], b: PracticePart[]) => a.length === b.length && a.every((p, i) => { const q = b[i]!; return p.id === q.id && p.name === q.name && p.startSec === q.startSec && p.endSec === q.endSec })

export const canNext = (s: PracticeState) => s.index < s.parts.length - 1
export const canPrev = (s: PracticeState) => s.index > 0
/** « C'est bon » ajoute la partie suivante, tant qu'il en reste une dans la même vidéo. */
export const canStep = (s: PracticeState) => s.chain && s.parts[s.index + 1]?.videoId === s.parts[s.index]?.videoId && canNext(s)

/** Boucles restantes avant le prochain palier de vitesse ; null si la vitesse ne monte plus. */
export const loopsToClimb = (s: PracticeState) => (s.climbOn && Math.round(s.rate * 100) < s.climb.to ? s.climb.loops - s.stepLoops : null)

/** Partie d'avant ou d'après ; en choix libre, elle devient la seule choisie. */
const goTo = (s: PracticeState, index: number) => onNewExtract({ ...s, index, picked: s.picked && [s.parts[index]!.id] })

/** Autre partie de la même vidéo, tirée du numéro de départ : même état, même tirage. */
function otherPart(s: PracticeState): number {
  const pool = s.parts.map((p, i) => ({ p, i })).filter(({ p, i }) => i !== s.index && p.videoId === s.parts[s.index]?.videoId)
  let h = (s.run + 1) * 2654435761
  h = ((h ^ (h >>> 15)) * 2246822519) >>> 0
  return pool.length ? pool[(h ^ (h >>> 13)) % pool.length >>> 0]?.i ?? pool[0]!.i : s.index
}

const fromStart = (s: PracticeState): PracticeState => ({ ...s, status: s.gapSec > 0 ? 'gap' : 'playing', run: s.run + 1 })

/** Nouvel extrait : si on répétait, ça repart tout de suite dessus ; sinon on attend « Lecture ». */
function onNewExtract(s: PracticeState): PracticeState {
  const next = { ...s, loops: 0, stepLoops: 0, rate: s.climbOn ? s.climb.from / 100 : s.rate }
  return s.status === 'playing' || s.status === 'gap' ? fromStart(next) : { ...next, status: 'ready', run: s.run + 1 }
}

export function practice(s: PracticeState, e: PracticeEvent): PracticeState {
  switch (e.type) {
    case 'START':
      return s.status === 'ready' && s.parts.length ? fromStart(s) : s
    case 'LOOP_END': {
      if (s.status !== 'playing') return s
      const next = { ...s, loops: s.loops + 1, stepLoops: s.stepLoops + 1 }
      if (loopsToClimb(next) === 0) {
        next.rate = Math.min(s.climb.to, Math.round(s.rate * 100) + s.climb.step) / 100
        next.stepLoops = 0
      }
      if (s.shuffle) next.index = otherPart(s)
      return fromStart(next)
    }
    case 'GAP_DONE':
      return s.status === 'gap' ? { ...s, status: 'playing' } : s
    case 'PAUSE':
      return s.status === 'playing' || s.status === 'gap' ? { ...s, status: 'paused', pausedFrom: s.status } : s
    case 'RESUME':
      return s.status === 'paused' ? { ...s, status: s.pausedFrom } : s
    case 'RESTART':
      return s.parts.length ? { ...s, status: 'playing', run: s.run + 1 } : s
    case 'NEXT_PART':
      return canNext(s) ? goTo(s, s.index + 1) : s
    case 'PREV_PART':
      return canPrev(s) ? goTo(s, s.index - 1) : s
    case 'GO':
      return s.parts[e.index] && e.index !== s.index ? goTo(s, e.index) : s
    case 'STEP_OK':
      return canStep(s) ? onNewExtract({ ...s, index: s.index + 1 }) : s
    case 'SET_RATE':
      // Choisir une vitesse à la main reprend la main sur la montée automatique.
      return { ...s, rate: e.rate, climbOn: false, stepLoops: 0 }
    case 'SET_GAP':
      return { ...s, gapSec: e.gapSec }
    case 'SET_CLIMB': {
      const climb = { ...s.climb, ...e.climb }
      climb.to = Math.max(climb.from, climb.to)
      return { ...s, climb, climbOn: e.on, stepLoops: 0, rate: e.on ? climb.from / 100 : s.rate }
    }
    case 'PICK': {
      const picked = s.parts.filter((p) => e.ids.includes(p.id)).map((p) => p.id)
      // Il reste toujours au moins une partie à jouer.
      return picked.length ? onNewExtract({ ...s, picked, index: s.parts.findIndex((p) => p.id === picked[0]) }) : s
    }
    case 'SET_PARTS': {
      // Passage recoupé pendant l'écoute : on garde les parties choisies qui existent encore, et la lecture continue.
      if (sameParts(s.parts, e.parts) || !e.parts.length) return s
      const all = s.parts.every((p) => s.picked?.includes(p.id))
      const still = e.parts.filter((p) => all || s.picked?.includes(p.id))
      const picked = (still.length ? still : e.parts.slice(0, 1)).map((p) => p.id)
      return { ...s, parts: e.parts, picked, index: e.parts.findIndex((p) => p.id === picked[0]), loops: 0, stepLoops: 0, run: s.run + 1 }
    }
    case 'SET_SHUFFLE': {
      const next = { ...s, shuffle: e.on, chain: false }
      return s.chain && chainStart(s) !== s.index ? onNewExtract(next) : next
    }
    case 'SET_CHAIN': {
      if (e.on === s.chain) return s
      const next = { ...s, chain: e.on, shuffle: false }
      // Sur la première partie, l'extrait ne change pas : inutile de couper la lecture.
      return chainStart(s) === s.index ? next : onNewExtract(next)
    }
  }
}

export const totalSec = (ranges: Range[]) => ranges.reduce((n, r) => n + r.endSec - r.startSec, 0)

/** Position dans l'extrait (0 = début) pour un instant de la vidéo. */
export function toOffset(ranges: Range[], t: number): number {
  let before = 0
  for (const r of ranges) {
    if (t < r.endSec) return before + Math.max(0, t - r.startSec)
    before += r.endSec - r.startSec
  }
  return before
}

/** L'inverse : quel passage, et quel instant de la vidéo. */
export function fromOffset(ranges: Range[], offset: number): { index: number; t: number } {
  let left = Math.max(0, offset)
  for (const [index, r] of ranges.entries()) {
    const len = r.endSec - r.startSec
    if (left < len || index === ranges.length - 1) return { index, t: Math.min(r.endSec, r.startSec + left) }
    left -= len
  }
  return { index: 0, t: 0 }
}
