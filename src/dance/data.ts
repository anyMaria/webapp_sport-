import { db as appDb, type AppDB } from '../data/db'
import { newId, storeVideoFile, titleOf } from '../data/importFile'
import { removeVideoFile, writeVideoFile } from '../data/opfs'
import { friendlyWriteError } from '../data/space'
import { keptSegments, type Segment } from '../import/segments'
import { decodeTrack } from './decode'
import type { Choreo, DancePart, DanceVideo, Level, MusicClip, Track } from './types'

export const LEVEL_LABEL: Record<Level, string> = { new: 'À apprendre', learning: 'En cours', known: 'Acquise' }
export const LEVELS: Level[] = ['new', 'learning', 'known']

export async function createChoreo(title: string, teacher?: string, d: AppDB = appDb): Promise<Choreo> {
  const choreo: Choreo = { id: newId(), title: title.trim() || 'Nouvelle choré', teacher: teacher?.trim() || undefined, createdAt: new Date().toISOString() }
  await d.choreos.put(choreo)
  return choreo
}

/** De la dernière travaillée à la plus ancienne ; une choré jamais répétée compte depuis sa création. */
export const byRecent = (a: Choreo, b: Choreo) => (b.lastPracticedAt ?? b.createdAt).localeCompare(a.lastPracticedAt ?? a.createdAt)
export const lastChoreo = (all: Choreo[]): Choreo | undefined => [...all].sort(byRecent)[0]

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

/** Renomme une partie, et le passage dont elle vient : le découpage garde le nouveau nom. */
export async function renamePart(part: DancePart, name: string, d: AppDB = appDb): Promise<void> {
  if (!name) return
  await d.transaction('rw', d.danceVideos, d.danceParts, async () => {
    await d.danceParts.update(part.id, { name })
    await d.danceVideos.where('id').equals(part.videoId).modify((v) => { v.draftSegs = v.draftSegs?.map((x) => (x.id === part.id ? { ...x, name } : x)) })
  })
}

/** « Réussi à cette vitesse » : garde la meilleure, et fait avancer le niveau. */
export async function markPassed(partIds: string[], rate: number, d: AppDB = appDb): Promise<void> {
  await d.danceParts.where('id').anyOf(partIds).modify((p) => {
    p.bestRate = Math.max(p.bestRate ?? 0, rate)
    if (rate >= 1) p.level = 'known'
    else if (p.level === 'new') p.level = 'learning'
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

/** Range une musique (fichier audio, ou vidéo dont on prend le son) dans la choré. Refuse ce que l'appareil ne sait pas lire. */
export async function importTrack(choreoId: string, file: File): Promise<Track> {
  // Pas d'estimation de la place libre ici : elle est souvent fausse, et une chanson est petite. L'écriture elle-même tranche.
  const { durationSec, peaks } = await decodeTrack(file)
  const id = newId()
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? 'audio'
  const track: Track = { id, choreoId, title: titleOf(file), durationSec, opfsPath: `${id}.${ext}`, sizeBytes: file.size, mime: file.type, peaks, createdAt: new Date().toISOString() }
  try {
    await writeVideoFile(file, track.opfsPath)
  } catch (e) {
    await removeVideoFile(track.opfsPath)
    throw new Error(friendlyWriteError(e, 'cette musique'), { cause: e })
  }
  await appDb.tracks.put(track)
  return track
}

/** Enregistre le découpage d'une musique : les segments gardés deviennent les extraits. */
export async function saveTrackCuts(track: Track, segs: Segment[], d: AppDB = appDb): Promise<void> {
  await d.transaction('rw', d.tracks, d.musicClips, async () => {
    if (!(await d.tracks.get(track.id))) return
    await d.tracks.update(track.id, { draftSegs: segs })
    await d.musicClips.where('trackId').equals(track.id).delete()
    await d.musicClips.bulkPut(keptSegments(segs).map((s, i): MusicClip => ({ id: s.id, choreoId: track.choreoId, trackId: track.id, name: s.name.trim() || `Partie ${i + 1}`, startSec: s.startSec, endSec: s.endSec })))
  })
}

/** Extraits d'une musique dans l'ordre ; la chanson entière si elle n'est pas découpée. */
export function clipsOf(track: Track, clips: MusicClip[]): MusicClip[] {
  const mine = clips.filter((x) => x.trackId === track.id).sort((a, b) => a.startSec - b.startSec)
  return mine.length ? mine : [{ id: track.id, choreoId: track.choreoId, trackId: track.id, name: 'Chanson entière', startSec: 0, endSec: track.durationSec }]
}

/** Parties de la vidéo calée sur cette musique, en temps de la chanson : rien à découper deux fois. */
export function partsOnTrack(track: Track, videos: DanceVideo[], parts: DancePart[]): (Pick<DancePart, 'id' | 'name' | 'startSec' | 'endSec'> & { videoId: string })[] {
  const video = videos.find((v) => v.trackId === track.id && v.musicOffsetSec !== undefined && parts.some((p) => p.videoId === v.id))
  if (!video) return []
  return parts
    .filter((p) => p.videoId === video.id)
    .sort((a, b) => a.order - b.order)
    .map((p) => ({ id: p.id, name: p.name, videoId: track.id, startSec: Math.max(0, p.startSec + video.musicOffsetSec!), endSec: Math.min(track.durationSec, p.endSec + video.musicOffsetSec!) }))
    .filter((p) => p.endSec - p.startSec >= 1)
}

/** Supprime une musique et ses extraits ; les vidéos calées dessus retrouvent leur propre son. */
export async function deleteTrack(id: string, d: AppDB = appDb): Promise<void> {
  const track = await d.tracks.get(id)
  if (!track) return
  await d.transaction('rw', d.tracks, d.musicClips, d.danceVideos, async () => {
    await d.musicClips.where('trackId').equals(id).delete()
    await d.danceVideos.where('choreoId').equals(track.choreoId).filter((v) => v.trackId === id).modify((v) => { delete v.trackId; delete v.musicOffsetSec })
    await d.tracks.delete(id)
  })
  await removeVideoFile(track.opfsPath)
}

/** Supprime une choré et tout ce qui lui appartient. */
export async function deleteChoreo(id: string, d: AppDB = appDb): Promise<void> {
  for (const v of await d.danceVideos.where('choreoId').equals(id).toArray()) await deleteDanceVideo(v.id, d)
  for (const t of await d.tracks.filter((x) => x.choreoId === id).toArray()) await deleteTrack(t.id, d)
  await d.transaction('rw', d.choreos, d.musicClips, d.practiceLogs, async () => {
    await d.musicClips.where('choreoId').equals(id).delete()
    await d.practiceLogs.where('choreoId').equals(id).delete()
    await d.choreos.delete(id)
  })
}
