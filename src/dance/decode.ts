import { MAX_DECODE_BYTES } from './loopPlayer'

const PEAKS = 1200

/** Forme d'onde : le plus fort de chaque tranche, ramené entre 0 et 1. */
export function peaksOf(channel: Float32Array, count = PEAKS): number[] {
  const step = Math.max(1, Math.floor(channel.length / count))
  const out: number[] = []
  let top = 0
  for (let i = 0; i + step <= channel.length && out.length < count; i += step) {
    let max = 0
    for (let j = i; j < i + step; j++) max = Math.max(max, Math.abs(channel[j]!))
    out.push(max)
    top = Math.max(top, max)
  }
  return out.map((p) => (top ? Math.round((p / top) * 100) / 100 : 0))
}

/** Une chanson décodée pèse environ 20 Mo par minute, et le double pendant le décodage : au-delà, l'onglet manque de mémoire et plante. */
export const MAX_TRACK_SEC = 600
/** Sans durée lisible, au-delà de ce poids, le fichier peut être bien plus long qu'une chanson. */
const MAX_UNKNOWN_BYTES = 15e6
const PEAKS_RATE = 8000

/** Durée lue dans l'en-tête, sans décoder le son. null si l'appareil ne la donne pas. */
function readDuration(file: Blob): Promise<number | null> {
  const url = URL.createObjectURL(file)
  const a = document.createElement('audio')
  a.preload = 'metadata'
  return new Promise<number | null>((resolve) => {
    a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : null)
    a.onerror = () => resolve(null)
    window.setTimeout(() => resolve(null), 5000)
    a.src = url
  }).finally(() => { a.removeAttribute('src'); URL.revokeObjectURL(url) })
}

/** Pourquoi ce fichier ne peut pas servir de musique, ou null s'il convient. À vérifier avant tout décodage. */
export function tooLong(durationSec: number | null, sizeBytes: number): string | null {
  const max = MAX_TRACK_SEC / 60
  if (durationSec !== null && durationSec > MAX_TRACK_SEC) return `Ce son dure ${Math.round(durationSec / 60)} minutes. L'app accepte ${max} minutes au plus : choisis le fichier de la chanson seule.`
  if (durationSec === null && sizeBytes > MAX_UNKNOWN_BYTES) return `La durée de ce fichier est illisible et il est lourd. Choisis le fichier de la chanson seule, en MP3 ou en M4A (${max} minutes au plus).`
  return null
}

/** Lit une musique une fois, pour sa durée et sa forme d'onde. */
export async function decodeTrack(file: Blob): Promise<{ durationSec: number; peaks: number[] }> {
  if (file.size > MAX_DECODE_BYTES) throw new Error('Ce fichier est trop lourd pour servir de musique (60 Mo au plus).')
  const refusal = tooLong(await readDuration(file), file.size)
  if (refusal) throw new Error(refusal)
  let buffer: AudioBuffer
  try {
    buffer = await new OfflineAudioContext(1, 1, PEAKS_RATE).decodeAudioData(await file.arrayBuffer())
  } catch (e) {
    throw new Error("Ce fichier ne contient pas de son lisible sur cet appareil. Essaie un MP3 ou un M4A. Un titre téléchargé dans Spotify ou Apple Music est protégé et ne s'ouvre pas ici.", { cause: e })
  }
  if (buffer.duration < 1) throw new Error('Ce son dure moins d’une seconde.')
  return { durationSec: buffer.duration, peaks: peaksOf(buffer.getChannelData(0)) }
}
