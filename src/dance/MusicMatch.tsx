import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, Pause, Play, Rewind, Sparkles, ZoomIn, ZoomOut } from 'lucide-react'
import { Screen } from '../app/Screen'
import { setAudioSession } from '../audio/beep'
import { db } from '../data/db'
import { Button, IconButton } from '../ui/Button'
import { Switch } from '../ui/Switch'
import { songName } from './names'
import { MissingFile } from '../sync/FileState'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { findOffset, onsets } from './align'
import { Lane } from './Lane'
import { initPractice, type PracticeState } from './practice'
import { PracticeVideo } from './PracticeVideo'
import { levelsOf, songSound, videoSound, type Sound } from './sound'
import type { DancePart, DanceVideo, Track } from './types'
import { useMusic } from './useMusic'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

const ZOOMS = [6, 15, 40, 100, 220]
const STEPS = [-0.5, -0.05, 0.05, 0.5]
const fmt = (n: number) => String(Math.abs(n)).replace('.', ',')
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`
const round = (n: number) => Math.round(n * 1000) / 1000

export function MusicMatch() {
  const { videoId = '' } = useParams()
  const data = useLiveQuery(async () => {
    const video = await db.danceVideos.get(videoId)
    return {
      video,
      tracks: video ? await db.tracks.filter((t) => t.choreoId === video.choreoId).toArray() : [],
      parts: await db.danceParts.where('videoId').equals(videoId).sortBy('order'),
    }
  }, [videoId])
  if (!data) return null
  if (!data.video || !data.tracks.length)
    return <Screen title="Rien à caler" back={data.video ? `/danse/${data.video.choreoId}` : '/danse'} backLabel="Retour"><p className={s.empty}>Ajoute d'abord une musique à cette choré.</p></Screen>
  return <Match key={videoId} video={data.video} tracks={data.tracks} parts={data.parts} />
}

/** Glisser la chanson sous la vidéo jusqu'à ce que les deux tombent ensemble, en écoutant le résultat. */
function Match({ video, tracks, parts }: { video: DanceVideo; tracks: Track[]; parts: DancePart[] }) {
  const nav = useNavigate()
  const back = `/danse/${video.choreoId}`
  const [trackId, setTrackId] = useState(() => tracks.find((t) => t.id === video.trackId)?.id ?? tracks[0]!.id)
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0]!
  /** Instant de la chanson quand la vidéo commence. */
  const [shift, setShift] = useState(() => (video.trackId === track.id ? video.musicOffsetSec ?? 0 : 0))
  /** Pendant un glissement de la chanson : l'écart en cours, pas encore entendu. */
  const [drag, setDrag] = useState(0)
  const [pos, setPos] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [both, setBoth] = useState(true)
  const [status, setStatus] = useState<'playing' | 'paused'>('paused')
  const [videoSnd, setVideoSnd] = useState<Sound | null | undefined>(undefined)
  const [songSnd, setSongSnd] = useState<{ id: string; sound: Sound | null } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const el = useRef<HTMLVideoElement>(null)
  const cursor = useRef(0)
  const scrubFrom = useRef<number | null>(null)
  const { url, error } = useOpfsUrl(video.opfsPath)
  const duration = video.durationSec

  // Un seul passage, la vidéo entière. `gapSec` : la chanson s'arrête à la fin au lieu de reprendre.
  const st = useMemo<PracticeState>(() => ({ ...initPractice([{ id: video.id, videoId: video.id, name: '', startSec: 0, endSec: duration }]), gapSec: 1, status }), [video.id, duration, status])
  const ranges = useMemo(() => [{ startSec: 0, endSec: duration }], [duration])
  const musicRanges = useMemo(() => [{ startSec: shift, endSec: shift + duration }], [shift, duration])
  const seekRef = useRef<(t: number) => void>(() => undefined)
  const music = useMusic({ path: track.opfsPath, ranges: musicRanges, st, onLoopEnd: () => { setStatus('paused'); seekRef.current(0) } })
  const seek = (t0: number) => {
    const t = Math.min(duration, Math.max(0, t0))
    setPos(t)
    music.seek(t)
    if (el.current) el.current.currentTime = t
  }
  useEffect(() => { seekRef.current = seek })

  const musicOffset = music.offset
  useEffect(() => {
    if (status !== 'playing') return
    const id = window.setInterval(() => { if (scrubFrom.current === null) setPos(musicOffset()) }, 40)
    return () => window.clearInterval(id)
  }, [status, musicOffset])

  useEffect(() => {
    let alive = true
    void videoSound(video.opfsPath, duration).then((x) => { if (alive) setVideoSnd(x) })
    return () => { alive = false }
  }, [video.opfsPath, duration])
  useEffect(() => {
    let alive = true
    void songSound(track.opfsPath).then((sound) => { if (alive) setSongSnd({ id: track.id, sound }) })
    return () => { alive = false }
  }, [track.id, track.opfsPath])
  const song = songSnd?.id === track.id ? songSnd.sound : undefined
  const videoLevels = useMemo(() => (videoSnd ? levelsOf(videoSnd) : null), [videoSnd])
  const songLevels = useMemo(() => (song ? levelsOf(song) : null), [song])

  const guess = () => {
    if (!videoSnd || !song) return
    const found = findOffset(onsets(videoSnd.samples, videoSnd.rate), onsets(song.samples, song.rate))
    if (found === null) { setNote("Pas trouvé tout seul : le son de la vidéo est trop différent de la chanson. Glisse la bande de la chanson."); return }
    setShift(round(found.offsetSec - videoSnd.startSec))
    setNote(found.sure ? 'Calage trouvé tout seul. Écoute, puis ajuste si besoin.' : 'Calage proposé, mais la chanson se répète : écoute, et glisse-la si ce n’est pas le bon passage.')
  }
  // Première fois avec cette chanson : on propose tout de suite un calage.
  const guessed = useRef<string | null>(video.trackId === track.id && video.musicOffsetSec !== undefined ? track.id : null)
  const guessRef = useRef(guess)
  useEffect(() => { guessRef.current = guess })
  useEffect(() => {
    if (!videoSnd || !song || guessed.current === track.id) return
    guessed.current = track.id
    const id = window.setTimeout(() => guessRef.current(), 30)
    return () => window.clearTimeout(id)
  }, [videoSnd, song, track.id])

  const toggle = () => {
    if (status === 'playing') { setStatus('paused'); return }
    setAudioSession('video')
    music.unlock()
    const v = el.current
    if (v) { void v.play().catch(() => undefined); v.pause() }
    setStatus('playing')
  }
  const move = (d: number) => { setShift((x) => round(x - d)); setNote(null) }
  const save = async () => {
    await db.danceVideos.update(video.id, { trackId: track.id, musicOffsetSec: shift })
    nav(`/danse/repeter/${video.choreoId}?part=${encodeURIComponent(parts[0]?.id ?? video.id)}`)
  }

  if (error) return <MissingFile path={video.opfsPath} title="Vidéo introuvable" back={back} backLabel="Retour à la choré">Le fichier de cette vidéo n'est plus sur cet appareil.</MissingFile>
  const pps = ZOOMS[zoom]!
  const playing = status === 'playing'
  const waiting = videoSnd === undefined || song === undefined

  return (
    <main className={c.match}>
      <header className={c.matchHead}>
        <IconButton label="Retour à la choré" onClick={() => nav(back)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>Caler ma musique</h1>
          <p className={s.sub}>Glisse la chanson jusqu'à ce qu'elle tombe avec la vidéo.</p>
        </div>
        <Button variant="primary" disabled={!music.ready} onClick={() => void save()}><Check size={20} aria-hidden="true" />C'est calé</Button>
      </header>

      {tracks.length > 1 && (
        <div className={s.actions} role="group" aria-label="Musique">
          {tracks.map((t) => <button key={t.id} type="button" className={[c.pick, c.wide, t.id === track.id ? c.pickOn : ''].join(' ')} aria-pressed={t.id === track.id} onClick={() => { setStatus('paused'); setTrackId(t.id); setShift(video.trackId === t.id ? video.musicOffsetSec ?? 0 : 0); setNote(null) }}>{songName(t)}</button>)}
        </div>
      )}

      <div className={c.matchStage}>
        <PracticeVideo videoRef={el} cursorRef={cursor} url={url} ranges={ranges} run={0} playing={playing} rate={1} muted={!both} mirrored={video.mirrored} follow={music.position} onLoopEnd={() => undefined} onStopped={() => setStatus('paused')} />
      </div>

      <div className={c.lanes}>
        <Lane label="Vidéo" levels={videoLevels} startSec={videoLevels ? videoSnd!.startSec : 0} durationSec={videoLevels ? videoLevels.length / 100 : duration} center={pos} pps={pps} blocks={parts}
          onDrag={(d) => { scrubFrom.current ??= pos; setPos(Math.min(duration, Math.max(0, scrubFrom.current - d))) }}
          onDrop={() => { scrubFrom.current = null; seek(pos) }} onStep={(dir) => seek(pos + dir * 0.5)} />
        <Lane label={songName(track)} accent levels={songLevels} startSec={drag - shift} durationSec={track.durationSec} center={pos} pps={pps}
          onDrag={setDrag} onDrop={() => { if (drag) move(drag); setDrag(0) }} onStep={(dir) => move(dir * 0.05)} />
        <span className={c.laneHead} aria-hidden="true" />
      </div>

      <div className={c.matchBar}>
        <IconButton label="Reculer de 5 secondes" onClick={() => seek(pos - 5)}><Rewind size={20} aria-hidden="true" /></IconButton>
        <button type="button" className={c.play} disabled={!music.ready || !url} aria-label={playing ? 'Pause' : 'Lecture'} onClick={toggle}>{playing ? <Pause size={34} aria-hidden="true" /> : <Play size={34} aria-hidden="true" />}</button>
        <span className={c.matchClock}>{clock(pos)}</span>
        <IconButton label="Dézoomer" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><ZoomOut size={20} aria-hidden="true" /></IconButton>
        <IconButton label="Zoomer" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><ZoomIn size={20} aria-hidden="true" /></IconButton>
      </div>

      <div className={c.matchTools}>
        <div className={c.group} role="group" aria-label="Décaler la chanson">
          <span className={ui.hint}>Décaler la chanson : − plus tôt, + plus tard</span>
          <div className={c.four}>
            {STEPS.map((d) => <button key={d} type="button" className={c.pick} aria-label={`Chanson ${fmt(d)} seconde plus ${d < 0 ? 'tôt' : 'tard'}`} onClick={() => move(d)}>{d < 0 ? '−' : '+'}{fmt(d)} s</button>)}
          </div>
        </div>
        <div className={c.group}>
          <div className={c.line}><span>Entendre aussi la vidéo</span><Switch label="Entendre aussi la vidéo" on={both} onChange={setBoth} /></div>
          {videoSnd && song && <Button onClick={guess}><Sparkles size={18} aria-hidden="true" />Trouver tout seul</Button>}
        </div>
      </div>
      <p role="status" className={s.empty}>
        {music.error ?? (waiting ? 'Préparation des sons…' : note ?? (videoSnd ? 'Quand les deux sons ne font plus d’écho, c’est calé.' : 'Le son de cette vidéo ne peut pas être dessiné. Glisse la chanson et fie-toi à ton oreille.'))}
      </p>
    </main>
  )
}
