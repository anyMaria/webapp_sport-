import { useRef, useState, type RefObject } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, FastForward, Pause, Play, Rewind } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { Waveform } from '../import/Waveform'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { useOpfsUrl } from '../video/useOpfsUrl'
import type { DanceVideo, Track } from './types'
import s from '../app/app.module.css'
import c from './dance.module.css'

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`

export function MusicMatch() {
  const { videoId = '' } = useParams()
  const data = useLiveQuery(async () => {
    const video = await db.danceVideos.get(videoId)
    return { video, tracks: video ? await db.tracks.filter((t) => t.choreoId === video.choreoId).toArray() : [] }
  }, [videoId])
  if (!data) return null
  if (!data.video || !data.tracks.length)
    return <Screen title="Rien à caler" back={data.video ? `/danse/${data.video.choreoId}` : '/danse'} backLabel="Retour"><p className={s.empty}>Ajoute d'abord une musique à cette choré.</p></Screen>
  return <Match key={videoId} video={data.video} tracks={data.tracks} />
}

/** Dire où tombe le même temps dans la vidéo et dans la musique : l'écart entre les deux suffit pour les lire ensemble. */
function Match({ video, tracks }: { video: DanceVideo; tracks: Track[] }) {
  const nav = useNavigate()
  const [trackId, setTrackId] = useState(() => tracks.find((t) => t.id === video.trackId)?.id ?? tracks[0]!.id)
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0]!
  const [videoOne, setVideoOne] = useState<number | null>(null)
  const [musicOne, setMusicOne] = useState<number | null>(null)
  const v = useRef<HTMLMediaElement>(null)
  const m = useRef<HTMLMediaElement>(null)
  const { url: videoUrl, error: videoError } = useOpfsUrl(video.opfsPath)
  const { url: musicUrl, error: musicError } = useOpfsUrl(track.opfsPath)
  const back = `/danse/${video.choreoId}`

  const save = async () => {
    if (videoOne === null || musicOne === null) return
    await db.danceVideos.update(video.id, { trackId: track.id, musicOffsetSec: musicOne - videoOne })
    const first = await db.danceParts.where('videoId').equals(video.id).sortBy('order')
    nav(`/danse/repeter/${video.choreoId}?part=${encodeURIComponent(first[0]?.id ?? video.id)}`)
  }
  if (videoError || musicError) return <Screen title="Fichier introuvable" back={back} backLabel="Retour à la choré"><p className={s.empty}>{videoError ? 'La vidéo' : 'La musique'} n'est plus sur cet appareil.</p></Screen>

  return (
    <Screen title="Caler ma musique" subtitle="Trouve le même moment dans la vidéo et dans la chanson, par exemple le premier « 1 »." back={back} backLabel="Retour à la choré">
      {tracks.length > 1 && (
        <div className={s.actions} role="group" aria-label="Musique">
          {tracks.map((t) => <button key={t.id} type="button" className={[c.pick, c.wide, t.id === track.id ? c.pickOn : ''].join(' ')} aria-pressed={t.id === track.id} onClick={() => { setTrackId(t.id); setMusicOne(null) }}>{t.title}</button>)}
        </div>
      )}
      <div className={c.cols}>
        <Card title="1. Dans la vidéo">
          <div className={c.matchView}>{videoUrl && <video ref={(x) => { v.current = x }} src={videoUrl} playsInline preload="auto" aria-label="Vidéo du professeur" />}</div>
          <Marker mediaRef={v} otherRef={m} what="la vidéo" duration={video.durationSec} one={videoOne} onOne={setVideoOne} />
        </Card>
        <Card title="2. Dans la chanson">
          <div className={c.matchView}><Waveform peaks={track.peaks} className={c.matchWave} />{musicUrl && <audio key={track.id} ref={(x) => { m.current = x }} src={musicUrl} preload="auto" aria-label={track.title} />}</div>
          <Marker key={track.id} mediaRef={m} otherRef={v} what="la chanson" duration={track.durationSec} one={musicOne} onOne={setMusicOne} />
        </Card>
      </div>
      <div className={s.actions}>
        <Button variant="primary" disabled={videoOne === null || musicOne === null} onClick={() => void save()}><Check size={20} aria-hidden="true" />Écouter ensemble</Button>
        <p className={s.empty}>À l'écran suivant, tu pourras avancer ou reculer la musique d'un cheveu.</p>
      </div>
    </Screen>
  )
}

function Marker({ mediaRef, otherRef, what, duration, one, onOne }: { mediaRef: RefObject<HTMLMediaElement | null>; otherRef: RefObject<HTMLMediaElement | null>; what: string; duration: number; one: number | null; onOne: (t: number) => void }) {
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const raf = useRef(0)
  const follow = () => {
    const el = mediaRef.current
    if (!el) return
    setPos(el.currentTime)
    setPlaying(!el.paused)
    if (!el.paused) raf.current = window.setTimeout(follow, 80)
  }
  const toggle = () => {
    const el = mediaRef.current
    if (!el) return
    window.clearTimeout(raf.current)
    if (!el.paused) { el.pause(); follow(); return }
    otherRef.current?.pause()
    void el.play().then(follow, () => undefined)
  }
  const seek = (t: number) => {
    const el = mediaRef.current
    if (!el) return
    const to = Math.min(duration, Math.max(0, t))
    el.currentTime = to
    setPos(to)
  }
  const mark = () => { const el = mediaRef.current; if (el) onOne(el.currentTime) }
  const here = () => mediaRef.current?.currentTime ?? pos
  return (
    <>
      <input type="range" className={c.seek} min={0} max={duration} step={0.05} value={Math.min(pos, duration)} aria-label={`Position dans ${what}`} aria-valuetext={clock(pos)} onChange={(e) => seek(Number(e.target.value))} />
      <div className={c.times}><span>{clock(pos)}</span><span>{clock(duration)}</span></div>
      <div className={c.matchButtons} role="group" aria-label={`Lecture de ${what}`}>
        <Button onClick={() => seek(here() - 1)} aria-label={`Reculer ${what} d'une seconde`}><Rewind size={18} aria-hidden="true" />1 s</Button>
        <Button onClick={() => seek(here() - 0.1)} aria-label={`Reculer ${what} d'un dixième`}>−0,1</Button>
        <Button onClick={toggle} aria-label={`${playing ? 'Pause' : 'Lecture'}, ${what}`}>{playing ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}</Button>
        <Button onClick={() => seek(here() + 0.1)} aria-label={`Avancer ${what} d'un dixième`}>+0,1</Button>
        <Button onClick={() => seek(here() + 1)} aria-label={`Avancer ${what} d'une seconde`}>1 s<FastForward size={18} aria-hidden="true" /></Button>
      </div>
      <Button variant={one === null ? 'primary' : 'secondary'} onClick={mark}>{one === null ? 'Le 1 est ici' : `Le 1 est à ${clock(one)} · changer`}</Button>
    </>
  )
}
