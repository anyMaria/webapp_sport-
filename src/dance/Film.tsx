import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, ChevronLeft, Eye, Music, Square, Volume2, VolumeX } from 'lucide-react'
import { More } from '../ui/More'
import { Speeds } from './Speeds'
import { videoName } from './names'
import { Screen } from '../app/Screen'
import { playBeep, setAudioSession, unlockAudio } from '../audio/beep'
import { db, loadSettings } from '../data/db'
import { newId } from '../data/importFile'
import { friendlyWriteError } from '../data/space'
import { formatTime } from '../import/segments'
import { useWakeLock } from '../player/useWakeLock'
import { Button, IconButton } from '../ui/Button'
import { MissingFile } from '../sync/FileState'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { useDancing } from './clock'
import { sortParts } from './data'
import { initPractice, type PracticeState } from './practice'
import { PracticeVideo } from './PracticeVideo'
import { cameraError, canFilm, MAX_TAKE_SEC, openCamera, record, type Recording } from './recorder'
import { filmedHere, usualDelay } from './time'
import type { DancePart, DanceVideo, Take, Track } from './types'
import { useMusic } from './useMusic'
import { WorkoutChip } from './Workout'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

const COUNTS = [5, 10]
const nowMs = () => performance.now()
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

interface Passage { id: string; name: string; video: DanceVideo; partIds: string[]; startSec: number; endSec: number }

export function Film() {
  const { choreoId = '' } = useParams()
  const [params] = useSearchParams()
  const data = useLiveQuery(async () => {
    const [videos, parts, tracks, settings] = await Promise.all([
      db.danceVideos.where('choreoId').equals(choreoId).sortBy('createdAt'),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
      db.tracks.filter((t) => t.choreoId === choreoId).toArray(),
      loadSettings(),
    ])
    return { videos, parts: sortParts(parts, videos), tracks, volume: settings.beepVolume }
  }, [choreoId])
  if (!data) return null
  if (!data.videos.length) return <Screen title="Me filmer" back={`/danse/${choreoId}`} backLabel="Retour à la choré"><p className={s.empty}>Ajoute d'abord la vidéo du professeur : ta prise se compare avec elle.</p></Screen>
  return <FilmScreen key={choreoId} choreoId={choreoId} {...data} partId={params.get('part')} />
}

/** Filme avec la caméra avant pendant que le passage choisi joue, puis ouvre la comparaison. */
function FilmScreen({ choreoId, videos, parts, tracks, volume, partId }: { choreoId: string; videos: DanceVideo[]; parts: DancePart[]; tracks: Track[]; volume: number; partId: string | null }) {
  const nav = useNavigate()
  const passages = useMemo<Passage[]>(() => videos.flatMap((video) => {
    const mine = parts.filter((p) => p.videoId === video.id)
    return [
      ...mine.map((p) => ({ id: p.id, name: p.name, video, partIds: [p.id], startSec: p.startSec, endSec: p.endSec })),
      { id: video.id, name: videos.length > 1 ? `Tout « ${videoName(video)} »` : 'Toute la vidéo', video, partIds: mine.map((p) => p.id), startSec: mine[0]?.startSec ?? 0, endSec: mine[mine.length - 1]?.endSec ?? video.durationSec },
    ]
  }), [videos, parts])
  const [chosen, setChosen] = useState(partId ?? passages[0]!.id)
  const passage = passages.find((p) => p.id === chosen) ?? passages[0]!
  const { video } = passage
  const [rate, setRate] = useState(1)
  const [count, setCount] = useState(5)
  const track = video.musicOffsetSec === undefined ? undefined : tracks.find((t) => t.id === video.trackId)
  const [wanted, setWanted] = useState<'video' | 'music' | 'off'>('music')
  const sound = wanted === 'music' && !track ? 'video' : wanted
  const [teacher, setTeacher] = useState(true)
  const [step, setStep] = useState<'off' | 'asking' | 'idle' | 'count' | 'rec' | 'saving'>('off')
  const [left, setLeft] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const view = useRef<HTMLVideoElement>(null)
  const teacherEl = useRef<HTMLVideoElement>(null)
  const cursor = useRef(0)
  const stream = useRef<MediaStream | null>(null)
  const rec = useRef<Recording | null>(null)
  const samples = useRef<number[]>([])
  const gone = useRef(false)
  /** Change à chaque arrêt : ce qui attendait une prise précédente s'arrête. */
  const turn = useRef(0)

  const { url, error: missing } = useOpfsUrl(video.opfsPath)
  const ranges = useMemo(() => [{ startSec: passage.startSec, endSec: passage.endSec }], [passage.startSec, passage.endSec])
  const shift = video.musicOffsetSec ?? 0
  const musicRanges = useMemo(() => [{ startSec: passage.startSec + shift, endSec: passage.endSec + shift }], [passage.startSec, passage.endSec, shift])
  // Un seul passage, sans boucle : la prise s'arrête avec lui.
  const [run, setRun] = useState(0)
  const st = useMemo<PracticeState>(() => ({ ...initPractice([{ id: passage.id, videoId: video.id, name: passage.name, startSec: passage.startSec, endSec: passage.endSec }]), rate, gapSec: 1, run, status: step === 'rec' ? 'playing' : 'ready' }), [passage, video.id, rate, run, step])
  const finishRef = useRef<() => void>(() => undefined)
  const music = useMusic({ path: sound === 'music' ? track?.opfsPath : undefined, ranges: musicRanges, st, onLoopEnd: () => finishRef.current() })
  const ready = !!url && (sound !== 'music' || music.ready)
  const lengthSec = (passage.endSec - passage.startSec) / rate
  useWakeLock(step === 'count' || step === 'rec')
  useDancing(choreoId, step === 'count' || step === 'rec')

  const closeCamera = () => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }
  const abort = (message?: string) => {
    turn.current += 1
    void rec.current?.cancel()
    rec.current = null
    closeCamera()
    setStep('off')
    if (message) setError(message)
  }
  /** Annule la prise en gardant la caméra allumée, prête à recommencer. */
  const cancel = (message?: string) => {
    turn.current += 1
    void rec.current?.cancel()
    rec.current = null
    setStep('idle')
    setError(message ?? null)
  }
  const abortRef = useRef(abort)
  useEffect(() => { abortRef.current = abort })
  useEffect(() => {
    gone.current = false
    const onHide = () => { if (document.visibilityState === 'hidden' && stream.current) abortRef.current("Tu as quitté l'app : la caméra s'est arrêtée et la prise en cours est effacée.") }
    document.addEventListener('visibilitychange', onHide)
    return () => { gone.current = true; turn.current += 1; document.removeEventListener('visibilitychange', onHide); void rec.current?.cancel(); rec.current = null; closeCamera() }
  }, [])

  const openView = async () => {
    setError(null)
    if (!canFilm()) { setError('Ce navigateur ne sait pas filmer. Essaie avec Safari ou Chrome à jour.'); return }
    setStep('asking')
    try {
      const got = await openCamera()
      if (gone.current) { got.getTracks().forEach((t) => t.stop()); return }
      stream.current = got
      got.getVideoTracks()[0]!.onended = () => abortRef.current("La caméra s'est arrêtée.")
      view.current!.srcObject = got
      await view.current!.play().catch(() => undefined)
      setStep('idle')
    } catch (e) {
      setError(cameraError(e))
      setStep('off')
    }
  }

  const start = () => {
    // Dans la touche : Safari n'autorise le son qu'ici, pas après le décompte.
    setAudioSession(sound === 'off' ? 'music' : 'video')
    void unlockAudio()
    music.unlock()
    const v = teacherEl.current
    if (v) { void v.play().catch(() => undefined); v.pause(); v.currentTime = passage.startSec }
    setError(null)
    setLeft(count)
    setStep('count')
  }

  const begin = async () => {
    const mine = turn.current
    samples.current = []
    try {
      const r = await record(stream.current!, (e) => abortRef.current(friendlyWriteError(e, 'cette prise')))
      if (gone.current || turn.current !== mine) { void r.cancel(); return }
      rec.current = r
      setElapsed(0)
      setRun((n) => n + 1)
      setStep('rec')
    } catch (e) {
      abortRef.current(friendlyWriteError(e, 'cette prise'))
    }
  }
  const beginRef = useRef(begin)
  useEffect(() => { beginRef.current = begin })
  useEffect(() => {
    if (step !== 'count') return
    let n = count
    const tick = () => {
      setLeft(n)
      if (n <= 0) { window.clearInterval(id); void playBeep(volume, 'long'); void beginRef.current(); return }
      if (n <= 3) void playBeep(volume, 'short')
      n -= 1
    }
    const id = window.setInterval(tick, 1000)
    tick()
    return () => window.clearInterval(id)
  }, [step, count, volume])

  // Où en est le professeur quand la caméra a commencé : mesuré pendant la lecture, une fois lancée.
  const musicAt = music.position
  useEffect(() => {
    if (step !== 'rec') return
    const id = window.setInterval(() => {
      const r = rec.current
      if (!r) return
      const sec = (nowMs() - r.startedAt) / 1000
      setElapsed(sec)
      if (sec >= MAX_TAKE_SEC) { finishRef.current(); return }
      const at = sound === 'music' ? musicAt()?.offset : teacherEl.current && !teacherEl.current.paused && !teacherEl.current.seeking ? teacherEl.current.currentTime - passage.startSec : undefined
      if (at && at > 0.4) samples.current.push(passage.startSec + at - sec * rate)
    }, 100)
    return () => window.clearInterval(id)
  }, [step, sound, rate, passage.startSec, musicAt])

  const finish = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    const mine = turn.current
    setStep('saving')
    try {
      // Un petit reste après la musique : le dernier mouvement est dans l'image.
      await new Promise((ok) => window.setTimeout(ok, 400))
      const { leadSec, ...file } = await r.stop()
      closeCamera()
      const take: Take = {
        id: newId(), choreoId, videoId: video.id, partIds: passage.partIds, ...file,
        refStartSec: (median(samples.current) ?? passage.startSec) + leadSec * rate, rate, delaySec: usualDelay(localStorage), timed: true, favorite: false, createdAt: new Date().toISOString(),
      }
      await db.takes.put(take)
      filmedHere(localStorage, take.id)
      if (!gone.current && turn.current === mine) nav(`/danse/prise/${take.id}`, { replace: true })
    } catch (e) {
      closeCamera()
      setError(friendlyWriteError(e, 'cette prise'))
      setStep('off')
    }
  }
  useEffect(() => { finishRef.current = () => void finish() })

  if (missing) return <MissingFile path={video.opfsPath} title="Vidéo introuvable" back={`/danse/${choreoId}`} backLabel="Retour à la choré">Le fichier de cette vidéo n'est plus sur cet appareil.</MissingFile>

  const live = step === 'idle' || step === 'count' || step === 'rec' || step === 'saving'
  const busy = step === 'count' || step === 'rec' || step === 'saving'
  const canEnd = step === 'rec' && elapsed > 2
  const stopOrCancel = () => (canEnd ? finishRef.current() : cancel())
  const pick = (on: boolean) => [c.pick, on ? c.pickOn : ''].join(' ')

  return (
    <main className={[c.practice, busy ? c.full : ''].join(' ')}>
      <div className={[c.stage, teacher ? c.side : ''].join(' ')}>
        <div className={[c.half, teacher ? '' : c.away].join(' ')}>
          <PracticeVideo videoRef={teacherEl} cursorRef={cursor} url={url} ranges={ranges} run={run} playing={step === 'rec'} rate={rate} muted={sound !== 'video'} mirrored={video.mirrored} fill={video.width > video.height} follow={sound === 'music' ? music.position : undefined} onLoopEnd={() => finishRef.current()} onStopped={() => cancel('La lecture s’est arrêtée. Recommence la prise.')} />
          <span className={c.who}>{step === 'idle' ? 'Prof · démarre avec «\u00a0Filmer\u00a0»' : 'Prof'}</span>
        </div>
        <div className={[c.half, teacher ? '' : c.alone].join(' ')}>
          <video ref={view} className={[c.mirrored, c.vert].join(' ')} muted playsInline autoPlay aria-label="Ma caméra" style={{ visibility: live ? 'visible' : 'hidden' }} />
          <span className={[c.who, c.whoMe].join(' ')}>Moi</span>
        </div>
        {!live && (
          <div className={c.cameraOff}>
            <Camera size={56} aria-hidden="true" />
            <p>Pose ton iPad ou ton téléphone debout ou couché, recule, et vérifie qu'on te voit en entier. L'image est toujours verticale.</p>
            <Button variant="primary" disabled={step === 'asking'} onClick={() => void openView()}><Camera size={22} aria-hidden="true" />Allumer la caméra</Button>
            {error && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{error}</p>}
          </div>
        )}
        {step === 'count' && <div className={c.countdown}><strong>{left}</strong><span>{passage.name}</span></div>}
        {step === 'rec' && <span className={c.recBadge} role="status">Ça filme · {formatTime(elapsed)} sur {formatTime(Math.min(MAX_TAKE_SEC, lengthSec))}</span>}
        {(step === 'count' || step === 'rec') && <Button variant="danger" className={c.stop} onClick={stopOrCancel}><Square size={22} fill="currentColor" aria-hidden="true" />{canEnd ? 'Terminer' : 'Annuler'}</Button>}
        {step === 'saving' && <div className={c.countdown}><span role="status">Enregistrement…</span></div>}
      </div>

      <div className={c.panel}>
        <div className={c.panelHead}>
          <IconButton label="Retour à la choré" onClick={() => nav(`/danse/${choreoId}`)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <div style={{ flex: 1, minWidth: 96 }}><h1>Me filmer</h1><p className={s.sub}>{passage.name} · {formatTime(lengthSec)}</p></div>
          <WorkoutChip choreoId={choreoId} />
        </div>

        {live && <Button variant="primary" className={c.big} disabled={step !== 'idle' || !ready} onClick={start}><Camera size={24} aria-hidden="true" />Filmer</Button>}
        {step === 'idle' && error && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{error}</p>}
        {step === 'off' && <p className={s.empty}>Le micro reste coupé. Ta prise reste sur cet appareil, sauf si tu lui mets une étoile.</p>}
        {sound === 'music' && !music.ready && <p role={music.error ? 'alert' : 'status'} className={[s.msg, music.error ? s.msgErr : ''].join(' ')}>{music.error ?? 'Préparation de la musique…'}</p>}

        {!busy && (
          <>
            <div className={c.group} role="group" aria-label="Passage à filmer">
              <span className={ui.label}>Passage à filmer</span>
              <div className={c.musicParts}>
                {passages.map((p) => <button key={p.id} type="button" className={[pick(p.id === passage.id), c.wide].join(' ')} aria-pressed={p.id === passage.id} onClick={() => setChosen(p.id)}>{p.name}</button>)}
              </div>
              {lengthSec > MAX_TAKE_SEC && <span className={ui.hint}>Une prise dure 5 minutes au plus : la fin de ce passage ne sera pas filmée.</span>}
            </div>
            <div className={c.group} role="group" aria-label="Temps pour me placer">
              <span className={ui.label}>Temps pour me placer</span>
              <div className={c.two}>{COUNTS.map((n) => <button key={n} type="button" className={pick(count === n)} aria-pressed={count === n} onClick={() => setCount(n)}>{n} s</button>)}</div>
            </div>
            <Speeds rate={rate} onRate={setRate} />
            <More>
              <div className={c.group} role="group" aria-label="Son">
                <span className={ui.label}>Son</span>
                <div className={track ? c.three : c.two}>
                  <button type="button" className={pick(sound === 'video')} aria-pressed={sound === 'video'} onClick={() => setWanted('video')}><Volume2 size={20} aria-hidden="true" />Vidéo</button>
                  {track && <button type="button" className={pick(sound === 'music')} aria-pressed={sound === 'music'} onClick={() => setWanted('music')}><Music size={20} aria-hidden="true" />Musique</button>}
                  <button type="button" className={pick(sound === 'off')} aria-pressed={sound === 'off'} onClick={() => setWanted('off')}><VolumeX size={20} aria-hidden="true" />Muet</button>
                </div>
              </div>
              <button type="button" className={pick(teacher)} aria-pressed={teacher} onClick={() => setTeacher(!teacher)}><Eye size={20} aria-hidden="true" />Voir le prof à côté</button>
            </More>
          </>
        )}
      </div>
    </main>
  )
}
