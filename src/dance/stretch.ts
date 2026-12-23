/**
 * Ralentit ou accélère un son sans changer sa hauteur (méthode WSOLA) : on recolle de petits morceaux qui se
 * chevauchent, en cherchant à chaque fois l'endroit où les ondes se raccordent le mieux. Aucune dépendance au navigateur.
 */
const FRAME_SEC = 0.06
const SEARCH_SEC = 0.012
const COARSE = 4

/** Somme des voies : sert à chercher les raccords. */
export function mixDown(channels: Float32Array[]): Float32Array {
  const mono = new Float32Array(channels[0]?.length ?? 0)
  for (const c of channels) for (let i = 0; i < mono.length; i++) mono[i]! += c[i]!
  return mono
}

/** Fabrique le son étiré au fur et à mesure : une chanson entière n'est jamais préparée d'un bloc. */
export class Stretcher {
  /** Nombre d'échantillons qui restent à produire. */
  remaining: number
  private readonly half: number
  private readonly search: number
  private readonly maxPos: number
  private readonly win: Float32Array
  /** Deuxième moitié du dernier morceau, en attente du suivant. */
  private readonly tail: Float32Array[]
  private k = 0
  private prev = 0

  constructor(private channels: Float32Array[], private mono: Float32Array, sampleRate: number, private rate: number, private start = 0) {
    this.half = Math.round((FRAME_SEC * sampleRate) / 2)
    this.search = Math.round(SEARCH_SEC * sampleRate)
    this.maxPos = mono.length - this.half * 2
    this.remaining = Math.max(0, Math.round((mono.length - start) / rate))
    this.win = Float32Array.from({ length: this.half * 2 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / this.half))
    this.tail = channels.map(() => new Float32Array(this.half))
  }

  /** Les prochains échantillons : `min` au moins, sauf à la fin. */
  read(min: number): Float32Array[] {
    const n = Math.min(this.remaining, Math.ceil(min / this.half) * this.half)
    const out = this.channels.map(() => new Float32Array(n))
    if (this.rate === 1) {
      out.forEach((o, c) => o.set(this.channels[c]!.subarray(this.start, this.start + n)))
      this.start += n
    } else if (this.maxPos >= this.half * 2) for (let at = 0; at < n; at += this.half) this.block(out, at, Math.min(this.half, n - at))
    this.remaining -= n
    return out
  }

  /** Ressemblance entre deux endroits du son, sur une demi-fenêtre. */
  private score(a: number, b: number, step: number): number {
    const { mono, half } = this
    let dot = 0
    let energy = 1e-9
    for (let i = 0; i < half; i += step) {
      const x = mono[a + i]!
      dot += x * mono[b + i]!
      energy += x * x
    }
    return dot / Math.sqrt(energy)
  }

  private block(out: Float32Array[], at: number, count: number): void {
    const { half, maxPos, search, win } = this
    const first = this.k === 0
    const ideal = Math.min(maxPos, this.start + Math.round(this.k * half * this.rate))
    let pos = ideal
    if (!first) {
      const follow = Math.min(maxPos, this.prev + half) // la suite naturelle du morceau précédent
      const lo = Math.max(0, ideal - search)
      const hi = Math.min(maxPos, ideal + search)
      let best = -Infinity
      const scan = (from: number, to: number, step: number, stride: number) => {
        for (let p = from; p <= to; p += step) {
          const v = this.score(p, follow, stride)
          if (v > best) { best = v; pos = p }
        }
      }
      scan(lo, hi, COARSE, COARSE)
      const around = pos
      best = -Infinity
      scan(Math.max(lo, around - COARSE), Math.min(hi, around + COARSE), 1, 2)
    }
    this.channels.forEach((src, c) => {
      const tail = this.tail[c]!
      const dst = out[c]!
      // Tout premier demi-morceau : rien avant lui, donc pas de fondu d'entrée.
      for (let i = 0; i < count; i++) dst[at + i] = tail[i]! + src[pos + i]! * (first ? 1 : win[i]!)
      for (let i = 0; i < half; i++) tail[i] = src[pos + half + i]! * win[half + i]!
    })
    this.prev = pos
    this.k++
  }
}

export function stretch(channels: Float32Array[], sampleRate: number, rate: number): Float32Array[] {
  const s = new Stretcher(channels, mixDown(channels), sampleRate, rate)
  return s.read(s.remaining)
}

/** Fondu très court aux deux bouts, pour que la reprise de la boucle ne claque pas. */
export function softenEdges(channels: Float32Array[], sampleRate: number, sec = 0.005, start = true, end = true): void {
  const n = Math.round(sec * sampleRate)
  for (const c of channels) {
    for (let i = 0; i < Math.min(n, c.length >> 1); i++) {
      if (start) c[i]! *= i / n
      if (end) c[c.length - 1 - i]! *= i / n
    }
  }
}
