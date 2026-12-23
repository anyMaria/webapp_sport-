import { db as appDb, type AppDB } from '../data/db'
import { newId, storeVideoFile, titleOf } from '../data/importFile'
import { removeVideoFile } from '../data/opfs'
import { keptSegments, type Segment } from '../import/segments'
import type { Choreo, DancePart, DanceVideo, Level } from './types'

export const LEVEL_LABEL: Record<Level, string> = { new: 'À apprendre', learning: 'En cours', known: 'Acquise' }
export const LEVELS: Level[] = ['new', 'learning', 'known']

export async function createChoreo(title: string, teacher?: string, d: AppDB = appDb): Promise<Choreo> {
  const choreo: Choreo = { id: newId(), title: title.trim() || 'Nouvelle choré', teacher: teacher?.trim() || undefined, createdAt: new Date().toISOString() }
  await d.choreos.put(choreo)
  return choreo
}

export async function importDanceVideo(choreoId: string, file: File, onProgress?: (ratio: number) => void): Promise<DanceVideo> {
  const stored = await storeVideoFile(file, onProgress)
  const video: DanceVideo = { ...stored, choreoId, title: titleOf(file), mime: file.type, mirrored: false, createdAt: new Date().toISOString() }
  await appDb.danceVideos.put(video)
  return video
}

/**
 * Enregistre le découpage : les segments gardés deviennent les parties.
 * Une partie qui existait déjà garde son niveau, sa note et sa meilleure vitesse.
 */
export async function saveCuts(video: DanceVideo, segs: Segment[], d: AppDB = appDb): Promise<void> {
  await d.transaction('rw', d.danceVideos, d.danceParts, async () => {
    // Vidéo supprimée entre-temps : ne pas recréer de parties orphelines.
    if (!(await d.danceVideos.update(video.id, { draftSegs: segs })) && !(await d.danceVideos.get(video.id))) return
    const before = new Map((await d.danceParts.where('videoId').equals(video.id).toArray()).map((p) => [p.id, p]))
    const parts = keptSegments(segs).map((s, order): DancePart => ({
      ...(before.get(s.id) ?? { level: 'new' as const }),
      id: s.id, choreoId: video.choreoId, videoId: video.id, name: s.name.trim() || `Partie ${order + 1}`, order, startSec: s.startSec, endSec: s.endSec,
    }))
    const now = new Set(parts.map((p) => p.id))
    await d.danceParts.bulkDelete([...before.keys()].filter((id) => !now.has(id)))
    await d.danceParts.bulkPut(parts)
  })
}

/** Parties dans l'ordre : vidéo la plus ancienne d'abord, puis l'ordre du découpage. */
export function sortParts(parts: DancePart[], videos: DanceVideo[]): DancePart[] {
  const rank = new Map([...videos].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((v, i) => [v.id, i]))
  return parts.filter((p) => rank.has(p.videoId)).sort((a, b) => rank.get(a.videoId)! - rank.get(b.videoId)! || a.order - b.order)
}

/** Supprime une vidéo, ses parties, ses prises et ses marques, puis les fichiers. */
export async function deleteDanceVideo(id: string, d: AppDB = appDb): Promise<void> {
  const files: string[] = []
  await d.transaction('rw', d.danceVideos, d.danceParts, d.takes, d.marks, d.thumbs, async () => {
    const video = await d.danceVideos.get(id)
    if (!video) return
    files.push(video.opfsPath, ...(await d.takes.where('videoId').equals(id).toArray()).map((t) => t.opfsPath))
    await d.danceParts.where('videoId').equals(id).delete()
    await d.takes.where('videoId').equals(id).delete()
    await d.marks.where('videoId').equals(id).delete()
    if (video.thumbId) await d.thumbs.delete(video.thumbId)
    await d.danceVideos.delete(id)
  })
  await Promise.all(files.map(removeVideoFile))
}

/** Supprime une choré et tout ce qui lui appartient. Les musiques importées restent : une autre choré peut s'en servir. */
export async function deleteChoreo(id: string, d: AppDB = appDb): Promise<void> {
  for (const v of await d.danceVideos.where('choreoId').equals(id).toArray()) await deleteDanceVideo(v.id, d)
  await d.transaction('rw', d.choreos, d.musicClips, d.practiceLogs, async () => {
    await d.musicClips.where('choreoId').equals(id).delete()
    await d.practiceLogs.where('choreoId').equals(id).delete()
    await d.choreos.delete(id)
  })
}
