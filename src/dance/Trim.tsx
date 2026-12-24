import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowRightFromLine, ArrowRightToLine } from 'lucide-react'
import { formatTime } from '../import/segments'
import { Button } from '../ui/Button'
import { songBars } from './bars'
import type { Range } from './practice'
import type { Track } from './types'
import ui from '../ui/ui.module.css'
import c from './deck.module.css'
import d from './dance.module.css'

export type Edge = 'start' | 'end'
/** D'où vient le changement : une touche pendant la lecture, ou une poignée. */
export type Crop = (edge: Edge, t: number, by: 'tap' | 'handle') => void

const BARS = 110
const STEP = 0.1
/** Instant au dixième de seconde : « 1:05,4 ». */
const clock = (t: number) => { const n = Math.round(t * 10); return `${Math.floor(n / 600)}:${((n % 600) / 10).toFixed(1).padStart(4, '0').replace('.', ',')}` }

/** La chanson entière, avec deux poignées autour du passage gardé, comme pour raccourcir une vidéo sur l'iPad. */
export function Trim({ track, kept, ranges, at, onSeek, onCrop, onWhole }: {
  track: Track
  /** Passage gardé. */
  kept: Range
  /** Ce qui est joué : le passage, ou certaines de ses parties. */
  ranges: Range[]
  /** Où on en est dans la chanson. */
  at: number
  onSeek: (t: number) => void
  onCrop: Crop
  onWhole: () => void
}) {
  const total = track.durationSec
  const line = useRef<HTMLDivElement>(null)
  /** Écart entre le doigt et le bord du passage au moment de la prise : la poignée ne saute pas sous le doigt. */
  const grab = useRef(0)
  const [drag, setDrag] = useState<{ edge: Edge; t: number } | null>(null)
  const [hint, setHint] = useState(false)
  const bars = useMemo(() => songBars(track.peaks, BARS), [track.peaks])
  const start = drag?.edge === 'start' ? drag.t : kept.startSec
  const end = drag?.edge === 'end' ? drag.t : kept.endSec
  const cropped = kept.startSec > 0 || kept.endSec < total - 0.05
  const pct = (t: number) => `${(Math.min(total, Math.max(0, t)) / total) * 100}%`
  const limit = (edge: Edge, t: number) => (edge === 'start' ? Math.min(Math.max(0, t), kept.endSec - 1) : Math.max(Math.min(total, t), kept.startSec + 1))
  const move = (edge: Edge, t: number) => { setHint(false); onCrop(edge, limit(edge, t), 'handle') }
  const here = (edge: Edge) => {
    // Au tout début du passage, il n'y a encore rien à garder : il faut d'abord écouter.
    if (at < kept.startSec + 1) { setHint(true); return }
    setHint(false)
    onCrop(edge, at, 'tap')
  }

  const handle = (edge: Edge) => {
    const t = edge === 'start' ? start : end
    const read = (e: PointerEvent) => { const r = line.current!.getBoundingClientRect(); return limit(edge, ((e.clientX - grab.current - r.left) / r.width) * total) }
    const held = drag?.edge === edge
    return (
      <div
        role="slider" tabIndex={0} aria-label={edge === 'start' ? 'Début du passage' : 'Fin du passage'} aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(t)} aria-valuetext={clock(t)}
        className={[c.grip, edge === 'start' ? c.gripStart : c.gripEnd].join(' ')} style={{ left: pct(t) }}
        onPointerDown={(e) => {
          const r = line.current!.getBoundingClientRect()
          grab.current = e.clientX - (r.left + (t / total) * r.width)
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag({ edge, t })
        }}
        onPointerMove={(e) => { if (held) setDrag({ edge, t: read(e) }) }}
        onPointerUp={(e) => { if (!held) return; const to = read(e); setDrag(null); if (Math.abs(to - (edge === 'start' ? kept.startSec : kept.endSec)) > 0.01) move(edge, to) }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(e: KeyboardEvent) => {
          const by = e.key === 'ArrowLeft' ? -STEP : e.key === 'ArrowRight' ? STEP : 0
          if (by) { e.preventDefault(); e.stopPropagation(); move(edge, t + by) }
        }}
      >
        {held && <span className={c.gripTime}>{clock(t)}</span>}
      </div>
    )
  }
  const fine = (edge: Edge) => {
    const t = edge === 'start' ? start : end
    const name = edge === 'start' ? 'Début' : 'Fin'
    return (
      <div className={c.fine}>
        <button type="button" className={d.pick} aria-label={`${name} un peu plus tôt`} onClick={() => move(edge, t - STEP)}>−</button>
        <span>{name}<b>{clock(t)}</b></span>
        <button type="button" className={d.pick} aria-label={`${name} un peu plus tard`} onClick={() => move(edge, t + STEP)}>+</button>
      </div>
    )
  }

  return (
    <div className={c.trim} role="group" aria-label="Passage à garder">
      <div className={c.wave}>
        <div className={c.line} ref={line}>
          {bars.map((h, i) => {
            const t = ((i + 0.5) / BARS) * total
            const on = t >= start && t < end && (!!drag || ranges.some((r) => t >= r.startSec && t < r.endSec))
            return <span key={i} className={on ? (t <= at ? c.barOn : c.barIn) : ''} style={{ height: `${Math.round(8 + h * 92)}%` }} />
          })}
          <i className={c.frame} style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
          <input type="range" min={0} max={total} step={0.05} value={Math.min(at, total)} aria-label="Position dans la chanson" aria-valuetext={formatTime(at)} onChange={(e) => onSeek(Number(e.target.value))} />
          <i className={c.head2} style={{ left: pct(at) }} />
          {handle('start')}
          {handle('end')}
        </div>
      </div>
      <div className={c.times}><span>{formatTime(at)}</span><span>{formatTime(total)}</span></div>
      <div className={c.edges}>
        <Button onClick={() => here('start')}><ArrowRightFromLine size={20} aria-hidden="true" />Commence ici</Button>
        <Button onClick={() => here('end')}><ArrowRightToLine size={20} aria-hidden="true" />Finit ici</Button>
      </div>
      {hint ? <span className={ui.hint} role="status">Lance d'abord la chanson, puis touche ce bouton au bon moment.</span>
        : !cropped && <span className={ui.hint}>Pour garder un passage, glisse les deux poignées, ou touche ces boutons pendant l'écoute.</span>}
      {cropped && <div className={c.fines}>{fine('start')}{fine('end')}<Button onClick={onWhole}>Toute la chanson</Button></div>}
    </div>
  )
}
