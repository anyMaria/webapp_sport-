import { db as appDb, type AppDB } from '../data/db'
import { newId } from '../data/importFile'
import type { TubeSong } from './types'

/** Chanson YouTube : seul le lien est gardé, la lecture se fait dans le lecteur de YouTube. */

export const TUBE_NAME = 'Chanson YouTube'
const MIN_SEC = 1
const round = (n: number) => Math.round(n * 10) / 10

/** Passage à répéter. Durée inconnue (0) tant que le lecteur n'a pas répondu : pas de fin. */
export function passageOf(song: Pick<TubeSong, 'startSec' | 'endSec'>, duration: number): { startSec: number; endSec: number } {
  const last = duration > 0 ? duration : Infinity
  const startSec = Math.max(0, Math.min(song.startSec ?? 0, last - MIN_SEC))
  const endSec = Math.min(song.endSec ?? last, last)
  return { startSec, endSec: endSec - startSec < MIN_SEC ? last : endSec }
}
export const isCropped = (song: Pick<TubeSong, 'startSec' | 'endSec'>) => song.startSec !== undefined || song.endSec !== undefined

/** « Commence ici » et « Finit ici ». Un début posé après la fin repousse la fin au bout, et l'inverse. */
export function setEdge(song: Pick<TubeSong, 'startSec' | 'endSec'>, edge: 'start' | 'end', t: number, duration: number): Pick<TubeSong, 'startSec' | 'endSec'> {
  const now = passageOf(song, duration)
  let a = edge === 'start' ? round(t) : now.startSec
  let b = edge === 'end' ? round(t) : now.endSec
  if (edge === 'start') { a = Math.max(0, Math.min(a, duration - MIN_SEC)); if (b - a < MIN_SEC) b = duration }
  else { b = Math.min(duration, Math.max(b, MIN_SEC)); if (b - a < MIN_SEC) a = 0 }
  return { startSec: a > 0 ? a : undefined, endSec: b < duration ? b : undefined }
}

/** La lecture vient de franchir la fin d'elle-même. Un saut fait à la main dans le lecteur ne compte pas : on la laisse écouter ailleurs. */
export const crossed = (before: number, now: number, end: number, rate: number) => before < end && now >= end && now - before < 1 + rate

export async function addTubeSong(choreoId: string, videoId: string, title: string, d: AppDB = appDb): Promise<TubeSong> {
  const song: TubeSong = { id: newId(), videoId, title: title.trim() || TUBE_NAME }
  await d.choreos.where('id').equals(choreoId).modify((c) => { c.tubeSongs = [...(c.tubeSongs ?? []), song] })
  return song
}
export async function updateTubeSong(choreoId: string, id: string, patch: Partial<Omit<TubeSong, 'id' | 'videoId'>>, d: AppDB = appDb): Promise<void> {
  await d.choreos.where('id').equals(choreoId).modify((c) => { c.tubeSongs = c.tubeSongs?.map((x) => (x.id === id ? { ...x, ...patch } : x)) })
}
export async function deleteTubeSong(choreoId: string, id: string, d: AppDB = appDb): Promise<void> {
  await d.choreos.where('id').equals(choreoId).modify((c) => { c.tubeSongs = c.tubeSongs?.filter((x) => x.id !== id) })
}
