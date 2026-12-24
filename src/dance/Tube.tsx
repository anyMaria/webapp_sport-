import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRightFromLine, ArrowRightToLine, ChevronLeft, FastForward, Pause, Play, Rewind, RotateCcw } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { formatTime } from '../import/segments'
import { useWakeLock } from '../player/useWakeLock'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { Renamable } from '../ui/NameField'
import { setAudioSession } from '../audio/beep'
import { createYTPlayer, fetchYouTubeInfo, parseYouTubeId, type YTPlayer } from '../video/youtube'
import { onPausePlayers, useDancing } from './clock'
import { Speeds } from './Speeds'
import { addTubeSong, crossed, isCropped, passageOf, setEdge, TUBE_NAME, updateTubeSong } from './tube'
import type { TubeSong } from './types'
import { WorkoutChip } from './Workout'
import s from '../app/app.module.css'
import f from '../screens/importScreen.module.css'
import v from '../video/video.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

const PLAYING = 1
const ENDED = 0
const TICK_MS = 100
/** Instant au dixième de seconde : « 1:05,4 ». */
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`

/** Coller le lien d'une chanson YouTube. */
export function AddTube() {
  const { choreoId = '' } = useParams()
  const nav = useNavigate()
  const [link, setLink] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const back = `/danse/${choreoId}`
  const add = async () => {
    const id = parseYouTubeId(link)
    if (!id) { setError("Ce lien n'est pas reconnu. Colle l'adresse d'une vidéo YouTube."); return }
    setBusy(true)
    const found = await fetchYouTubeInfo(id)
    const song = await addTubeSong(choreoId, id, found?.title ?? '')
    nav(`/danse/youtube/${choreoId}/${song.id}`, { replace: true })
  }
  return (
    <Screen title="Chanson YouTube" back={back} backLabel="Retour à la choré">
      <Card title="Coller un lien">
        <form className={c.list} onSubmit={(e) => { e.preventDefault(); void add() }}>
          <p className={s.empty}>La chanson se joue dans le lecteur YouTube, avec une connexion. Tu choisis le passage à répéter et la vitesse.</p>
          <label className={f.field}>Lien de la chanson
            <input value={link} inputMode="url" autoComplete="off" placeholder="https://youtu.be/…" onChange={(e) => { setLink(e.target.value); setError(null) }} />
          </label>
          {error && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{error}</p>}
          <div className={s.actions}><Button type="submit" variant="primary" disabled={busy || !link.trim()}>{busy ? 'Ouverture…' : 'Ouvrir la chanson'}</Button></div>
        </form>
      </Card>
    </Screen>
  )
}

export function TubePractice() {
  const { choreoId = '', songId = '' } = useParams()
  const data = useLiveQuery(async () => ({ song: (await db.choreos.get(choreoId))?.tubeSongs?.find((x) => x.id === songId) }), [choreoId, songId])
  if (!data) return null
  if (!data.song) return <Screen title="Chanson introuvable" back={`/danse/${choreoId}`} backLabel="Retour à la choré"><p className={s.empty}>Cette chanson n'est plus dans la choré.</p></Screen>
  return <Player key={data.song.id} choreoId={choreoId} song={data.song} />
}

/** Le lecteur YouTube reste entier, visible et jamais recouvert : toutes les commandes de l'app sont à côté. */
function Player({ choreoId, song }: { choreoId: string; song: TubeSong }) {
  const nav = useNavigate()
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  /** « Lecture » touché, mais rien ne part : Safari veut une première touche dans la vidéo. */
  const [stuck, setStuck] = useState(false)
  const [at, setAt] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loops, setLoops] = useState(0)
  const rate = song.rate ?? 1
  const passage = passageOf(song, duration)
  const latest = useRef({ passage, rate })
  useEffect(() => { latest.current = { passage, rate } })
  const asked = useRef(0)
  const { videoId } = song
  const save = (patch: Partial<TubeSong>) => void updateTubeSong(choreoId, song.id, patch)
  useWakeLock(playing)
  useDancing(choreoId, playing)

  useEffect(() => {
    if (!host.current) return
    let alive = true
    setAudioSession('video')
    createYTPlayer(host.current, videoId, latest.current.passage.startSec, { sound: true, onError: (m) => { if (alive) setError(m) } })
      .then((p) => {
        if (!alive) { p.destroy(); return }
        player.current = p
        p.setPlaybackRate(latest.current.rate)
        setReady(true)
      })
      .catch((e: Error) => { if (alive) setError(e.message) })
    return () => { alive = false; player.current?.destroy(); player.current = null }
  }, [videoId])

  useEffect(() => { if (ready) player.current?.setPlaybackRate(rate) }, [ready, rate])

  useEffect(() => {
    if (!ready) return
    let before = 0
    const id = window.setInterval(() => {
      const p = player.current
      if (!p) return
      const state = p.getPlayerState()
      const now = p.getCurrentTime() || 0
      const { passage: { startSec, endSec }, rate: r } = latest.current
      setDuration(p.getDuration() || 0)
      setAt(now)
      setPlaying(state === PLAYING)
      if (state === PLAYING) { asked.current = 0; setStuck(false) }
      else if (asked.current && performance.now() - asked.current > 2500) { asked.current = 0; setStuck(true) }
      // YouTube répond un peu en retard : on repart juste avant la fin.
      if ((state === PLAYING && crossed(before, now, endSec - 0.1, r)) || (state === ENDED && before > 0)) {
        p.seekTo(startSec, true)
        p.playVideo()
        setLoops((n) => n + 1)
        before = 0
      } else before = now
    }, TICK_MS)
    return () => window.clearInterval(id)
  }, [ready])

  const play = () => { asked.current = performance.now(); player.current?.playVideo() }
  const pause = () => { asked.current = 0; player.current?.pauseVideo() }
  const go = (t: number) => { player.current?.seekTo(Math.max(0, t), true); setAt(Math.max(0, t)) }
  const toggle = () => {
    if (playing) { pause(); return }
    if (at < passage.startSec - 0.3 || at >= passage.endSec - 0.2) go(passage.startSec)
    play()
  }
  useEffect(() => {
    const stop = () => { asked.current = 0; player.current?.pauseVideo() }
    const onHide = () => { if (document.visibilityState === 'hidden') stop() }
    document.addEventListener('visibilitychange', onHide)
    const off = onPausePlayers(stop)
    return () => { document.removeEventListener('visibilitychange', onHide); off() }
  }, [])

  const usable = ready && !error
  const known = usable && duration > 0
  const edge = (which: 'start' | 'end', t: number) => save(setEdge(song, which, t, duration))
  const here = () => player.current?.getCurrentTime() ?? at
  /** La lecture est déjà sur la fin qu'on vient de poser : on repart du début, pour entendre la boucle tout de suite. */
  const endHere = () => {
    const next = setEdge(song, 'end', here(), duration)
    save(next)
    if (playing) go(passageOf(next, duration).startSec)
  }
  const cropped = isCropped(song)
  const step = (which: 'start' | 'end') => {
    const t = which === 'start' ? passage.startSec : passage.endSec
    const name = which === 'start' ? 'Début' : 'Fin'
    return (
      <div className={c.line}>
        <span>{name} · {clock(t)}</span>
        <span className={c.nudge}>
          {[-0.5, 0.5].map((d) => <button key={d} type="button" className={c.pick} aria-label={`${name} une demi-seconde ${d < 0 ? 'plus tôt' : 'plus tard'}`} onClick={() => edge(which, t + d)}>{d < 0 ? '−' : '+'}0,5 s</button>)}
        </span>
      </div>
    )
  }

  return (
    <main className={c.practice}>
      <div className={[c.stage, c.tubeStage].join(' ')}>{error ? <div className={v.ytError} role="alert">{error}</div> : <div ref={host} className={v.yt} />}</div>
      <div className={c.panel}>
        <div className={c.panelHead}>
          <IconButton label="Retour à la choré" onClick={() => nav(`/danse/${choreoId}`)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <span style={{ marginLeft: 'auto' }}><WorkoutChip choreoId={choreoId} /></span>
          <div style={{ flex: '1 1 100%' }}><Renamable name={song.title} label="Nom de la chanson" onSave={(title) => save({ title: title || TUBE_NAME })} /><p className={s.sub}>{formatTime(at)}{known ? ` sur ${formatTime(duration)}` : ''} · {loops} boucle{loops > 1 ? 's' : ''}</p></div>
        </div>
        <div className={c.transport} role="group" aria-label="Lecture">
          <IconButton label="Revenir au début du passage" disabled={!usable} onClick={() => { go(passage.startSec); play() }}><RotateCcw size={22} aria-hidden="true" /></IconButton>
          <IconButton label="Reculer de 5 secondes" disabled={!usable} onClick={() => go(at - 5)}><Rewind size={22} aria-hidden="true" /></IconButton>
          <button type="button" className={c.play} disabled={!usable} aria-label={playing ? 'Pause' : 'Lecture'} onClick={toggle}>{playing ? <Pause size={34} aria-hidden="true" /> : <Play size={34} aria-hidden="true" />}</button>
          <IconButton label="Avancer de 5 secondes" disabled={!usable} onClick={() => go(known ? Math.min(duration - 1, at + 5) : at + 5)}><FastForward size={22} aria-hidden="true" /></IconButton>
        </div>
        {!ready && !error && <p role="status" className={s.msg}>Le lecteur YouTube s'ouvre…</p>}
        {stuck && <p role="status" className={s.msg}>Touche une fois la vidéo elle-même pour la lancer. Ensuite, les boutons d'ici suffisent.</p>}
        <div className={c.group} role="group" aria-label="Passage à répéter">
          <span className={ui.label}>Passage à répéter</span>
          <div className={c.two}>
            <Button variant="primary" className={c.crop} disabled={!known} onClick={() => edge('start', here())}><ArrowRightFromLine size={22} aria-hidden="true" />Commence ici</Button>
            <Button variant="primary" className={c.crop} disabled={!known} onClick={endHere}><ArrowRightToLine size={22} aria-hidden="true" />Finit ici</Button>
          </div>
          {!cropped && <span className={ui.hint}>Pour l'instant, toute la chanson se répète.</span>}
          {cropped && known && <>{step('start')}{step('end')}<Button onClick={() => save({ startSec: undefined, endSec: undefined })}>Reprendre toute la chanson</Button></>}
        </div>
        <Speeds rate={rate} onRate={(r) => save({ rate: r })} />
      </div>
    </main>
  )
}
