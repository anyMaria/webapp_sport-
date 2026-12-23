import { db as appDb, type AppDB } from '../data/db'
import { newId } from '../data/importFile'
import { removeVideoFile } from '../data/opfs'
import { formatTime } from '../import/segments'
import type { DancePart, Mark, Take } from './types'

export type MarkKind = Mark['kind']
export const MARK_LABEL: Record<MarkKind, string> = { arms: 'Bras', legs: 'Jambes', timing: 'Rythme', direction: 'Direction', memory: 'Trou de mémoire', energy: 'Énergie', other: 'Autre' }
export const MARK_KINDS: MarkKind[] = ['arms', 'legs', 'timing', 'direction', 'memory', 'energy']

/** Au-delà, on propose d'effacer les plus anciennes prises d'un même passage. */
export const KEEP_TAKES = 5

export async function deleteTake(id: string, d: AppDB = appDb): Promise<void> {
  const take = await d.takes.get(id)
  if (!take) return
  // Les erreurs notées restent dans « À retravailler ».
  await d.transaction('rw', d.takes, d.marks, async () => {
    await d.marks.where('choreoId').equals(take.choreoId).filter((m) => m.takeId === id).modify((m) => { delete m.takeId })
    await d.takes.delete(id)
  })
  await removeVideoFile(take.opfsPath)
}

export async function addMark(take: Take, refSec: number, kind: MarkKind, note: string, d: AppDB = appDb): Promise<void> {
  const part = await d.danceParts.where('videoId').equals(take.videoId).filter((p) => refSec >= p.startSec && refSec < p.endSec).first()
  await d.marks.put({ id: newId(), choreoId: take.choreoId, videoId: take.videoId, partId: part?.id, takeId: take.id, refSec, kind, note: note.trim() || undefined, state: 'open', createdAt: new Date().toISOString() })
}

export const setMarkState = (id: string, state: Mark['state'], d: AppDB = appDb) => d.marks.update(id, { state, fixedAt: state === 'fixed' ? new Date().toISOString() : undefined })

/** Le nom choisi, sinon « Partie 2 », « Partie 1 à Partie 3 », ou le passage quand les parties ont changé depuis. */
export function takeName(take: Take, parts: DancePart[]): string {
  if (take.title) return take.title
  const mine = take.partIds.map((id) => parts.find((p) => p.id === id)).filter((p): p is DancePart => !!p).sort((a, b) => a.startSec - b.startSec)
  if (!mine.length) return `Passage à ${formatTime(Math.max(0, take.refStartSec))}`
  return mine.length === 1 ? mine[0]!.name : `${mine[0]!.name} à ${mine[mine.length - 1]!.name}`
}

/** Prises non favorites en trop, passage par passage : tout sauf les 5 plus récentes. */
export function extraTakes(takes: Take[]): Take[] {
  const groups = new Map<string, Take[]>()
  for (const t of takes) {
    if (t.favorite) continue
    const key = `${t.videoId}|${[...t.partIds].sort().join(',')}`
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  return [...groups.values()].flatMap((g) => g.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(KEEP_TAKES))
}
