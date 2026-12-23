import { MAX_DECODE_BYTES } from './loopPlayer'
import type { Range } from './practice'
import { mixDown, softenEdges, Stretcher } from './stretch'

/** Son préparé d'avance, et taille des morceaux, en secondes entendues. */
const AHEAD_SEC = 2
const PIECE_SEC = 0.5

/** Met bout à bout les passages demandés. Ce qui dépasse de la chanson devient du silence. Un passage seul n'est pas recopié. */
export function extractOf(channels: Float32Array[], sampleRate: number, ranges: Range[]): Float32Array[] {
  const cuts = ranges.map((r) => [Math.round(r.startSec * sampleRate), Math.round(r.endSec * sampleRate)] as const)
  const total = cuts.reduce((n, [a, b]) => n + b - a, 0)
  return channels.map((src) => {
    const [only] = cuts
    if (cuts.length === 1 && only && only[0] >= 0 && only[1] <= src.length) return src.subarray(only[0], only[1])
    const out = new Float32Array(total)
    let at = 0
    for (const [a, b] of cuts) {
      const from = Math.max(0, a)
      const to = Math.min(b, src.length)
      if (to > from) out.set(src.subarray(from, to), at + from - a)
      at += b - a
    }
    return out
  })
}

interface Pass { t0: number; from: number; rate: number; n: number; endT: number }

/**
 * Joue un extrait de musique à la vitesse voulue, sans changer sa hauteur. Le son est fabriqué deux secondes à l'avance :
 * changer de vitesse est immédiat, et la reprise de la boucle est calée à l'échantillon près. Son horloge sert de référence à la vidéo.
 */
export class MusicPlayer {
  /** Vitesse de la prochaine boucle (« Vitesse qui monte »), et reprise sans pause. Lues au moment de préparer la reprise. */
  nextRate = 1
  loop = true
  private ctx: AudioContext | null = null
  private file: Blob | null = null
  private channels: Float32Array[] = []
  private extract: Float32Array[] = []
  private mono: Float32Array = new Float32Array(0)
  private out: GainNode | null = null
  private nodes = new Set<AudioBufferSourceNode>()
  private source: Stretcher | null = null
  private passes: Pass[] = []
  private frame = 0
  private timer = 0

  private context(): AudioContext { return (this.ctx ??= new AudioContext()) }

  /** À appeler directement dans la touche : Safari refuse le son sinon. */
  unlock(): void { void this.context().resume() }

  async load(file: Blob): Promise<void> {
    if (this.file === file) return
    if (file.size > MAX_DECODE_BYTES) throw new Error('Ce fichier est trop lourd pour servir de musique (60 Mo au plus).')
    const buffer = await this.context().decodeAudioData(await file.arrayBuffer())
    this.file = file
    this.channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c))
  }

  setExtract(ranges: Range[]): void {
    this.stop()
    this.extract = extractOf(this.channels, this.context().sampleRate, ranges)
    this.mono = mixDown(this.extract)
  }

  /** Joue l'extrait à partir de `offsetSec` (0 = début de l'extrait). */
  play(offsetSec: number, rate: number): void {
    this.stop()
    const ctx = this.context()
    if (!this.mono.length) return
    this.out = ctx.createGain()
    this.out.connect(ctx.destination)
    this.frame = Math.ceil((ctx.currentTime + 0.08) * ctx.sampleRate)
    this.begin(offsetSec, rate, 0)
    this.fill()
    this.timer = window.setInterval(() => this.fill(), 200)
  }

  private begin(from: number, rate: number, n: number): void {
    const sr = this.context().sampleRate
    const start = Math.min(this.mono.length - 1, Math.max(0, Math.round(from * sr)))
    this.source = new Stretcher(this.extract, this.mono, sr, rate, start)
    const t0 = this.frame / sr
    this.passes = [...this.passes.slice(-3), { t0, from: start / sr, rate, n, endT: t0 + this.source.remaining / sr }]
  }

  private fill(): void {
    const ctx = this.context()
    const sr = ctx.sampleRate
    // Préparation en retard (appareil occupé) : on repart de l'instant présent plutôt que de rattraper.
    const late = Math.ceil((ctx.currentTime + 0.03) * sr) - this.frame
    if (late > 0) { this.frame += late; for (const p of this.passes.slice(-1)) { p.t0 += late / sr; p.endT += late / sr } }
    while (this.out && this.frame < (ctx.currentTime + AHEAD_SEC) * sr) {
      const last = this.passes[this.passes.length - 1]!
      if (!this.source?.remaining) {
        if (!this.loop) return
        this.begin(0, this.nextRate, last.n + 1)
      }
      const src = this.source!
      const first = this.frame / sr === this.passes[this.passes.length - 1]!.t0
      const data = src.read(PIECE_SEC * sr)
      softenEdges(data, sr, 0.005, first, src.remaining === 0)
      const n = data[0]!.length
      const buffer = ctx.createBuffer(data.length, n, sr)
      data.forEach((d, c) => buffer.getChannelData(c).set(d))
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(this.out)
      node.onended = () => { this.nodes.delete(node); node.disconnect() }
      node.start(this.frame / sr)
      this.nodes.add(node)
      this.frame += n
    }
  }

  /** Ce qu'on entend en ce moment : position dans l'extrait, vitesse, numéro de la boucle ; `ended` quand il est fini et ne reprend pas. */
  position(): { offset: number; rate: number; n: number; ended: boolean } | null {
    if (!this.ctx || !this.out) return null
    const t = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0)
    const p = this.passes.findLast((x) => x.t0 <= t) ?? this.passes[0]
    if (!p) return null
    return { offset: p.from + Math.max(0, Math.min(t, p.endT) - p.t0) * p.rate, rate: p.rate, n: p.n, ended: t >= p.endT }
  }

  stop(): void {
    window.clearInterval(this.timer)
    const { ctx, out, nodes } = this
    if (ctx && out) {
      // Fondu très court : couper net ferait claquer le son.
      out.gain.setValueAtTime(1, ctx.currentTime)
      out.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.02)
      for (const n of nodes) n.stop(ctx.currentTime + 0.03)
    }
    this.nodes = new Set()
    this.out = null
    this.source = null
    this.passes = []
  }

  close(): void {
    this.stop()
    void this.ctx?.close()
    this.ctx = null
    this.file = null
    this.channels = []
    this.extract = []
    this.mono = new Float32Array(0)
  }
}
