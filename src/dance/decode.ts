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

/** Lit une musique une fois, pour sa durée et sa forme d'onde. */
export async function decodeTrack(file: Blob): Promise<{ durationSec: number; peaks: number[] }> {
  if (file.size > MAX_DECODE_BYTES) throw new Error('Ce fichier est trop lourd pour servir de musique (60 Mo au plus).')
  let buffer: AudioBuffer
  try {
    buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer())
  } catch (e) {
    throw new Error("Ce fichier ne contient pas de son lisible sur cet appareil. Essaie un MP3 ou un M4A. Un titre téléchargé dans Spotify ou Apple Music est protégé et ne s'ouvre pas ici.", { cause: e })
  }
  if (buffer.duration < 1) throw new Error('Ce son dure moins d’une seconde.')
  return { durationSec: buffer.duration, peaks: peaksOf(buffer.getChannelData(0)) }
}
