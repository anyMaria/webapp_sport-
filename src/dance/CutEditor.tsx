import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRightFromLine, ArrowRightToLine, Check, ChevronLeft, FastForward, Pause, Play, Rewind, RotateCcw, Scissors, Trash2 } from 'lucide-react'
import {
  defaultName, durationOf, fillGaps, formatTime, keptSegments, mergeWithNext, MIN_SEGMENT_SEC, moveBoundary, renumber, splitAt, wholeVideo, type Segment,
} from '../import/segments'
import { Timeline } from '../import/Timeline'
import { Button, IconButton } from '../ui/Button'
import { Switch } from '../ui/Switch'
import { plainName, SONG_NAME, VIDEO_NAME } from './names'
import { MissingFile } from '../sync/FileState'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { cropAt, keptRange } from './crop'
import { nearestOne, type Beat } from './tempo'
import s from '../app/app.module.css'
import c from '../import/import.module.css'
import d from './dance.module.css'

export interface Cuttable {
  kind: 'video' | 'music'
  title: string
  opfsPath: string
  durationSec: number
  draftSegs?: Segment[]
  peaks?: number[]
  /** Tempo de la vidéo : permet de couper pile sur un « 1 ». */
  beat?: Beat
}

const PREFIX = 'Partie'
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2]
const fmt = (n: number) => String(n).replace('.', ',')
const nowMs = () => performance.now()
/** Instant au dixième de seconde : « 1:05,4 ». */
const clock = (t: number) => {
  const m = Math.floor(t / 60)
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0').replace('.', ',')}`
}

/** Découpage à la main d'une vidéo de danse ou d'une musique, avec la même frise que les exercices. Tout s'enregistre au fur et à mesure. */
export function CutEditor({ item, back, backLabel = 'Retour à la choré', save: store }: { item: Cuttable; back: string; backLabel?: string; save: (segs: Segment[]) => Promise<void> }) {
  const nav = useNavigate()
  const music = item.kind === 'music'
  const { url, error } = useOpfsUrl(item.opfsPath)
  const duration = item.durationSec
  const el = useRef<HTMLMediaElement>(null)
  const [segs, setSegs] = useState<Segment[]>(() => (item.draftSegs?.length ? fillGaps(item.draftSegs, duration) : wholeVideo(duration, defaultName(0, PREFIX))))
  const segsRef = useRef(segs)
  const [selId, setSelId] = useState(() => segs[0]?.id ?? '')
  const [cutSel, setCutSel] = useState<number | null>(null)
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [snap, setSnap] = useState(true)
  const [msg, setMsg] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  /** Dernier instant demandé pendant un glissement, quand la vidéo n'a pas fini le saut précédent. */
  const pendingSeek = useRef<number | null>(null)
  const movedAt = useRef(0)
  const dirty = useRef(false)
  /** « Écouter le passage » : où s'arrêter tout seul. */
  const stopAt = useRef<number | null>(null)

  /** Seul chemin pour modifier le découpage : marque le changement à enregistrer. */
  const change = (next: Segment[]) => { dirty.current = true; segsRef.current = next; setSegs(next) }
  const save = useRef(async () => {
    if (!dirty.current) return
    dirty.current = false
    await store(segsRef.current)
  })
  useEffect(() => {
    const t = window.setTimeout(() => void save.current(), 400)
    return () => window.clearTimeout(t)
  }, [segs])
  // On quitte l'écran ou l'app juste après une coupe : elle est enregistrée quand même.
  useEffect(() => {
    const flush = save.current
    const onHide = () => { if (document.visibilityState === 'hidden') void flush() }
    document.addEventListener('visibilitychange', onHide)
    return () => { document.removeEventListener('visibilitychange', onHide); void flush() }
  }, [])

  // Pendant la lecture, la tête et la partie sélectionnée suivent. Juste après un déplacement, on laisse la vidéo arriver.
  useEffect(() => {
    const id = window.setInterval(() => {
      const v = el.current
      if (!v || (v.paused && nowMs() - movedAt.current < 600)) return
      setPos(v.currentTime)
      if (v.paused) return
      if (stopAt.current !== null && !v.seeking && v.currentTime >= stopAt.current) { stopAt.current = null; v.pause() }
      const host = segsRef.current.find((x) => v.currentTime >= x.startSec && v.currentTime < x.endSec)
      if (host) setSelId(host.id)
    }, 100)
    return () => window.clearInterval(id)
  }, [])

  const moveVideo = (t: number) => {
    stopAt.current = null
    setPos(t)
    movedAt.current = nowMs()
    const v = el.current
    if (!v) return
    if (v.seeking) pendingSeek.current = t
    else { pendingSeek.current = null; v.currentTime = t }
  }
  const seekTo = (t0: number) => {
    const t = Math.min(Math.max(0, t0), duration)
    moveVideo(t)
    const host = segsRef.current.find((x) => t >= x.startSec && t < x.endSec)
    if (host) setSelId(host.id)
  }
  const now = () => el.current?.currentTime ?? pos
  const pause = () => el.current?.pause()
  const togglePlay = () => {
    stopAt.current = null
    const v = el.current
    if (!v) return
    if (v.paused) void v.play().catch(() => undefined)
    else v.pause()
  }
  const changeRate = (r: number) => { setRate(r); if (el.current) el.current.playbackRate = r }

  const cutHere = () => {
    const t = item.beat && snap ? nearestOne(item.beat, now()) : now()
    const host = segs.find((x) => t > x.startSec && t < x.endSec)
    const cut = host ? splitAt(segs, host.id, t, PREFIX) : segs
    if (!host || cut === segs) { setMsg('Trop près d’une autre coupe : il faut au moins 1 s entre deux coupes.'); return }
    setMsg(null)
    const next = renumber(cut, PREFIX)
    const i = next.findIndex((x) => x.id === host.id)
    change(next)
    setSelId(next[i + 1]!.id)
    setCutSel(i)
  }
  /** Musique : garder seulement un passage, en deux touches. */
  const crop = (edge: 'start' | 'end') => {
    stopAt.current = null
    const next = cropAt(segs, edge, now(), duration)
    setMsg(null)
    setCutSel(null)
    change(next)
    setSelId(next.find((x) => x.kept)!.id)
  }
  const moveCut = (index: number, t: number) => {
    const a = segsRef.current[index]
    const b = segsRef.current[index + 1]
    if (!a || !b) return
    const at = Math.min(b.endSec - MIN_SEGMENT_SEC, Math.max(a.startSec + MIN_SEGMENT_SEC, t))
    change(moveBoundary(segsRef.current, index, at))
    moveVideo(at)
  }
  const selectCut = (index: number | null) => {
    setCutSel(index)
    const a = index === null ? undefined : segs[index]
    if (a && segs[index! + 1]) { pause(); moveVideo(a.endSec); setSelId(a.id) }
  }
  const removeCut = (index: number) => {
    const a = segs[index]
    if (!a) return
    change(renumber(mergeWithNext(segs, a.id), PREFIX))
    setSelId(a.id)
    setCutSel(null)
  }
  const patch = (id: string, p: Partial<Segment>) => change(segsRef.current.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const reset = () => {
    const whole = wholeVideo(duration, defaultName(0, PREFIX))
    change(whole); setSelId(whole[0]!.id); setCutSel(null); setMsg(null); setConfirmReset(false)
  }
  const done = async () => {
    // Même sans aucune coupe : la vidéo entière devient la partie 1.
    dirty.current = true
    await save.current()
    nav(back)
  }

  if (error) return <MissingFile path={item.opfsPath} title={music ? 'Musique introuvable' : 'Vidéo introuvable'} back={back} backLabel={backLabel}>Le fichier n'est plus sur cet appareil.</MissingFile>

  const media = {
    src: url ?? undefined,
    preload: 'auto',
    onLoadedMetadata: (e: SyntheticEvent<HTMLMediaElement>) => { e.currentTarget.playbackRate = rate },
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onSeeked: (e: SyntheticEvent<HTMLMediaElement>) => { const t = pendingSeek.current; if (t !== null) { pendingSeek.current = null; e.currentTarget.currentTime = t } },
  }
  const kept = keptSegments(segs).length
  const range = music ? keptRange(segs) : null
  const cropped = !!range && (range.startSec > 0 || range.endSec < duration - 0.05)
  const sel = segs.find((x) => x.id === selId)
  const cutSeg = cutSel !== null && segs[cutSel + 1] ? segs[cutSel] : undefined

  return (
    <main className={[c.page, d.splitPage].join(' ')}>
      <header className={c.top}>
        <div className={c.topTitle}>
          <IconButton label={backLabel} onClick={() => nav(back)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 26 }}>{music ? 'Couper la chanson' : 'Découper en parties'}</h1>
            <p className={s.sub}>{plainName(item.title, music ? SONG_NAME : VIDEO_NAME)} · {formatTime(duration)}</p>
          </div>
        </div>
        <Button variant="primary" disabled={kept === 0} onClick={() => void done()}><Check size={20} aria-hidden="true" />Terminé</Button>
      </header>

      <div className={c.cols}>
        <div className={c.stage}>
          {music
            ? url && <audio ref={(x) => { el.current = x }} aria-label="Musique à découper" {...media} />
            : <div className={c.preview}>{url && <video ref={(x) => { el.current = x }} playsInline aria-label="Vidéo à découper" {...media} />}</div>}
          <div className={c.transport} role="group" aria-label="Lecture">
            <Button onClick={() => seekTo(now() - 5)} aria-label="Reculer de 5 secondes"><Rewind size={20} aria-hidden="true" />5 s</Button>
            <Button onClick={() => seekTo(now() - 0.5)} aria-label="Reculer d'une demi-seconde"><Rewind size={20} aria-hidden="true" />0,5 s</Button>
            <Button variant="primary" onClick={togglePlay}>{playing ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}{playing ? 'Pause' : 'Lecture'}</Button>
            <Button onClick={() => seekTo(now() + 0.5)} aria-label="Avancer d'une demi-seconde">0,5 s<FastForward size={20} aria-hidden="true" /></Button>
            <Button onClick={() => seekTo(now() + 5)} aria-label="Avancer de 5 secondes">5 s<FastForward size={20} aria-hidden="true" /></Button>
            <div className={c.speeds} role="group" aria-label="Vitesse de lecture">
              {SPEEDS.map((r) => <button key={r} type="button" className={[c.pick, rate === r ? c.pickOn : ''].join(' ')} aria-pressed={rate === r} onClick={() => changeRate(r)}>{fmt(r)}x</button>)}
            </div>
          </div>
          <Timeline segs={segs} duration={duration} pos={pos} selId={selId} cutSel={cutSel} playing={playing} onSeek={seekTo} onSelectCut={selectCut} onCutGrab={(i) => { pause(); setCutSel(i) }} onMoveCut={moveCut} peaks={item.peaks}>
            {cutSeg && cutSel !== null ? (
              <div className={c.cutBar} role="group" aria-label="Coupe sélectionnée">
                <span className={c.cutBarText}><strong>Coupe à {clock(cutSeg.endSec)}</strong><span>entre « {cutSeg.name} » et « {segs[cutSel + 1]!.name} »</span></span>
                <div className={c.nudges}>
                  {[-1, -0.1, 0.1, 1].map((d) => (
                    <button key={d} type="button" className={c.nudge} aria-label={`Déplacer la coupe de ${fmt(Math.abs(d))} seconde ${d < 0 ? 'plus tôt' : 'plus tard'}`} onClick={() => moveCut(cutSel, cutSeg.endSec + d)}>{d < 0 ? '−' : '+'}{fmt(Math.abs(d))} s</button>
                  ))}
                </div>
                <Button variant="danger" onClick={() => removeCut(cutSel)}><Trash2 size={18} aria-hidden="true" />Retirer la coupe</Button>
              </div>
            ) : segs.length <= 1 ? (
              <p className={c.tlHint}>{music ? 'Lance la chanson. Quand le passage que tu danses commence, touche « Commence ici ». Quand il se termine, touche « Finit ici ».' : 'Lance la lecture et touche « Couper ici » à chaque nouveau passage. Chaque coupe devient un trait sur la frise : attrape-le pour l’ajuster.'}</p>
            ) : null}
          </Timeline>
        </div>

        <div className={c.side}>
          {music && (
            <div className={c.card} role="group" aria-label="Garder un passage">
              <strong>Garder un passage</strong>
              <div className={[d.two, d.cropFloat].join(' ')}>
                <Button variant="primary" className={d.crop} disabled={!url} onClick={() => crop('start')}><ArrowRightFromLine size={22} aria-hidden="true" />Commence ici</Button>
                <Button variant="primary" className={d.crop} disabled={!url} onClick={() => crop('end')}><ArrowRightToLine size={22} aria-hidden="true" />Finit ici</Button>
              </div>
              <span className={s.sub} role="status">{cropped ? `Gardé : de ${clock(range.startSec)} à ${clock(range.endSec)}. Le reste ne sera pas joué.` : 'Pour l’instant, toute la chanson est gardée.'}</span>
              {cropped && <Button onClick={() => { seekTo(range.startSec); stopAt.current = range.endSec; void el.current?.play().catch(() => undefined) }}><Play size={20} aria-hidden="true" />Écouter le passage</Button>}
            </div>
          )}
          <div className={c.card}>
            {music && <span className={s.sub}>Pour répéter le couplet et le refrain séparément, coupe entre les deux.</span>}
            <Button variant={music ? 'secondary' : 'primary'} className={[c.cut, music ? '' : d.cutFloat].join(' ')} disabled={!url} onClick={cutHere}><Scissors size={22} aria-hidden="true" />{music ? 'Séparer en deux ici' : 'Couper ici'} · {clock(pos)}</Button>
            {item.beat && <div className={d.line}><span>Couper pile sur un « 1 »</span><Switch label="Couper pile sur un 1" on={snap} onChange={setSnap} /></div>}
            {msg && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{msg}</p>}
            {sel && (
              <label className={c.field}>Nom de la partie sélectionnée
                <input value={sel.name} style={{ minHeight: 'var(--touch)' }} onChange={(e) => patch(sel.id, { name: e.target.value })} />
              </label>
            )}
            {confirmReset ? (
              <div role="alertdialog" aria-label="Tout remettre à zéro" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p className={s.msg}>Effacer toutes les coupes et les niveaux de ces parties ?</p>
                <div className={s.actions}>
                  <Button variant="danger" onClick={reset}>Oui, tout effacer</Button>
                  <Button onClick={() => setConfirmReset(false)}>Annuler</Button>
                </div>
              </div>
            ) : segs.length > 1 && <Button variant="danger" onClick={() => setConfirmReset(true)}><RotateCcw size={18} aria-hidden="true" />Tout remettre à zéro</Button>}
          </div>
          <section className={c.list} aria-label="Parties">
            <div className={c.listHead}>
              <span className={c.label}>Parties · {kept} gardée{kept > 1 ? 's' : ''} sur {segs.length}</span>
              <span className={s.sub}>{music ? 'Touche une partie pour l’entendre et la renommer. Passe sur « Retiré » ce que tu ne danses pas.' : 'Touche une partie pour la voir et la renommer. Passe sur « Retiré » l’introduction ou les explications.'}</span>
            </div>
            {segs.map((x) => (
              <div key={x.id} className={[c.row, x.kept ? '' : c.rowOff, x.id === selId ? c.rowSel : ''].join(' ')}>
                <button type="button" className={c.rowMain} style={{ minHeight: 'var(--touch)', justifyContent: 'center', padding: 0, border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer' }} aria-pressed={x.id === selId} onClick={() => { setCutSel(null); seekTo(x.startSec); setSelId(x.id) }}>
                  <span className={c.rowName} style={{ maxWidth: '100%' }}>{x.name}</span>
                  <span className={c.rowTime}>{formatTime(x.startSec)} – {formatTime(x.endSec)} · {Math.round(durationOf(x))} s</span>
                </button>
                <button type="button" className={[c.keep, x.kept ? '' : c.keepOff].join(' ')} aria-pressed={x.kept} aria-label={`${x.name} : ${x.kept ? 'gardée' : 'retirée'}`} onClick={() => patch(x.id, { kept: !x.kept })}>{x.kept ? 'Gardé' : 'Retiré'}</button>
              </div>
            ))}
          </section>
        </div>
      </div>
    </main>
  )
}
