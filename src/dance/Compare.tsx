import { useEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, ChevronLeft, Columns2, Flag, Layers2, Maximize2, Music, Scan, Pause, Play, RotateCcw, Star, Trash2, TrianglesCenterlineDashedVertical, Volume2, VolumeX } from 'lucide-react'
import { Screen } from '../app/Screen'
import { setAudioSession, unlockAudio } from '../audio/beep'
import { db } from '../data/db'
import { formatTime } from '../import/segments'
import { useWakeLock } from '../player/useWakeLock'
import { Button, IconButton } from '../ui/Button'
import { MissingFile, useEverywhere } from '../sync/FileState'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { onPausePlayers, useDancing } from './clock'
import { Follower } from './follow'
import { FullBar, useFull } from './Full'
import { initPractice, practice, type PracticePart } from './practice'
import { PracticeVideo } from './PracticeVideo'
import { addMark, deleteTake, MARK_KINDS, MARK_LABEL, setMarkState, takeName, type MarkKind } from './takes'
import { rangeOfTake, takeOfRef } from './time'
import type { DancePart, DanceVideo, Mark, Take, Track } from './types'
import { useMusic } from './useMusic'
import { WorkoutChip } from './Workout'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'

const SPEEDS = [0.25, 0.5, 0.75, 1]
const STEPS = [-0.2, -0.05, 0.05, 0.2]
const fmt = (n: number) => String(Math.abs(n)).replace('.', ',')

export function Compare() {
  const { takeId = '' } = useParams()
  const data = useLiveQuery(async () => {
    const take = await db.takes.get(takeId)
    if (!take) return { take }
    const [video, parts, marks, tracks] = await Promise.all([
      db.danceVideos.get(take.videoId),
      db.danceParts.where('videoId').equals(take.videoId).toArray(),
      db.marks.where('videoId').equals(take.videoId).sortBy('refSec'),
      db.tracks.filter((t) => t.choreoId === take.choreoId).toArray(),
    ])
    return { take, video, parts, marks, tracks }
  }, [takeId])
  if (!data) return null
  if (!data.take || !data.video) return <Screen title="Prise introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette prise n'est plus sur cet appareil.</p></Screen>
  return <Duo key={takeId} take={data.take} video={data.video} parts={data.parts!} marks={data.marks!} tracks={data.tracks!} />
}

/** La prise suit le professeur : même geste, même instant, quelle que soit la vitesse choisie. */
function useTakeFollow({ mineRef, teacher, url, take, playing, rate }: { mineRef: RefObject<HTMLVideoElement | null>; teacher: () => number; url: string | null; take: Take; playing: boolean; rate: number }) {
  const latest = useRef({ teacher, take })
  useEffect(() => { latest.current = { teacher, take } })
  useEffect(() => {
    const v = mineRef.current
    if (!v || !url) return
    const base = rate / take.rate
    let lag = 0.12
    let jumpAt: number | null = null
    const follower = new Follower()
    v.defaultPlaybackRate = base
    v.playbackRate = base
    const id = window.setInterval(() => {
      const { teacher: at, take: t } = latest.current
      if (v.seeking || v.readyState < 1) return
      if (jumpAt !== null) { lag = 0.5 * lag + 0.5 * Math.min(0.6, (performance.now() - jumpAt) / 1000); jumpAt = null }
      const goal = takeOfRef(t, at())
      const target = Math.min(t.durationSec - 0.05, Math.max(0, goal))
      const outside = Math.abs(goal - target) > 0.05
      if (!playing || outside) {
        if (!v.paused) v.pause()
        if (Math.abs(v.currentTime - target) > 0.03) v.currentTime = target
        return
      }
      const fix = follower.step((v.currentTime - target) / base, base)
      if (fix.kind === 'jump') { jumpAt = performance.now(); v.currentTime = target + lag * base }
      else if (Math.abs(v.playbackRate - fix.rate) > 0.005) v.playbackRate = fix.rate
      if (v.paused) void v.play().catch(() => undefined)
    }, 100)
    return () => { window.clearInterval(id); v.pause() }
  }, [mineRef, url, playing, rate, take.rate])
}

function Duo({ take, video, parts, marks, tracks }: { take: Take; video: DanceVideo; parts: DancePart[]; marks: Mark[]; tracks: Track[] }) {
  const nav = useNavigate()
  const back = `/danse/${take.choreoId}`
  const name = takeName(take, parts)
  // Le passage reste celui du départ : recaler la prise ne doit pas relancer la lecture.
  const [range] = useState(() => rangeOfTake(take, video.durationSec))
  const [st, send] = useReducer(practice, undefined, () => {
    const part: PracticePart = { id: take.id, videoId: video.id, name, ...range }
    return { ...initPractice([part]), rate: SPEEDS.includes(take.rate) ? take.rate : 1, gapSec: 0 }
  })
  const ranges = useMemo(() => [range], [range])
  const [over, setOver] = useState(false)
  const [blend, setBlend] = useState(0.5)
  const everywhere = useEverywhere()
  const [flip, setFlip] = useState(true)
  const [offset, setOffset] = useState(0)
  const [marking, setMarking] = useState(false)
  const [kind, setKind] = useState<MarkKind>('arms')
  const [note, setNote] = useState('')
  const [dropping, setDropping] = useState(false)
  const teacherEl = useRef<HTMLVideoElement>(null)
  const mineEl = useRef<HTMLVideoElement>(null)
  const cursor = useRef(0)

  const track: Track | undefined = video.musicOffsetSec === undefined ? undefined : tracks.find((t) => t.id === video.trackId)
  const [wanted, setWanted] = useState<'video' | 'music' | 'off'>('music')
  const sound = wanted === 'music' && !track ? 'video' : wanted
  const withMusic = sound === 'music'
  const shift = video.musicOffsetSec ?? 0
  const musicRanges = useMemo(() => [{ startSec: range.startSec + shift, endSec: range.endSec + shift }], [range, shift])
  const music = useMusic({ path: withMusic ? track?.opfsPath : undefined, ranges: musicRanges, st, onLoopEnd: () => send({ type: 'LOOP_END' }) })
  const { url, error } = useOpfsUrl(video.opfsPath)
  const mine = useOpfsUrl(take.opfsPath)
  const ready = !!url && !!mine.url && (!withMusic || music.ready)
  const playing = st.status === 'playing'
  useWakeLock(playing)
  useDancing(take.choreoId, playing)
  // On regarde d'abord : la comparaison s'ouvre en grand, les réglages sont derrière « Voir les réglages ».
  const [full, setFull] = useFull(true)
  const [whole, setWhole] = useState(false)

  const musicOffset = music.offset
  const teacherAt = () => (withMusic && playing ? range.startSec + musicOffset() : teacherEl.current?.currentTime ?? range.startSec)
  useTakeFollow({ mineRef: mineEl, teacher: teacherAt, url: mine.url, take, playing, rate: st.rate })

  const atRef = useRef(teacherAt)
  useEffect(() => { atRef.current = teacherAt })
  const total = range.endSec - range.startSec
  useEffect(() => {
    const id = window.setInterval(() => { if (!teacherEl.current?.seeking) setOffset(Math.min(total, Math.max(0, atRef.current() - range.startSec))) }, 100)
    return () => window.clearInterval(id)
  }, [range, total])
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') send({ type: 'PAUSE' }) }
    document.addEventListener('visibilitychange', onHide)
    const off = onPausePlayers(() => send({ type: 'PAUSE' }))
    return () => { document.removeEventListener('visibilitychange', onHide); off() }
  }, [])

  const unlock = () => {
    setAudioSession(sound === 'off' ? 'music' : 'video')
    void unlockAudio()
    music.unlock()
    for (const v of [teacherEl.current, mineEl.current]) if (v?.paused) { void v.play().catch(() => undefined); v.pause() }
  }
  const toggle = () => {
    if (!ready) return
    if (playing) { send({ type: 'PAUSE' }); return }
    unlock()
    setMarking(false)
    send({ type: st.status === 'paused' ? 'RESUME' : 'START' })
  }
  const seekTo = (o: number) => {
    if (teacherEl.current) teacherEl.current.currentTime = range.startSec + o
    if (withMusic) music.seek(o)
    setOffset(o)
  }
  const startMark = () => { send({ type: 'PAUSE' }); setNote(''); setMarking(true) }
  const saveMark = async () => {
    await addMark(take, range.startSec + offset, kind, note)
    setMarking(false)
  }

  if (error || mine.error) return <MissingFile path={mine.error ? take.opfsPath : video.opfsPath} title="Vidéo introuvable" back={back} backLabel="Retour à la choré">{mine.error ? "Le fichier de cette prise n'est plus sur cet appareil." : "Le fichier de la vidéo du professeur n'est plus sur cet appareil."}</MissingFile>

  const shown = marks.filter((m) => m.refSec >= range.startSec - 0.5 && m.refSec <= range.endSec + 0.5 && (m.state === 'open' || m.takeId === take.id))
  const pick = (on: boolean) => [c.pick, on ? c.pickOn : ''].join(' ')

  const speeds = (
    <div className={c.group} role="group" aria-label="Vitesse">
      <span className={ui.label}>Vitesse</span>
      <div className={c.four}>{SPEEDS.map((r) => <button key={r} type="button" className={pick(st.rate === r)} aria-pressed={st.rate === r} onClick={() => send({ type: 'SET_RATE', rate: r })}>{fmt(r)}x</button>)}</div>
    </div>
  )
  const markForm = (
    <div className={c.box} role="group" aria-label="Marquer une erreur">
      <strong style={{ paddingTop: 8 }}>Erreur à {formatTime(range.startSec + offset)}</strong>
      <div className={c.two}>{MARK_KINDS.map((k) => <button key={k} type="button" className={pick(kind === k)} aria-pressed={kind === k} onClick={() => setKind(k)}>{MARK_LABEL[k]}</button>)}</div>
      <label className={c.noteField}>Note (facultatif)<input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>
      <div className={[s.actions, c.boxBody].join(' ')} style={{ flexDirection: 'row' }}>
        <Button variant="primary" onClick={() => void saveMark()}>Enregistrer</Button>
        <Button onClick={() => setMarking(false)}>Annuler</Button>
      </div>
    </div>
  )

  return (
    <main className={[c.practice, full ? c.full : ''].join(' ')}>
      <div className={[c.stage, over ? c.over : c.side].join(' ')}>
        <div className={c.half}>
          <PracticeVideo videoRef={teacherEl} cursorRef={cursor} url={url} ranges={ranges} run={st.run} playing={playing} rate={st.rate} muted={sound !== 'video'} mirrored={video.mirrored} fill={!whole && video.width > video.height} follow={withMusic ? music.position : undefined} onLoopEnd={() => send({ type: 'LOOP_END' })} onStopped={() => send({ type: 'PAUSE' })} />
          <span className={c.who}>Prof</span>
        </div>
        <div className={c.half} style={over ? { opacity: blend } : undefined}>
          <video ref={mineEl} className={[flip ? c.mirrored : '', whole ? '' : c.vert].join(' ')} src={mine.url ?? undefined} muted playsInline preload="auto" disablePictureInPicture aria-label={flip ? 'Ma prise, en miroir' : 'Ma prise'} />
          <span className={[c.who, c.whoMe].join(' ')}>Moi</span>
        </div>
        {full && (
          <FullBar playing={playing} ready={ready} offset={offset} total={total} rates={SPEEDS} rate={st.rate} onToggle={toggle} onSeek={seekTo} onRate={(rate) => send({ type: 'SET_RATE', rate })} onExit={() => setFull(false)} exitLabel="Voir les réglages" above={marking && markForm}>
            {!marking && <Button variant="primary" onClick={startMark}><Flag size={20} aria-hidden="true" />Erreur</Button>}
          </FullBar>
        )}
      </div>

      <div className={c.panel}>
        <div className={c.panelHead}>
          <IconButton label="Retour à la choré" onClick={() => nav(back)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <div style={{ flex: 1, minWidth: 96 }}><h1>{name}</h1><p className={s.sub}>Filmée à {fmt(take.rate)}x · {formatTime(take.durationSec)}</p></div>
          <WorkoutChip choreoId={take.choreoId} />
          <IconButton label={take.favorite ? 'Retirer des favorites' : 'Garder en favorite'} aria-pressed={take.favorite} onClick={() => void db.takes.update(take.id, { favorite: !take.favorite })}><Star size={22} fill={take.favorite ? 'currentColor' : 'none'} aria-hidden="true" /></IconButton>
        </div>

        <div>
          <div className={c.markLane}>
            {shown.map((m) => (
              <span key={m.id} className={[c.markDot, m.state === 'fixed' ? c.markFixed : ''].join(' ')} style={{ left: `${Math.min(100, Math.max(0, ((m.refSec - range.startSec) / total) * 100))}%` }} />
            ))}
          </div>
          <input type="range" className={c.seek} min={0} max={total} step={0.05} value={Math.min(offset, total)} aria-label="Position dans le passage" aria-valuetext={formatTime(offset)} onChange={(e) => seekTo(Number(e.target.value))} />
          <div className={c.times}><span>{formatTime(offset)}</span><span>{formatTime(total)}</span></div>
        </div>

        <div className={c.transport} role="group" aria-label="Lecture">
          <IconButton label="Recommencer" onClick={() => { if (!playing) unlock(); send({ type: 'RESTART' }) }}><RotateCcw size={22} aria-hidden="true" /></IconButton>
          <button type="button" className={c.play} disabled={!ready} aria-label={playing ? 'Pause' : 'Lecture'} onClick={toggle}>{playing ? <Pause size={34} aria-hidden="true" /> : <Play size={34} aria-hidden="true" />}</button>
        </div>
        {speeds}
        <Button onClick={() => setFull(true)}><Maximize2 size={20} aria-hidden="true" />Plein écran</Button>
        {withMusic && !music.ready && <p role={music.error ? 'alert' : 'status'} className={[s.msg, music.error ? s.msgErr : ''].join(' ')}>{music.error ?? 'Préparation de la musique…'}</p>}

        {marking ? markForm : <Button variant="primary" onClick={startMark}><Flag size={20} aria-hidden="true" />Marquer une erreur</Button>}

        {shown.length > 0 && (
          <div className={c.group} role="group" aria-label="Erreurs marquées">
            <span className={ui.label}>Erreurs marquées</span>
            {shown.map((m) => (
              <div key={m.id} className={c.markRow}>
                <button type="button" className={c.markGo} onClick={() => { send({ type: 'PAUSE' }); seekTo(Math.min(total, Math.max(0, m.refSec - range.startSec))) }}>
                  <strong>{MARK_LABEL[m.kind]}{m.state === 'fixed' ? ' · réussi' : ''}</strong>
                  <span className={c.meta}>{formatTime(m.refSec)}{m.note ? ` · ${m.note}` : ''}</span>
                </button>
                {m.state === 'open' && <Button onClick={() => nav(`/danse/repeter/${take.choreoId}?mark=${m.id}`)}>Retravailler</Button>}
                {m.state === 'fixed' && <Button onClick={() => void setMarkState(m.id, 'open')}>Rouvrir</Button>}
                <IconButton label={`Supprimer l'erreur ${MARK_LABEL[m.kind]} à ${formatTime(m.refSec)}`} onClick={() => void db.marks.delete(m.id)}><Trash2 size={18} aria-hidden="true" /></IconButton>
              </div>
            ))}
          </div>
        )}

        <div className={c.group} role="group" aria-label="Affichage">
          <span className={ui.label}>Affichage</span>
          <div className={c.two}>
            <button type="button" className={pick(!over)} aria-pressed={!over} onClick={() => setOver(false)}><Columns2 size={20} aria-hidden="true" />Côte à côte</button>
            <button type="button" className={pick(over)} aria-pressed={over} onClick={() => setOver(true)}><Layers2 size={20} aria-hidden="true" />Superposées</button>
            <button type="button" className={pick(video.mirrored)} aria-pressed={video.mirrored} onClick={() => void db.danceVideos.update(video.id, { mirrored: !video.mirrored })}><TrianglesCenterlineDashedVertical size={20} aria-hidden="true" />Prof</button>
            <button type="button" className={pick(flip)} aria-pressed={flip} onClick={() => setFlip(!flip)}><TrianglesCenterlineDashedVertical size={20} aria-hidden="true" />Moi</button>
          </div>
          <button type="button" className={pick(whole)} aria-pressed={whole} onClick={() => setWhole(!whole)}><Scan size={20} aria-hidden="true" />Voir l'image entière</button>
          {over && <label className={c.line}><span>Prof</span><input type="range" className={c.seek} min={0} max={1} step={0.05} value={blend} aria-label="Transparence entre le prof et moi" onChange={(e) => setBlend(Number(e.target.value))} /><span>Moi</span></label>}
        </div>

        <div className={c.group} role="group" aria-label="Son">
          <span className={ui.label}>Son</span>
          <div className={track ? c.three : c.two}>
            <button type="button" className={pick(sound === 'video')} aria-pressed={sound === 'video'} onClick={() => { setAudioSession('video'); setWanted('video') }}><Volume2 size={20} aria-hidden="true" />Vidéo</button>
            {track && <button type="button" className={pick(withMusic)} aria-pressed={withMusic} onClick={() => { setAudioSession('video'); music.unlock(); setWanted('music') }}><Music size={20} aria-hidden="true" />Musique</button>}
            <button type="button" className={pick(sound === 'off')} aria-pressed={sound === 'off'} onClick={() => { setAudioSession('music'); setWanted('off') }}><VolumeX size={20} aria-hidden="true" />Muet</button>
          </div>
        </div>

        <div className={c.group} role="group" aria-label="Décaler ma prise">
          <span className={ui.label}>Décaler ma prise</span>
          <span className={ui.hint}>Si tu bouges après le prof alors que tu étais dans le temps, touche −.</span>
          <div className={c.four}>
            {STEPS.map((d) => <button key={d} type="button" className={c.pick} aria-label={`Ma prise ${fmt(d)} seconde plus ${d < 0 ? 'tôt' : 'tard'}`} onClick={() => void db.takes.update(take.id, { delaySec: Math.round((take.delaySec - d) * 1000) / 1000 })}>{d < 0 ? '−' : '+'}{fmt(d)} s</button>)}
          </div>
        </div>

        <div className={s.actions}>
          <Button onClick={() => nav(`/danse/filmer/${take.choreoId}?part=${encodeURIComponent(take.partIds.length === 1 ? take.partIds[0]! : video.id)}`)}><Camera size={20} aria-hidden="true" />Me refilmer</Button>
          {!dropping && <Button variant="danger" onClick={() => setDropping(true)}><Trash2 size={18} aria-hidden="true" />Supprimer</Button>}
        </div>
        {dropping && (
          <div role="alertdialog" aria-label="Supprimer la prise" className={c.list}>
            <p className={s.msg}>Supprimer cette prise ? Les erreurs marquées restent dans « À retravailler ».{everywhere}</p>
            <div className={s.actions}>
              <Button variant="danger" onClick={() => { nav(back, { replace: true }); void deleteTake(take.id) }}>Supprimer</Button>
              <Button onClick={() => setDropping(false)}>Annuler</Button>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
