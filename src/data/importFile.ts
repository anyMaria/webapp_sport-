import { db } from './db'
import { writeVideoFile, removeVideoFile } from './opfs'
import { assertSpaceFor, friendlyWriteError } from './space'
import type { VideoSource } from './types'

export const newId = () => crypto.randomUUID()

export interface VideoMeta {
  durationSec: number
  width: number
  height: number
}

/** Lit durée et dimensions sans charger le fichier en mémoire. */
export function probeVideo(file: Blob): Promise<VideoMeta> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.preload = 'metadata'
  v.muted = true
  return new Promise<VideoMeta>((resolve, reject) => {
    v.onloadedmetadata = () => resolve({ durationSec: v.duration, width: v.videoWidth, height: v.videoHeight })
    v.onerror = () => reject(new Error('Cette vidéo ne se lit pas sur cet appareil.'))
    v.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/** Vignette JPEG (largeur 320) prise à une position donnée. */
export function makeThumb(file: Blob, atSec: number): Promise<Blob> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  return new Promise<Blob>((resolve, reject) => {
    v.onloadedmetadata = () => { v.currentTime = Math.min(Math.max(0, atSec), Math.max(0, v.duration - 0.1)) }
    v.onseeked = () => {
      const w = 320
      const h = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16))
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d')!.drawImage(v, 0, 0, w, h)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Vignette impossible'))), 'image/jpeg', 0.8)
    }
    v.onerror = () => reject(new Error('Vignette impossible'))
    v.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

export interface StoredVideo extends VideoMeta {
  id: string
  opfsPath: string
  sizeBytes: number
  thumbId?: string
}

/** Copie une vidéo dans OPFS (avec progression) et fait sa vignette. En cas d'échec, rien ne reste. */
export async function storeVideoFile(file: File, onProgress?: (ratio: number) => void): Promise<StoredVideo> {
  await assertSpaceFor(file.size)
  const meta = await probeVideo(file)
  const id = newId()
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'mp4'
  const opfsPath = `${id}.${ext || 'mp4'}`
  try {
    await writeVideoFile(file, opfsPath, onProgress)
  } catch (e) {
    await removeVideoFile(opfsPath)
    throw new Error(friendlyWriteError(e), { cause: e })
  }
  // Vignette pour reconnaître la vidéo dans les listes. Un échec ne bloque pas l'import.
  let thumbId: string | undefined
  try {
    const blob = await makeThumb(file, Math.min(1, meta.durationSec / 2))
    thumbId = newId()
    await db.thumbs.put({ id: thumbId, blob })
  } catch {
    thumbId = undefined
  }
  return { id, opfsPath, sizeBytes: file.size, thumbId, ...meta }
}

export const titleOf = (file: File) => file.name.replace(/\.[^.]+$/, '')

/** Importe un fichier vidéo d'exercices : le range, puis crée la source. */
export async function importVideoFile(file: File, originLabel: VideoSource['originLabel'], onProgress?: (ratio: number) => void, originNote?: string): Promise<VideoSource> {
  const { id, opfsPath, sizeBytes, thumbId, durationSec } = await storeVideoFile(file, onProgress)
  const source: VideoSource = {
    id, kind: 'file', title: titleOf(file), durationSec,
    originLabel, originNote: originNote?.trim() || undefined, opfsPath, sizeBytes, thumbId, createdAt: new Date().toISOString(),
  }
  await db.sources.put(source)
  return source
}
