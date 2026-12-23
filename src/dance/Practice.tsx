import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, TrianglesCenterlineDashedVertical, Pause, Play, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { Screen } from '../app/Screen'
import { playBeep, setAudioSession, unlockAudio } from '../audio/beep'
import { db, loadSettings } from '../data/db'
import { formatTime } from '../import/segments'
import { useWakeLock } from '../player/useWakeLock'
import { Button, IconButton } from '../ui/Button'
import { Stepper } from '../ui/Stepper'
import { Switch } from '../ui/Switch'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { sortParts } from './data'
import { PracticeVideo } from './PracticeVideo'
import { activeParts, canNext, canPrev, canStep, fromOffset, GAPS, initPractice, loopsToClimb, practice, RATES, rangesOf, toOffset, totalSec, type PracticePart } from './practice'
import type { Choreo, DanceVideo } from './types'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

const fmt = (n: number) => String(n).replace('.', ',')
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

export function Practice() {
  const { choreoId = '' } = useParams()
  const [params] = useSearchParams()
  const data = useLiveQuery(async () => {
    const [choreo, videos, parts, settings] = await Promise.all([
      db.choreos.get(choreoId),
      db.danceVideos.where('choreoId').equals(choreoId).toArray(),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
      loadSettings(),
    ])
    // Une vidéo pas encore découpée se répète en entier.
    const whole = videos.filter((v) => !parts.some((p) => p.videoId === v.id)).map((v) => ({ id: v.id, choreoId, videoId: v.id, name: 'Vidéo entière', order: 0, startSec: 0, endSec: v.durationSec, level: 'new' as const }))
    return { choreo, videos, parts: sortParts([...parts, ...whole], videos), volume: settings.beepVolume }
  }, [choreoId])
  if (!data) return null
  if (!data.choreo || !data.parts.length)
    return <Screen title="Rien à répéter" back={data.choreo ? `/danse/${choreoId}` : '/danse'} backLabel="Retour"><p className={s.empty}>Ajoute d'abord une vidéo à cette choré.</p></Screen>
  return <Player key={choreoId} choreo={data.choreo} videos={data.videos} parts={data.parts} partId={params.get('part')} volume={data.volume} />
}

function Player({ choreo, videos, parts, partId, volume }: { choreo: Choreo; videos: DanceVideo[]; parts: PracticePart[]; partId: string | null; volume: number }) {
  const nav = useNavigate()
  const [st, send] = useReducer(practice, undefined, () => initPractice(parts, partId))
  const [soundOn, setSoundOn] = useState(true)
  const [left, setLeft] = useState(0)
  const [offset, setOffset] = useState(0)
  const videoEl = useRef<HTMLVideoElement>(null)
  const cursor = useRef(0)

  const part = st.parts[st.index]!
  const video = videos.find((v) => v.id === part.videoId)
  const mirrored = video?.mirrored ?? false
  const { url, error } = useOpfsUrl(video?.opfsPath)
  const { parts: allParts, chain, index } = st
  const ranges = useMemo(() => rangesOf({ parts: allParts, chain, index } as typeof st), [allParts, chain, index])
  const total = totalSec(ranges)
  const busy = st.status === 'playing' || st.status === 'gap'
  useWakeLock(busy)

  // Décompte entre deux boucles, avec un bip sur les trois dernières secondes et un long au départ.
  const { status, run, gapSec } = st
  useEffect(() => {
    if (status !== 'gap') return
    let n = gapSec
    const tick = () => {
      setLeft(n)
      if (n <= 0) { void playBeep(volume, 'long'); send({ type: 'GAP_DONE' }); return }
      if (n <= 3) void playBeep(volume, 'short')
      n -= 1
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [status, run, gapSec, volume])

  // Position affichée.
  useEffect(() => {
    const id = window.setInterval(() => { const v = videoEl.current; if (v && !v.seeking) setOffset(toOffset(ranges, v.currentTime)) }, 100)
    return () => window.clearInterval(id)
  }, [ranges])

  // L'app passe en arrière-plan : pause.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') send({ type: 'PAUSE' }) }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  /** À appeler dans la touche : Safari n'autorise le son (vidéo et bips) qu'à ce moment-là, pas après un décompte. */
  const unlock = (sound = soundOn) => {
    setAudioSession(sound ? 'video' : 'music')
    void unlockAudio()
    const v = videoEl.current
    if (v && v.paused) { void v.play().catch(() => undefined); v.pause() }
  }
  const toggle = () => {
    if (busy) { send({ type: 'PAUSE' }); return }
    unlock()
    if (status === 'ready') void db.choreos.update(choreo.id, { lastPracticedAt: new Date().toISOString() })
    send({ type: status === 'paused' ? 'RESUME' : 'START' })
  }
  const restart = () => { if (!busy) unlock(); send({ type: 'RESTART' }) }
  const toggleMirror = () => { if (video) void db.danceVideos.update(video.id, { mirrored: !mirrored }) }
  const toggleSound = () => { setAudioSession(soundOn ? 'music' : 'video'); setSoundOn(!soundOn) }
  const seekTo = (o: number) => {
    const { index: i, t } = fromOffset(ranges, o)
    cursor.current = i
    if (videoEl.current) videoEl.current.currentTime = t
    setOffset(o)
  }

  // Clavier, ou télécommande Bluetooth qui envoie des touches.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined)
  useEffect(() => {
    keys.current = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement).tagName
      if (e.key.toLowerCase() === 'm') toggleMirror()
      else if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); if (!e.repeat) toggle() }
      else if (e.key === 'ArrowRight' && tag !== 'INPUT') send({ type: 'NEXT_PART' })
      else if (e.key === 'ArrowLeft' && tag !== 'INPUT') send({ type: 'PREV_PART' })
    }
  })
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (error) return <Screen title="Vidéo introuvable" back={`/danse/${choreo.id}`} backLabel="Retour à la choré"><p className={s.empty}>Le fichier de cette vidéo n'est plus sur cet appareil. Supprime la vidéo de la choré, puis ajoute-la de nouveau.</p></Screen>

  const playingParts = activeParts(st)
  const climbLeft = loopsToClimb(st)
  const pick = (on: boolean) => [c.pick, on ? c.pickOn : ''].join(' ')
  const setClimb = (climb: Partial<typeof st.climb>) => send({ type: 'SET_CLIMB', on: true, climb })

  return (
    <main className={c.practice}>
      <div className={c.stage}>
        <PracticeVideo
          videoRef={videoEl} cursorRef={cursor} url={url} ranges={ranges} run={run} playing={status === 'playing'} rate={st.rate} muted={!soundOn} mirrored={mirrored}
          onLoopEnd={() => send({ type: 'LOOP_END' })} onStopped={() => send({ type: 'PAUSE' })}
        />
        {status === 'gap' && <div className={c.countdown}><strong>{left}</strong><span>{part.name}</span></div>}
      </div>

      <div className={c.panel}>
        <div className={c.panelHead}>
          <IconButton label="Retour à la choré" onClick={() => nav(`/danse/${choreo.id}`)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <div style={{ minWidth: 0 }}>
            <h1>{playingParts.length > 1 ? `${playingParts[0]!.name} à ${part.name}` : part.name}</h1>
            <p className={s.sub}>{plural(st.loops, 'boucle')} · {st.index + 1} sur {st.parts.length}</p>
          </div>
        </div>

        <div>
          <input type="range" className={c.seek} min={0} max={total} step={0.05} value={Math.min(offset, total)} aria-label="Position dans l'extrait" aria-valuetext={formatTime(offset)} onChange={(e) => seekTo(Number(e.target.value))} />
          <div className={c.times}><span>{formatTime(offset)}</span><span>{formatTime(total)}</span></div>
        </div>

        <div className={c.transport} role="group" aria-label="Lecture">
          <IconButton label="Partie précédente" disabled={!canPrev(st)} onClick={() => send({ type: 'PREV_PART' })}><SkipBack size={22} aria-hidden="true" /></IconButton>
          <IconButton label="Recommencer" onClick={restart}><RotateCcw size={22} aria-hidden="true" /></IconButton>
          <button type="button" className={c.play} disabled={!url} aria-label={busy ? 'Pause' : 'Lecture'} onClick={toggle}>{busy ? <Pause size={34} aria-hidden="true" /> : <Play size={34} aria-hidden="true" />}</button>
          <IconButton label="Partie suivante" disabled={!canNext(st)} onClick={() => send({ type: 'NEXT_PART' })}><SkipForward size={22} aria-hidden="true" /></IconButton>
        </div>

        <div className={c.two}>
          <button type="button" className={pick(mirrored)} aria-pressed={mirrored} onClick={toggleMirror}><TrianglesCenterlineDashedVertical size={20} aria-hidden="true" />Miroir</button>
          <button type="button" className={pick(soundOn)} aria-pressed={soundOn} onClick={toggleSound}>{soundOn ? <Volume2 size={20} aria-hidden="true" /> : <VolumeX size={20} aria-hidden="true" />}{soundOn ? 'Son activé' : 'Son coupé'}</button>
        </div>

        <div className={c.group} role="group" aria-label="Vitesse">
          <span className={ui.label}>Vitesse</span>
          <div className={c.four}>
            {RATES.map((r) => <button key={r} type="button" className={pick(st.rate === r)} aria-pressed={st.rate === r} onClick={() => send({ type: 'SET_RATE', rate: r })}>{fmt(r)}x</button>)}
          </div>
        </div>

        <div className={c.box}>
          <div className={c.line}><span>Enchaîner les parties</span><Switch label="Enchaîner les parties" on={st.chain} onChange={(on) => send({ type: 'SET_CHAIN', on })} /></div>
          {st.chain && (
            <div className={c.boxBody}>
              <span className={ui.hint}>{canStep(st) ? `Quand ça passe, on ajoute « ${st.parts[st.index + 1]!.name} ».` : 'Toutes les parties de cette vidéo y sont.'}</span>
              {canStep(st) && <Button variant="primary" onClick={() => send({ type: 'STEP_OK' })}><Check size={20} aria-hidden="true" />C'est bon</Button>}
            </div>
          )}
        </div>

        <div className={c.group} role="group" aria-label="Pause entre deux boucles">
          <span className={ui.label}>Pause entre deux boucles</span>
          <div className={c.four}>
            {GAPS.map((g) => <button key={g} type="button" className={pick(gapSec === g)} aria-pressed={gapSec === g} onClick={() => send({ type: 'SET_GAP', gapSec: g })}>{g} s</button>)}
          </div>
        </div>

        <div className={c.box}>
          <div className={c.line}><span>Vitesse qui monte</span><Switch label="Vitesse qui monte" on={st.climbOn} onChange={(on) => send({ type: 'SET_CLIMB', on })} /></div>
          {st.climbOn && (
            <div className={c.boxBody}>
              <span className={ui.hint} role="status">{climbLeft === null ? 'Vitesse d’arrivée atteinte.' : `Encore ${plural(climbLeft, 'boucle')} à ${fmt(st.rate)}x.`}</span>
              <div className={c.line}><span>Départ</span><Stepper label="Vitesse de départ" value={st.climb.from} min={25} max={100} step={5} unit="%" onChange={(from) => setClimb({ from })} /></div>
              <div className={c.line}><span>Arrivée</span><Stepper label="Vitesse d'arrivée" value={st.climb.to} min={st.climb.from} max={150} step={5} unit="%" onChange={(to) => setClimb({ to })} /></div>
              <div className={c.line}><span>Pas</span><Stepper label="Pas de vitesse" value={st.climb.step} min={5} max={50} step={5} unit="%" onChange={(step) => setClimb({ step })} /></div>
              <div className={c.line}><span>Boucles</span><Stepper label="Boucles par vitesse" value={st.climb.loops} min={1} max={10} unit="" onChange={(loops) => setClimb({ loops })} /></div>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
