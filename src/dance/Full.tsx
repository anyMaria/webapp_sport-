import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Minimize2, Pause, Play, Undo2 } from 'lucide-react'
import { formatTime } from '../import/segments'
import { IconButton } from '../ui/Button'
import c from './dance.module.css'

const HIDE_MS = 3500
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Plein écran : l'image prend toute l'app et, dans le navigateur, on demande aussi à cacher ses barres (l'iPhone ne sait pas le faire). */
export function useFull(initial = false): [boolean, (on: boolean) => void] {
  const [full, setFull] = useState(initial)
  const asked = useRef(false)
  const leave = () => { if (asked.current && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); asked.current = false }
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement && asked.current) { asked.current = false; setFull(false) } }
    document.addEventListener('fullscreenchange', onChange)
    return () => { document.removeEventListener('fullscreenchange', onChange); leave() }
  }, [])
  const change = (on: boolean) => {
    setFull(on)
    if (!on) leave()
    else if (!installed() && document.documentElement.requestFullscreen) void document.documentElement.requestFullscreen().then(() => { asked.current = true }).catch(() => undefined)
  }
  return [full, change]
}

/** Commandes posées sur l'image en plein écran. Elles s'effacent pendant la lecture ; toucher l'image les ramène ou les cache. */
export function FullBar({ playing, ready, offset, total, rates, rate, onToggle, onSeek, onRate, onExit, exitLabel, children, above }: {
  playing: boolean
  ready: boolean
  offset: number
  total: number
  rates: number[]
  rate: number
  onToggle: () => void
  onSeek: (offset: number) => void
  onRate: (rate: number) => void
  onExit: () => void
  exitLabel: string
  children?: ReactNode
  /** À la place des commandes : marquer une erreur. */
  above?: ReactNode
}) {
  const [awake, setAwake] = useState(true)
  const bar = useRef<HTMLDivElement>(null)
  const wasPlaying = useRef(playing)
  useEffect(() => {
    let id = 0
    // En pause, elles restent ; toucher l'image les cache, pour voir jusqu'aux pieds.
    const wake = () => { setAwake(true); window.clearTimeout(id); if (playing) id = window.setTimeout(() => setAwake(false), HIDE_MS) }
    const onTap = (e: PointerEvent) => {
      if (bar.current?.contains(e.target as Node) || bar.current?.dataset.shown !== 'true') wake()
      else { window.clearTimeout(id); setAwake(false) }
    }
    // « Lecture » : l'image se dégage tout de suite.
    if (playing && !wasPlaying.current) id = window.setTimeout(() => setAwake(false), 250)
    else wake()
    wasPlaying.current = playing
    window.addEventListener('pointerdown', onTap)
    // À l'ordinateur, bouger la souris suffit.
    const onMove = (e: PointerEvent) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) wake() }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('keydown', wake)
    return () => { window.clearTimeout(id); window.removeEventListener('pointerdown', onTap); window.removeEventListener('pointermove', onMove); window.removeEventListener('keydown', wake) }
  }, [playing])
  const shown = awake || !!above
  return (
    <div ref={bar} data-shown={shown} className={[c.fullBar, shown ? '' : c.fullHidden].join(' ')}>
      {above || (
        <>
          <div className={c.fullSeek}>
            <span>{formatTime(offset)}</span>
            <input type="range" className={c.seek} min={0} max={total} step={0.05} value={Math.min(offset, total)} aria-label="Position dans le passage" aria-valuetext={formatTime(offset)} onChange={(e) => onSeek(Number(e.target.value))} />
            <span>{formatTime(total)}</span>
          </div>
          <div className={c.fullRow}>
            <span className={c.fullPlay}>
              <IconButton label="Revenir 2 secondes en arrière" onClick={() => onSeek(Math.max(0, offset - 2))}><Undo2 size={22} aria-hidden="true" /></IconButton>
              <button type="button" className={c.play} disabled={!ready} aria-label={playing ? 'Pause' : 'Lecture'} onClick={onToggle}>{playing ? <Pause size={32} aria-hidden="true" /> : <Play size={32} aria-hidden="true" />}</button>
            </span>
            <span className={c.fullRates} role="group" aria-label="Vitesse">
              {rates.map((r) => <button key={r} type="button" className={[c.pick, rate === r ? c.pickOn : ''].join(' ')} aria-pressed={rate === r} onClick={() => onRate(r)}>{String(r).replace('.', ',')}x</button>)}
            </span>
            <span className={c.fullPlay}>
              {children}
              <IconButton label={exitLabel} onClick={onExit}><Minimize2 size={22} aria-hidden="true" /></IconButton>
            </span>
          </div>
        </>
      )}
    </div>
  )
}
