import { getVideoFile } from '../data/opfs'
import { MAX_TRACK_SEC } from './decode'
import { extractAudio } from './mp4Audio'

/** Son léger (une voie, 8 kHz) : assez pour le dessiner et le comparer. `startSec` : quand il commence dans le fichier. */
export interface Sound { samples: Float32Array; rate: number; startSec: number }
const RATE = 8000
export const LEVEL_RATE = 100

const decode = async (bytes: ArrayBuffer) => (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)).getChannelData(0)

export async function songSound(path: string): Promise<Sound | null> {
  try {
    return { samples: await decode(await (await getVideoFile(path)).arrayBuffer()), rate: RATE, startSec: 0 }
  } catch {
    return null
  }
}

/** Son d'une vidéo, sans charger l'image en mémoire. null si la vidéo est muette, trop longue, ou d'un format inconnu. */
export async function videoSound(path: string, durationSec: number): Promise<Sound | null> {
  if (durationSec > MAX_TRACK_SEC) return null
  try {
    const audio = await extractAudio(await getVideoFile(path))
    return audio && { samples: await decode(audio.bytes.buffer), rate: RATE, startSec: audio.startSec }
  } catch {
    return null
  }
}

/** Niveaux à dessiner, de 0 à 1, `LEVEL_RATE` par seconde. */
export function levelsOf(s: Sound): Float32Array {
  const hop = s.rate / LEVEL_RATE
  const out = new Float32Array(Math.floor(s.samples.length / hop))
  let top = 1e-6
  for (let i = 0; i < out.length; i++) {
    let max = 0
    for (let j = i * hop; j < (i + 1) * hop; j++) max = Math.max(max, Math.abs(s.samples[j]!))
    out[i] = max
    top = Math.max(top, max)
  }
  return out.map((x) => x / top)
}
