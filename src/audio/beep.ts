import type { AudioMode } from '../data/types'

let ctx: AudioContext | null = null

type AudioSessionNav = Navigator & { audioSession?: { type: string } }

/** À appeler depuis une touche (iOS l'exige) : crée et débloque le contexte audio. */
export async function unlockAudio(): Promise<void> {
  ctx ??= new AudioContext()
  await ctx.resume()
}

/** Règle la session audio d'iOS : « ambient » laisse Spotify jouer, « playback » prend la main (son de la vidéo). « auto » rend le choix à Safari. À régler avant `unlockAudio` : c'est le réglage du moment qui coupe Spotify, ou non. */
export function setAudioSession(mode: AudioMode | 'auto'): void {
  const api = (navigator as AudioSessionNav).audioSession
  if (!api) return
  try {
    api.type = mode === 'auto' ? 'auto' : mode === 'video' ? 'playback' : 'ambient'
  } catch {
    /* non géré par cette version de Safari */
  }
}

export type BeepKind = 'short' | 'long'

/** Un bip synthétisé, avec enveloppe de gain pour éviter les claquements. */
export async function playBeep(volume: number, kind: BeepKind | { freq: number; durationSec: number } = 'short'): Promise<void> {
  await unlockAudio()
  const c = ctx!
  const { freq, durationSec } = typeof kind === 'string' ? (kind === 'short' ? { freq: 880, durationSec: 0.14 } : { freq: 1320, durationSec: 0.45 }) : kind
  const osc = c.createOscillator()
  const gain = c.createGain()
  const t = c.currentTime
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.015)
  gain.gain.linearRampToValueAtTime(0, t + durationSec)
  osc.connect(gain).connect(c.destination)
  osc.start(t)
  osc.stop(t + durationSec + 0.02)
}

/** Petit clic pour un temps de la musique, dans `inSec` secondes. Plus aigu sur le « 1 ». Le contexte doit déjà être débloqué. */
export function playClick(volume: number, strong: boolean, inSec: number): void {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  const t = ctx.currentTime + Math.max(0, inSec - (ctx.outputLatency || 0))
  osc.frequency.value = strong ? 1760 : 1100
  gain.gain.setValueAtTime(volume * (strong ? 0.9 : 0.5), t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + 0.06)
}

/** Dit une phrase. La voix choisie n'est utilisée que si elle parle la bonne langue ; sinon, la voix par défaut de cette langue. */
export function speak(text: string, voiceName?: string, lang: 'fr' | 'en' = 'fr'): void {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  const voice = speechSynthesis.getVoices().find((v) => v.name === voiceName && v.lang.toLowerCase().startsWith(lang))
  u.lang = voice?.lang ?? (lang === 'en' ? 'en-US' : 'fr-FR')
  if (voice) u.voice = voice
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}

export const modeHasBeeps = (m: AudioMode) => m !== 'music'
export const modeHasVoice = (m: AudioMode) => m === 'music+beeps+voice'
export const modeHasVideoSound = (m: AudioMode) => m === 'video'
