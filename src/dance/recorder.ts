import { newId } from '../data/importFile'
import { getVideoFile, openFileWriter, removeVideoFile } from '../data/opfs'
import { takeTiming } from './time'

/** Durée la plus longue d'une prise. */
export const MAX_TAKE_SEC = 300
const TYPES = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm']

export const canFilm = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

/** Caméra avant, sans micro : sur iPad, ouvrir le micro baisserait le volume de la musique. En haute définition, car l'app n'en montre que le milieu, à la verticale. */
export const openCamera = () => navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false })

export function cameraError(e: unknown): string {
  const name = (e as Error).name
  if (name === 'NotAllowedError') return "L'accès à la caméra est refusé. Sur iPad ou iPhone : Réglages > Apps > Safari > Appareil photo, choisis « Autoriser », puis recharge la page."
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Aucune caméra trouvée sur cet appareil.'
  if (name === 'NotReadableError') return 'La caméra est déjà utilisée par une autre app. Ferme-la, puis réessaie.'
  return `La caméra n'a pas démarré. ${(e as Error).message}`
}

export interface Recorded {
  opfsPath: string
  mime: string
  sizeBytes: number
  /** Durée du fichier. */
  durationSec: number
  /** Temps entre le départ annoncé et la première image du fichier. */
  leadSec: number
}
export interface Recording {
  /** Instant du début (horloge de performance.now), une fois l'enregistrement vraiment parti. */
  startedAt: number
  stop(): Promise<Recorded>
  /** Arrête et efface le fichier. */
  cancel(): Promise<void>
}

/** Durée réelle d'un fichier filmé ; null si l'appareil ne sait pas la dire. */
async function fileDuration(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true
  v.preload = 'metadata'
  try {
    return await new Promise<number | null>((resolve) => {
      window.setTimeout(() => resolve(null), 3000)
      v.onerror = () => resolve(null)
      // Un fichier écrit au fil de l'eau n'annonce pas toujours sa durée : en visant très loin, le lecteur la trouve.
      v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) resolve(v.duration); else v.currentTime = 1e7 }
      v.ondurationchange = () => { if (Number.isFinite(v.duration) && v.duration > 0) resolve(v.duration) }
      v.src = url
    })
  } finally {
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}

/** Filme en écrivant dans le stockage au fur et à mesure : une longue prise ne remplit pas la mémoire. */
export async function record(stream: MediaStream, onFail: (e: Error) => void): Promise<Recording> {
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 })
  const mime = (rec.mimeType || mimeType || 'video/mp4').split(';')[0]!
  const opfsPath = `${newId()}.${mime.includes('webm') ? 'webm' : 'mp4'}`
  const out = await openFileWriter(opfsPath)
  let failed: Error | null = null
  let queue: Promise<void> = Promise.resolve()
  const fail = (e: Error) => { if (!failed) { failed = e; onFail(e) } }
  rec.ondataavailable = (e) => { if (e.data.size) queue = queue.then(() => (failed ? undefined : out.write(e.data))).catch(fail) }
  rec.onerror = () => fail(new Error("L'enregistrement s'est arrêté."))
  const stopped = new Promise<void>((r) => { rec.onstop = () => r() })
  await new Promise<void>((resolve, reject) => {
    rec.onstart = () => resolve()
    try { rec.start(1000) } catch (e) { reject(e as Error) }
  })
  const startedAt = performance.now()
  const finish = async () => {
    const durationSec = (performance.now() - startedAt) / 1000
    if (rec.state !== 'inactive') rec.stop()
    await stopped
    await queue
    await out.close()
    return durationSec
  }
  return {
    startedAt,
    async stop() {
      try {
        const measured = await finish()
        const file = await getVideoFile(opfsPath)
        const { size } = file
        if (failed) throw failed
        if (!size) throw new Error('La prise est vide. Réessaie.')
        return { opfsPath, mime, sizeBytes: size, ...takeTiming(measured, await fileDuration(file)) }
      } catch (e) {
        await removeVideoFile(opfsPath)
        throw e
      }
    },
    async cancel() {
      try { await finish() } catch { /* on efface de toute façon */ }
      await removeVideoFile(opfsPath)
    },
  }
}
