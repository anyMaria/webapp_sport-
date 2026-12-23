/** Retrouve toute seule où une chanson tombe dans le son d'une vidéo, en comparant leurs attaques. Pur, testé. */

/** Mesures par seconde. */
export const ENV_RATE = 200
/** Coupures (Hz) entre graves, médiums et aigus : deux mesures au même rythme n'ont pas les mêmes notes. */
const CUTS = [180, 500, 1400]

/** Attaques du son par bande de fréquences : là où le volume monte. Peu sensible au micro, à la salle et au volume. */
export function onsets(samples: Float32Array, sampleRate: number): Float32Array[] {
  const hop = sampleRate / ENV_RATE
  const n = Math.floor(samples.length / hop)
  const bands = CUTS.length + 1
  const out = Array.from({ length: bands }, () => new Float32Array(n))
  const mix = CUTS.map((f) => 1 - Math.exp((-2 * Math.PI * f) / sampleRate))
  const low = CUTS.map(() => 0)
  const sums = new Float64Array(bands)
  const slow = new Float64Array(bands)
  for (let i = 0; i < n; i++) {
    sums.fill(0)
    const from = Math.floor(i * hop)
    const to = Math.floor((i + 1) * hop)
    for (let j = from; j < to; j++) {
      let below = 0
      for (let b = 0; b < CUTS.length; b++) {
        low[b]! += (samples[j]! - low[b]!) * mix[b]!
        sums[b]! += (low[b]! - below) ** 2
        below = low[b]!
      }
      sums[CUTS.length]! += (samples[j]! - below) ** 2
    }
    for (let b = 0; b < bands; b++) {
      const level = Math.log(1e-3 + Math.sqrt(sums[b]! / Math.max(1, to - from)))
      if (i === 0) slow[b] = level
      out[b]![i] = Math.max(0, level - slow[b]!)
      slow[b]! += (level - slow[b]!) * 0.15
    }
  }
  return out.map((x) => { const mean = x.reduce((a, b) => a + b, 0) / Math.max(1, n); return x.map((v) => v - mean) })
}

function shrink(x: Float32Array, by: number): Float32Array {
  return Float32Array.from({ length: Math.floor(x.length / by) }, (_, i) => { let s = 0; for (let j = 0; j < by; j++) s += x[i * by + j]!; return s })
}

/** Ressemblance quand le début de la vidéo tombe à `lag` dans la chanson (−1 à 1). */
function match(video: Float32Array[], song: Float32Array[], lag: number): number {
  const vLen = video[0]!.length
  const sLen = song[0]!.length
  const from = Math.max(0, -lag)
  const to = Math.min(vLen, sLen - lag)
  let total = 0
  for (let k = 0; k < video.length; k++) {
    const v = video[k]!
    const m = song[k]!
    let dot = 0
    let a = 1e-9
    let b = 1e-9
    for (let i = from; i < to; i++) {
      const x = v[i]!
      const y = m[i + lag]!
      dot += x * y
      a += x * x
      b += y * y
    }
    total += dot / Math.sqrt(a * b)
  }
  // Un court recouvrement ressemble facilement par hasard : il compte moins.
  return (total / video.length) * Math.sqrt(Math.max(0, to - from) / Math.min(vLen, sLen))
}

/**
 * Décalage (instant de la chanson au début de la vidéo), ou null si rien ne ressemble.
 * `sure` est faux quand un autre passage ressemble presque autant : refrain, boucle répétée.
 */
export function findOffset(video: Float32Array[], song: Float32Array[]): { offsetSec: number; sure: boolean } | null {
  const shortest = Math.min(video[0]!.length, song[0]!.length)
  if (shortest < 5 * ENV_RATE) return null
  // Deux longs fichiers : recherche plus grossière, sinon l'écran se fige.
  const by = shortest > 200 * ENV_RATE ? 8 : 4
  const v = video.map((x) => shrink(x, by))
  const m = song.map((x) => shrink(x, by))
  const overlap = Math.floor((shortest / by) * 0.4)
  let best = { lag: 0, score: -1 }
  const scores: { lag: number; score: number }[] = []
  for (let lag = overlap - v[0]!.length; lag <= m[0]!.length - overlap; lag++) {
    const score = match(v, m, lag)
    scores.push({ lag, score })
    if (score > best.score) best = { lag, score }
  }
  const near = (0.2 * ENV_RATE) / by
  const second = scores.reduce((top, x) => (Math.abs(x.lag - best.lag) > near ? Math.max(top, x.score) : top), 0)
  const sure = best.score > second * 1.1
  // Deux chansons différentes se ressemblent toujours un peu quelque part : sans passage net, il faut une vraie ressemblance.
  if (best.score < (sure ? 0.2 : 0.45)) return null
  let fine = { lag: 0, score: -1 }
  for (let lag = (best.lag - 1) * by; lag <= (best.lag + 1) * by; lag++) {
    const score = match(video, song, lag)
    if (score > fine.score) fine = { lag, score }
  }
  return { offsetSec: fine.lag / ENV_RATE, sure }
}
