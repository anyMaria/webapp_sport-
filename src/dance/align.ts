/** Retrouve toute seule où une chanson tombe dans le son d'une vidéo, en comparant leurs attaques. Pur, testé. */

/** Mesures par seconde. */
export const ENV_RATE = 200
const COARSE = 4

/** Attaques du son : là où le volume monte. Peu sensible au micro, à la salle et au volume. */
export function onsets(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = sampleRate / ENV_RATE
  const n = Math.floor(samples.length / hop)
  const out = new Float32Array(n)
  let slow = 0
  for (let i = 0; i < n; i++) {
    let sum = 0
    const from = Math.floor(i * hop)
    const to = Math.floor((i + 1) * hop)
    for (let j = from; j < to; j++) sum += samples[j]! * samples[j]!
    const level = Math.log(1e-4 + Math.sqrt(sum / Math.max(1, to - from)))
    if (i === 0) slow = level
    out[i] = Math.max(0, level - slow)
    slow += (level - slow) * 0.15
  }
  const mean = out.reduce((a, b) => a + b, 0) / Math.max(1, n)
  return out.map((x) => x - mean)
}

function shrink(x: Float32Array): Float32Array {
  return Float32Array.from({ length: Math.floor(x.length / COARSE) }, (_, i) => { let s = 0; for (let j = 0; j < COARSE; j++) s += x[i * COARSE + j]!; return s })
}

/** Ressemblance quand le début de la vidéo tombe à `lag` dans la chanson (−1 à 1). */
function match(video: Float32Array, song: Float32Array, lag: number): number {
  const from = Math.max(0, -lag)
  const to = Math.min(video.length, song.length - lag)
  let dot = 0
  let a = 1e-9
  let b = 1e-9
  for (let i = from; i < to; i++) {
    const x = video[i]!
    const y = song[i + lag]!
    dot += x * y
    a += x * x
    b += y * y
  }
  // Un court recouvrement ressemble facilement par hasard : il compte moins.
  return (dot / Math.sqrt(a * b)) * Math.sqrt(Math.max(0, to - from) / Math.min(video.length, song.length))
}

/** Décalage (instant de la chanson au début de la vidéo), ou null si rien ne ressort nettement. */
export function findOffset(video: Float32Array, song: Float32Array): number | null {
  const v = shrink(video)
  const m = shrink(song)
  if (Math.min(v.length, m.length) < (5 * ENV_RATE) / COARSE) return null
  const overlap = Math.floor(Math.min(v.length, m.length) * 0.4)
  let best = { lag: 0, score: -1 }
  const scores: { lag: number; score: number }[] = []
  for (let lag = overlap - v.length; lag <= m.length - overlap; lag++) {
    const score = match(v, m, lag)
    scores.push({ lag, score })
    if (score > best.score) best = { lag, score }
  }
  const near = (0.2 * ENV_RATE) / COARSE
  const second = scores.reduce((top, x) => (Math.abs(x.lag - best.lag) > near ? Math.max(top, x.score) : top), 0)
  if (best.score < 0.2 || best.score < second * 1.1) return null
  let fine = { lag: 0, score: -1 }
  for (let lag = (best.lag - 1) * COARSE; lag <= (best.lag + 1) * COARSE; lag++) {
    const score = match(video, song, lag)
    if (score > fine.score) fine = { lag, score }
  }
  return fine.lag / ENV_RATE
}
