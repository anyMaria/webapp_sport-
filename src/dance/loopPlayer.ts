import { softenEdges, stretch } from './stretch'

/** Au-delà, un fichier ne se décode pas d'un bloc : il prendrait trop de mémoire sur l'iPad. */
export const MAX_DECODE_BYTES = 60e6

type SessionNav = Navigator & { audioSession?: { type: string } }

/**
 * Joue un extrait de musique en boucle, sans trou : l'extrait est préparé à la bonne vitesse, puis bouclé par le moteur
 * audio lui-même. Son horloge sert de référence à la vidéo.
 */
export class LoopPlayer {
  private ctx: AudioContext | null = null
  private node: AudioBufferSourceNode | null = null
  private decoded: { file: Blob; buffer: AudioBuffer } | null = null
  private t0 = 0
  private outSec = 0
  private fromSec = 0
  private lenSec = 0
  private ticket = 0

  /** À appeler directement dans le geste de l'utilisatrice : Safari refuse le son sinon. */
  unlock(): void {
    const s = (navigator as SessionNav).audioSession
    if (s) s.type = 'playback'
    this.ctx ??= new AudioContext()
    void this.ctx.resume()
  }

  async load(file: Blob): Promise<number> {
    if (!this.ctx) throw new Error('Son pas encore débloqué')
    if (this.decoded?.file !== file) {
      if (file.size > MAX_DECODE_BYTES) throw new Error('Ce fichier est trop lourd pour servir de musique (60 Mo au plus).')
      this.decoded = { file, buffer: await this.ctx.decodeAudioData(await file.arrayBuffer()) }
    }
    return this.decoded.buffer.duration
  }

  /** Lance la boucle. Renvoie le temps de préparation en ms, ou null si un arrêt est arrivé entre-temps. */
  async play(fromSec: number, lenSec: number, rate: number): Promise<number | null> {
    this.stop()
    const mine = ++this.ticket
    const ctx = this.ctx
    const src = this.decoded?.buffer
    if (!ctx || !src) throw new Error('Musique pas chargée')
    const a = Math.floor(fromSec * src.sampleRate)
    const b = Math.min(src.length, a + Math.round(lenSec * src.sampleRate))
    const began = performance.now()
    const parts = stretch(Array.from({ length: src.numberOfChannels }, (_, c) => src.getChannelData(c).slice(a, b)), src.sampleRate, rate)
    softenEdges(parts, src.sampleRate)
    const ms = performance.now() - began
    if (ctx.state !== 'running') await ctx.resume()
    if (mine !== this.ticket) return null
    const buf = ctx.createBuffer(parts.length, parts[0]!.length, src.sampleRate)
    parts.forEach((p, c) => buf.getChannelData(c).set(p))
    const node = ctx.createBufferSource()
    node.buffer = buf
    node.loop = true
    node.connect(ctx.destination)
    this.t0 = ctx.currentTime + 0.15
    node.start(this.t0)
    this.node = node
    this.fromSec = a / src.sampleRate
    this.lenSec = (b - a) / src.sampleRate
    this.outSec = buf.duration
    return ms
  }

  /** Position entendue en ce moment, dans le temps du morceau, et numéro de la boucle (à partir de 0). */
  position(): { sec: number; loop: number } | null {
    if (!this.node || !this.ctx) return null
    const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0
    const t = Math.max(0, this.ctx.currentTime - latency - this.t0)
    const loop = Math.floor(t / this.outSec)
    return { sec: this.fromSec + ((t - loop * this.outSec) / this.outSec) * this.lenSec, loop }
  }

  get running(): boolean { return this.ctx?.state === 'running' && !!this.node }

  stop(): void {
    this.ticket++
    try { this.node?.stop() } catch { /* pas encore démarré */ }
    this.node?.disconnect()
    this.node = null
  }

  close(): void {
    this.stop()
    void this.ctx?.close()
    this.ctx = null
    this.decoded = null
  }
}
