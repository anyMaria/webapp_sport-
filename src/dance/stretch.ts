/**
 * Ralentit ou accélère un son sans changer sa hauteur (méthode WSOLA) : on recolle de petits morceaux qui se
 * chevauchent, en cherchant à chaque fois l'endroit où les ondes se raccordent le mieux. Aucune dépendance au navigateur.
 */
const FRAME_SEC = 0.06
const SEARCH_SEC = 0.012
const COARSE = 4

export function stretch(channels: Float32Array[], sampleRate: number, rate: number): Float32Array[] {
  const input = channels[0]?.length ?? 0
  const length = Math.round(input / rate)
  if (rate === 1 || !input) return channels.map((c) => c.slice())
  const half = Math.round((FRAME_SEC * sampleRate) / 2)
  const size = half * 2
  if (input < size * 2) return channels.map(() => new Float32Array(length))
  const search = Math.round(SEARCH_SEC * sampleRate)
  const maxPos = input - size

  const mono = new Float32Array(input)
  for (const c of channels) for (let i = 0; i < input; i++) mono[i]! += c[i]!
  const win = new Float32Array(size)
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)

  /** Ressemblance entre deux endroits du son, sur une demi-fenêtre. */
  const score = (a: number, b: number, step: number) => {
    let dot = 0
    let energy = 1e-9
    for (let i = 0; i < half; i += step) {
      const x = mono[a + i]!
      dot += x * mono[b + i]!
      energy += x * x
    }
    return dot / Math.sqrt(energy)
  }

  const out = channels.map(() => new Float32Array(length))
  let prev = 0
  for (let k = 0; k * half < length; k++) {
    let pos = 0
    if (k > 0) {
      const ideal = Math.min(maxPos, Math.round(k * half * rate))
      const follow = Math.min(maxPos, prev + half) // la suite naturelle du morceau précédent
      const lo = Math.max(0, ideal - search)
      const hi = Math.min(maxPos, ideal + search)
      let best = -Infinity
      pos = ideal
      const scan = (from: number, to: number, step: number, stride: number) => {
        for (let p = from; p <= to; p += step) {
          const v = score(p, follow, stride)
          if (v > best) { best = v; pos = p }
        }
      }
      scan(lo, hi, COARSE, COARSE)
      const around = pos
      best = -Infinity
      scan(Math.max(lo, around - COARSE), Math.min(hi, around + COARSE), 1, 2)
    }
    const at = k * half
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c]!
      const dst = out[c]!
      // Tout premier demi-morceau : rien avant lui, donc pas de fondu d'entrée.
      for (let i = 0; i < size && at + i < length; i++) dst[at + i]! += src[pos + i]! * (k === 0 && i < half ? 1 : win[i]!)
    }
    prev = pos
  }
  return out
}

/** Fondu très court aux deux bouts, pour que la reprise de la boucle ne claque pas. */
export function softenEdges(channels: Float32Array[], sampleRate: number, sec = 0.005): void {
  const n = Math.round(sec * sampleRate)
  for (const c of channels) {
    for (let i = 0; i < Math.min(n, c.length >> 1); i++) {
      c[i]! *= i / n
      c[c.length - 1 - i]! *= i / n
    }
  }
}
