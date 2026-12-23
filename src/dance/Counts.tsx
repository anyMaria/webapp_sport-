import { useEffect, useRef, useState } from 'react'
import { playClick } from '../audio/beep'
import { db } from '../data/db'
import { Button } from '../ui/Button'
import { Switch } from '../ui/Switch'
import { beatAt, countOf, MIN_TAPS, periodOf, scaleTempo, shiftOne, tapTempo, timeOfBeat, type Beat } from './tempo'
import type { DanceVideo } from './types'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

/** Le compte en cours, et un clic sur chaque temps si on le demande. `at` : où on en est, dans le temps du tempo. */
export function useCounts({ beat, at, end, rate, playing, click, volume }: { beat: Beat | undefined; at: () => number; end: () => number; rate: number; playing: boolean; click: boolean; volume: number }): number | null {
  const [count, setCount] = useState<number | null>(null)
  const latest = useRef({ at, end })
  useEffect(() => { latest.current = { at, end } })
  useEffect(() => {
    if (!beat || !playing) return
    let clicked: number | null = null
    const id = window.setInterval(() => {
      const t = latest.current.at()
      setCount(countOf(beatAt(beat, t)))
      if (!click) return
      // Clic préparé un peu d'avance : il tombe pile, même si l'écran est occupé.
      const next = beatAt(beat, t) + 1
      const inSec = (timeOfBeat(beat, next) - t) / rate
      if (inSec < 0.12 && next !== clicked && timeOfBeat(beat, next) < latest.current.end()) { clicked = next; playClick(volume, countOf(next) === 1, inSec) }
    }, 25)
    return () => window.clearInterval(id)
  }, [beat, playing, click, rate, volume])
  return beat && playing ? count : null
}

/** Réglages des comptes : trouver le tempo en tapant, afficher, faire entendre. */
export function CountsBox({ video, playing, at, show, setShow, click, setClick, onPlay }: { video: DanceVideo; playing: boolean; at: () => number; show: boolean; setShow: (on: boolean) => void; click: boolean; setClick: (on: boolean) => void; onPlay: () => void }) {
  const [taps, setTaps] = useState<number[] | null>(null)
  const { beat } = video
  const store = (b: Beat) => void db.danceVideos.update(video.id, { beat: b })
  const tap = () => {
    const t = at()
    // La boucle est repartie, ou une longue hésitation : on recommence à compter.
    const last = taps?.[taps.length - 1]
    const next = last === undefined || t <= last || t - last > 2.5 ? [t] : [...taps!, t]
    setTaps(next)
    const found = tapTempo(next)
    if (found) store(found)
  }

  if (taps) {
    const found = taps.length >= MIN_TAPS
    return (
      <div className={c.box}>
        <strong style={{ paddingTop: 8 }}>Trouver le tempo</strong>
        <span className={ui.hint}>{playing ? 'Tape sur chaque temps, en commençant sur un « 1 ».' : 'Lance d’abord la lecture.'}</span>
        {playing
          ? <button type="button" className={c.tap} onPointerDown={(e) => { e.preventDefault(); tap() }} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); e.stopPropagation(); tap() } }}>{taps.length ? countOf(taps.length - 1) : 'Tape ici'}</button>
          : <Button variant="primary" onClick={onPlay}>Lecture</Button>}
        <span className={ui.hint} role="status">{found && beat ? `${Math.round(beat.bpm)} temps par minute. Continue pour affiner.` : `Encore ${Math.max(1, MIN_TAPS - taps.length)} touches.`}</span>
        <div className={c.boxBody}><Button onClick={() => { setTaps(null); if (found) setShow(true) }}>{found ? "C'est bon" : 'Annuler'}</Button></div>
      </div>
    )
  }
  if (!beat) return <Button onClick={() => setTaps([])}>Compter de 1 à 8</Button>
  return (
    <div className={c.box}>
      <div className={c.line}><span>Compter de 1 à 8</span><Switch label="Compter de 1 à 8" on={show} onChange={setShow} /></div>
      {show && (
        <div className={c.boxBody}>
          <div className={c.line}><span>Entendre chaque temps</span><Switch label="Entendre chaque temps" on={click} onChange={setClick} /></div>
          <span className={ui.hint}>{Math.round(beat.bpm)} temps par minute. Si le « 1 » tombe à côté, déplace-le.</span>
          <div className={c.two}>
            <button type="button" className={c.pick} onClick={() => store(shiftOne(beat, -1))}>1 plus tôt</button>
            <button type="button" className={c.pick} onClick={() => store(shiftOne(beat, 1))}>1 plus tard</button>
            <button type="button" className={c.pick} disabled={periodOf(beat) > 1.5} onClick={() => store(scaleTempo(beat, 0.5))}>2 fois moins vite</button>
            <button type="button" className={c.pick} disabled={periodOf(beat) < 0.3} onClick={() => store(scaleTempo(beat, 2))}>2 fois plus vite</button>
          </div>
          <div className={s.actions}><Button onClick={() => setTaps([])}>Refaire le tempo</Button></div>
        </div>
      )}
    </div>
  )
}
