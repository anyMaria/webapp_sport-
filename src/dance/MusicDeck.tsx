import { useMemo, type ReactNode } from 'react'
import { ChevronLeft, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react'
import { formatTime } from '../import/segments'
import { Thumb } from '../library/Thumb'
import { IconButton } from '../ui/Button'
import { barsOf, songBars } from './bars'
import { RATES, type PracticePart, type Range } from './practice'
import type { Track } from './types'
import { WorkoutChip } from './Workout'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './deck.module.css'
import d from './dance.module.css'

const RING = 132
const WAVE = 84

/** Rayons de l'onde autour de la pochette, de l'intérieur vers l'extérieur. */
function rays(bars: number[], keep: (i: number) => boolean): string {
  return bars.map((h, i) => {
    if (!keep(i)) return ''
    const a = (i / bars.length) * 2 * Math.PI - Math.PI / 2
    const r = 150 + 6 + h * 42
    return `M${(200 + Math.cos(a) * 150).toFixed(1)} ${(200 + Math.sin(a) * 150).toFixed(1)}L${(200 + Math.cos(a) * r).toFixed(1)} ${(200 + Math.sin(a) * r).toFixed(1)}`
  }).join('')
}

/** Le lecteur de musique : la chanson entière en rond autour de la pochette, le passage joué en dessous. */
export function MusicDeck({ track, songs, coverId, title, loops, parts, picked, ranges, at, offset, total, playing, ready, message, rate, overlay, settings, choreoId, choice, onSong, onBack, onToggle, onRestart, onSeek, onPrev, onNext, onPick, onRate }: {
  track: Track
  songs: Track[]
  coverId?: string
  title: string
  loops: number
  parts: PracticePart[]
  picked: string[]
  ranges: Range[]
  /** Où on en est dans la chanson entière, en secondes. */
  at: number
  offset: number
  total: number
  playing: boolean
  ready: boolean
  message?: ReactNode
  rate: number
  /** Décompte ou « 1 à 8 », posé sur la pochette. */
  overlay?: ReactNode
  settings: ReactNode
  choreoId: string
  choice?: ReactNode
  onSong: (id: string) => void
  onBack: () => void
  onToggle: () => void
  onRestart: () => void
  onSeek: (offset: number) => void
  onPrev?: () => void
  onNext?: () => void
  onPick: (ids: string[]) => void
  onRate: (rate: number) => void
}) {
  const ring = useMemo(() => songBars(track.peaks, RING), [track.peaks])
  const wave = useMemo(() => barsOf(track.peaks, track.durationSec, ranges, WAVE), [track, ranges])
  const inLoop = (i: number) => { const t = ((i + 0.5) / RING) * track.durationSec; return ranges.some((r) => t >= r.startSec && t < r.endSec) }
  const head = Math.floor((at / track.durationSec) * RING)
  const all = parts.every((p) => picked.includes(p.id))
  const pick = (on: boolean) => [d.pick, on ? d.pickOn : ''].join(' ')
  const played = total ? (offset / total) * WAVE : 0

  return (
    <main className={c.deck}>
      <div className={c.glow} aria-hidden="true"><Thumb key={coverId} id={coverId} className={c.glowImg} /></div>
      <header className={c.head}>
        <IconButton label="Retour à la choré" onClick={onBack}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
        {songs.length > 1 && (
          <select className={c.songs} aria-label="Choisir une chanson" value={track.id} onChange={(e) => onSong(e.target.value)}>
            {songs.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        )}
        <span className={c.push}><WorkoutChip choreoId={choreoId} /></span>
      </header>

      <div className={c.disc}>
        <svg viewBox="0 0 400 400" className={c.rays} aria-hidden="true">
          <path d={rays(ring, (i) => !inLoop(i))} className={c.rayOff} />
          <path d={rays(ring, (i) => inLoop(i) && i > head)} className={c.rayOn} />
          <path d={rays(ring, (i) => inLoop(i) && i <= head)} className={c.rayPlayed} />
        </svg>
        <div className={[c.cover, playing ? c.spin : ''].join(' ')}>
          <Thumb key={coverId} id={coverId} className={c.coverImg} />
          <span className={c.hole} />
        </div>
        {overlay}
      </div>

      <div className={c.side}>
        <div>
          <h1 className={c.title}>{track.title}</h1>
          <p className={s.sub}>{title === track.title ? 'Toute la chanson' : title} · {loops} boucle{loops > 1 ? 's' : ''}</p>
        </div>

        <div>
          <div className={c.wave}>
            {wave.map((h, i) => <span key={i} className={i < played ? c.barOn : ''} style={{ height: `${Math.round(8 + h * 92)}%` }} />)}
            <input type="range" min={0} max={total} step={0.05} value={Math.min(offset, total)} aria-label="Position dans l'extrait" aria-valuetext={formatTime(offset)} onChange={(e) => onSeek(Number(e.target.value))} />
          </div>
          <div className={c.times}><span>{formatTime(offset)}</span><span>{formatTime(total)}</span></div>
        </div>

        <div className={c.transport} role="group" aria-label="Lecture">
          <IconButton label="Recommencer" onClick={onRestart}><RotateCcw size={22} aria-hidden="true" /></IconButton>
          <IconButton label="Partie précédente" disabled={!onPrev} onClick={onPrev}><SkipBack size={24} fill="currentColor" aria-hidden="true" /></IconButton>
          <button type="button" className={c.play} disabled={!ready} aria-label={playing ? 'Pause' : 'Lecture'} onClick={onToggle}>{playing ? <Pause size={42} fill="currentColor" aria-hidden="true" /> : <Play size={42} fill="currentColor" aria-hidden="true" />}</button>
          <IconButton label="Partie suivante" disabled={!onNext} onClick={onNext}><SkipForward size={24} fill="currentColor" aria-hidden="true" /></IconButton>
          <span className={c.balance} />
        </div>
        {message}

        {choice}
        {parts.length > 1 && (
          <div className={d.group} role="group" aria-label="Parties à jouer">
            <span className={ui.label}>Parties en boucle</span>
            <div className={d.musicParts}>
              <button type="button" className={[pick(all), d.wide].join(' ')} aria-pressed={all} onClick={() => onPick(all ? [parts[0]!.id] : parts.map((p) => p.id))}>Toute la chanson</button>
              {parts.map((p) => {
                const on = !all && picked.includes(p.id)
                return <button key={p.id} type="button" className={[pick(on), d.wide].join(' ')} aria-pressed={on} onClick={() => onPick(all ? [p.id] : on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}>{p.name}</button>
              })}
            </div>
          </div>
        )}

        <div className={d.group} role="group" aria-label="Vitesse">
          <span className={ui.label}>Vitesse</span>
          <div className={c.rates}>{RATES.map((r) => <button key={r} type="button" className={pick(rate === r)} aria-pressed={rate === r} onClick={() => onRate(r)}>{String(r).replace('.', ',')}x</button>)}</div>
        </div>

        <details>
          <summary className={d.summary}>Réglages : pause, vitesse qui monte, comptes</summary>
          <div className={c.settings}>{settings}</div>
        </details>
      </div>
    </main>
  )
}
