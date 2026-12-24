import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Check, ChevronLeft, EyeOff, Maximize2, Music, TrianglesCenterlineDashedVertical, Pause, Play, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { Screen } from '../app/Screen'
import { playBeep, setAudioSession, unlockAudio } from '../audio/beep'
import { db, loadSettings } from '../data/db'
import { fillGaps, formatTime, keptSegments, wholeVideo, type Segment } from '../import/segments'
import { useWakeLock } from '../player/useWakeLock'
import { Button, IconButton } from '../ui/Button'
import { Stepper } from '../ui/Stepper'
import { Switch } from '../ui/Switch'
import { More } from '../ui/More'
import { MissingFile } from '../sync/FileState'
import { useOpfsUrl } from '../video/useOpfsUrl'
import { Waveform } from '../import/Waveform'
import { CountsBox, useCounts } from './Counts'
import { clipsOf, markPassed, partsOnTrack, saveTrackCuts, sortParts } from './data'
import { cropAt, keptRange } from './crop'
import type { Edge } from './Trim'
import { onPausePlayers, useDancing } from './clock'
import { FullBar, useFull } from './Full'
import { MusicDeck } from './MusicDeck'
import { WorkoutChip } from './Workout'
import { PracticeVideo } from './PracticeVideo'
import { activeParts, canNext, canPrev, canStep, fromOffset, GAPS, initPractice, loopsToClimb, practice, rangesOf, toOffset, totalSec, type PracticePart, type Range } from './practice'
import { OTHER_SPEEDS, rateText, SPEEDS, Speeds } from './Speeds'
import { songName } from './names'
import { MARK_LABEL, setMarkState } from './takes'
import { rangeOfMark } from './time'
import { shiftBeat } from './tempo'
import type { DanceVideo, Mark, Track } from './types'
import { useMusic } from './useMusic'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './dance.module.css'
import k from './deck.module.css'

const fmt = (n: number) => String(n).replace('.', ',')
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

export function Practice() {
  const { choreoId = '' } = useParams()
  const [params] = useSearchParams()
  const markId = params.get('mark')
  const data = useLiveQuery(async () => {
    const [choreo, videos, parts, tracks, settings] = await Promise.all([
      db.choreos.get(choreoId),
      db.danceVideos.where('choreoId').equals(choreoId).toArray(),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
      db.tracks.filter((t) => t.choreoId === choreoId).toArray(),
      loadSettings(),
    ])
    // Une vidéo pas encore découpée se répète en entier.
    const whole = videos.filter((v) => !parts.some((p) => p.videoId === v.id)).map((v) => ({ id: v.id, choreoId, videoId: v.id, name: 'Vidéo entière', order: 0, startSec: 0, endSec: v.durationSec, level: 'new' as const }))
    const mark = markId ? await db.marks.get(markId) : undefined
    const markVideo = videos.find((v) => v.id === mark?.videoId)
    return {
      choreo, videos, tracks, volume: settings.beepVolume, mark: markVideo && mark,
      // Une erreur à retravailler : 3 s avant, 3 s après, et rien d'autre.
      parts: mark && markVideo ? [{ id: mark.id, videoId: mark.videoId, name: `${MARK_LABEL[mark.kind]} · ${formatTime(mark.refSec)}`, ...rangeOfMark(mark.refSec, markVideo.durationSec) }] : sortParts([...parts, ...whole], videos),
    }
  }, [choreoId, markId])
  if (!data) return null
  if (!data.choreo || !data.parts.length)
    return <Screen title="Rien à répéter" back={data.choreo ? `/danse/${choreoId}` : '/danse'} backLabel="Retour"><p className={s.empty}>Ajoute d'abord une vidéo à cette choré.</p></Screen>
  return <Player key={`${choreoId} ${data.mark?.id ?? ''}`} mark={data.mark} choreoId={choreoId} videos={data.videos} tracks={data.tracks} parts={data.parts} partId={params.get('part')} volume={data.volume} />
}

/** Musique seule : répéter une ou plusieurs parties de la chanson, sans image. */
export function Listen() {
  const { trackId = '' } = useParams()
  const [wanted, setCuts] = useState<Cuts | null>(null)
  /** Coupes faites dans le lecteur : montrées tout de suite, enregistrées en même temps. */
  const [made, setMade] = useState<{ trackId: string; segs: Segment[] } | null>(null)
  const data = useLiveQuery(async () => {
    const [track, clips, settings] = await Promise.all([db.tracks.get(trackId), db.musicClips.where('trackId').equals(trackId).toArray(), loadSettings()])
    if (!track) return { track, songs: [], coverId: undefined, matched: undefined, fromVideo: [], own: [], cut: false, volume: 0 }
    const [videos, parts, songs] = await Promise.all([db.danceVideos.where('choreoId').equals(track.choreoId).sortBy('createdAt'), db.danceParts.where('choreoId').equals(track.choreoId).toArray(), db.tracks.filter((t) => t.choreoId === track.choreoId).sortBy('createdAt')])
    return { track, songs, coverId: (videos.find((v) => v.trackId === trackId && v.thumbId) ?? videos.find((v) => v.thumbId))?.thumbId, matched: videos.find((v) => v.trackId === trackId && v.musicOffsetSec !== undefined && v.beat), fromVideo: partsOnTrack(track, videos, parts), own: clipsOf(track, clips).map((x) => ({ ...x, videoId: trackId })), cut: clips.length > 1 || clips.some((x) => x.endSec - x.startSec < track.durationSec - 1), volume: settings.beepVolume }
  }, [trackId])
  if (!data) return null
  if (!data.track) return <Screen title="Musique introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette musique n'est plus sur cet appareil.</p></Screen>
  const { track } = data
  const segs = made?.trackId === trackId ? made.segs : track.draftSegs?.length ? fillGaps(track.draftSegs, track.durationSec) : wholeVideo(track.durationSec, 'Partie 1')
  const own = made?.trackId === trackId ? keptSegments(segs).map((x) => ({ id: x.id, name: x.name, startSec: x.startSec, endSec: x.endSec, videoId: trackId })) : data.own
  const kept = keptRange(segs) ?? { startSec: 0, endSec: track.durationSec }
  const cut = data.cut || own.length > 1 || kept.startSec > 0 || kept.endSec < track.durationSec - 1
  // Chanson calée sur une vidéo découpée : les mêmes parties servent, sauf si elle a ses propres coupes.
  const cuts: Cuts = data.fromVideo.length ? wanted ?? (cut ? 'music' : 'video') : 'music'
  const store = (next: Segment[]) => { setMade({ trackId, segs: next }); setCuts('music'); void saveTrackCuts(track, next) }
  const trim: TrimProps = {
    kept,
    crop: (edge, t) => store(cropAt(segs, edge, t, track.durationSec)),
    whole: () => store(cropAt(cropAt(segs, 'start', 0, track.durationSec), 'end', track.durationSec, track.durationSec)),
  }
  return (
    <Player
      key={trackId} trim={trim} choreoId={track.choreoId} videos={NO_VIDEO} tracks={data.songs} coverId={data.coverId} parts={cuts === 'video' ? data.fromVideo : own} partId={null} volume={data.volume} only={track} matched={data.matched}
      cuts={data.fromVideo.length && cut ? { value: cuts, onChange: setCuts } : undefined}
    />
  )
}

type Cuts = 'video' | 'music'
interface CutsChoice { value: Cuts; onChange: (c: Cuts) => void }
interface TrimProps { kept: Range; crop: (edge: Edge, t: number) => void; whole: () => void }
type Sound = 'video' | 'music' | 'off'
const NO_VIDEO: DanceVideo[] = []

function Player({ choreoId, videos, tracks, parts, partId, volume, only, cuts, mark, matched, coverId, trim }: { choreoId: string; videos: DanceVideo[]; tracks: Track[]; parts: PracticePart[]; partId: string | null; volume: number; only?: Track; cuts?: CutsChoice; mark?: Mark; matched?: DanceVideo; coverId?: string; trim?: TrimProps }) {
  const nav = useNavigate()
  const [st, send] = useReducer(practice, undefined, () => { const init = initPractice(parts, partId, only ? 'music' : 'video'); return mark ? { ...init, rate: 0.5 } : init })
  // Musique seule : le passage se recoupe pendant l'écoute.
  useEffect(() => { if (only) send({ type: 'SET_PARTS', parts }) }, [only, parts])
  const [wanted, setWanted] = useState<Sound>('music')
  const [hidden, setHidden] = useState(false)
  const [counting, setCounting] = useState(true)
  const [click, setClick] = useState(false)
  const [left, setLeft] = useState(0)
  const [offset, setOffset] = useState(0)
  const videoEl = useRef<HTMLVideoElement>(null)
  const cursor = useRef(0)

  const part = st.parts[st.index]!
  const video = videos.find((v) => v.id === part.videoId)
  const mirrored = video?.mirrored ?? false
  const { url, error } = useOpfsUrl(video?.opfsPath)
  const { parts: allParts, chain, index, picked } = st
  const ranges = useMemo(() => rangesOf({ parts: allParts, chain, index, picked }), [allParts, chain, index, picked])
  // Sa musique, si elle est calée sur cette vidéo. Sinon, le son de la vidéo.
  const shift = only ? 0 : video?.musicOffsetSec
  const track = only ?? (shift === undefined ? undefined : tracks.find((t) => t.id === video?.trackId))
  const sound: Sound = only || (wanted === 'music' && track) ? 'music' : wanted === 'music' ? 'video' : wanted
  const withMusic = sound === 'music'
  const musicRanges = useMemo(() => ranges.map((r) => ({ startSec: r.startSec + (shift ?? 0), endSec: r.endSec + (shift ?? 0) })), [ranges, shift])
  const music = useMusic({ path: withMusic ? track?.opfsPath : undefined, ranges: musicRanges, st, onLoopEnd: () => send({ type: 'LOOP_END' }) })
  const noImage = !!only || (hidden && withMusic)
  const ready = (only || !!url) && (!withMusic || music.ready)
  const total = totalSec(ranges)
  const busy = st.status === 'playing' || st.status === 'gap'
  useWakeLock(busy)

  useDancing(choreoId, busy)
  const [full, setFull] = useFull()

  /** Où on en est, dans le temps de la vidéo (ou de la chanson en musique seule). */
  const now = () => (withMusic ? fromOffset(ranges, music.offset()).t : videoEl.current?.currentTime ?? 0)
  const beat = useMemo(() => (only ? matched?.beat && shiftBeat(matched.beat, matched.musicOffsetSec ?? 0) : video?.beat), [only, matched, video?.beat])
  const count = useCounts({ beat: counting ? beat : undefined, at: now, end: () => ranges.find((r) => now() < r.endSec)?.endSec ?? 0, rate: st.rate, playing: st.status === 'playing', click, volume })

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
  const musicOffset = music.offset
  useEffect(() => {
    const id = window.setInterval(() => {
      const v = videoEl.current
      if (withMusic) setOffset(musicOffset())
      else if (v && !v.seeking) setOffset(toOffset(ranges, v.currentTime))
    }, 100)
    return () => window.clearInterval(id)
  }, [ranges, withMusic, musicOffset])

  // L'app passe en arrière-plan : pause.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') send({ type: 'PAUSE' }) }
    document.addEventListener('visibilitychange', onHide)
    const off = onPausePlayers(() => send({ type: 'PAUSE' }))
    return () => { document.removeEventListener('visibilitychange', onHide); off() }
  }, [])

  /** À appeler dans la touche : Safari n'autorise le son (vidéo et bips) qu'à ce moment-là, pas après un décompte. */
  const unlock = () => {
    setAudioSession(sound === 'off' ? 'music' : 'video')
    void unlockAudio()
    music.unlock()
    const v = videoEl.current
    if (v && v.paused) { void v.play().catch(() => undefined); v.pause() }
  }
  const toggle = () => {
    if (!ready) return
    if (busy) { send({ type: 'PAUSE' }); return }
    unlock()
    if (status === 'ready') void db.choreos.update(choreoId, { lastPracticedAt: new Date().toISOString() })
    send({ type: status === 'paused' ? 'RESUME' : 'START' })
  }
  const restart = () => { if (!busy) unlock(); send({ type: 'RESTART' }) }
  const toggleMirror = () => { if (video) void db.danceVideos.update(video.id, { mirrored: !mirrored }) }
  const chooseSound = (next: Sound) => { setAudioSession(next === 'off' ? 'music' : 'video'); music.unlock(); setWanted(next) }
  const nudge = (d: number) => { if (video && shift !== undefined) void db.danceVideos.update(video.id, { musicOffsetSec: Math.round((shift + d) * 1000) / 1000 }) }
  const seekTo = (o: number) => {
    const { index: i, t } = fromOffset(ranges, o)
    cursor.current = i
    if (videoEl.current) videoEl.current.currentTime = t
    if (withMusic) music.seek(o)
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

  if (error) return <MissingFile path={video?.opfsPath} title="Vidéo introuvable" back={`/danse/${choreoId}`} backLabel="Retour à la choré">Le fichier de cette vidéo n'est plus sur cet appareil. Supprime la vidéo de la choré, puis ajoute-la de nouveau.</MissingFile>

  const playingParts = activeParts(st)
  const title = only ? (playingParts.length === st.parts.length && playingParts.length > 1 ? 'Toutes les parties' : playingParts.map((p) => p.name).join(' + ')) : playingParts.length > 1 ? `${playingParts[0]!.name} à ${part.name}` : part.name
  const climbLeft = loopsToClimb(st)
  /** Une vraie partie, qu'on peut marquer réussie : pas une vidéo entière ni une erreur à reprendre. */
  const cuttable = !mark && part.id !== part.videoId
  const best = parts.find((p) => p.id === part.id)?.bestRate
  const pick = (on: boolean) => [c.pick, on ? c.pickOn : ''].join(' ')
  const setClimb = (climb: Partial<typeof st.climb>) => send({ type: 'SET_CLIMB', on: true, climb })

  const loopSettings = (
    <>
      <Speeds label="Autres vitesses" rates={OTHER_SPEEDS} rate={st.rate} onRate={(rate) => send({ type: 'SET_RATE', rate })} />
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
    </>
  )
  if (only && track && trim) {
    const at = fromOffset(ranges, offset).t
    const { kept } = trim
    const whole = kept.startSec === 0 && kept.endSec >= track.durationSec - 0.05
    const everything = playingParts.length === st.parts.length && cuts?.value !== 'video'
    return (
      <MusicDeck
        track={track} songs={tracks} coverId={coverId} choreoId={choreoId} title={!everything ? title : whole ? 'Toute la chanson' : `Passage de ${formatTime(kept.startSec)} à ${formatTime(kept.endSec)}`} loops={st.loops} parts={st.parts} picked={st.picked ?? []} ranges={ranges} kept={kept} at={at}
        playing={busy} ready={ready} rate={st.rate}
        message={!music.ready && <p role={music.error ? 'alert' : 'status'} className={[s.msg, music.error ? s.msgErr : ''].join(' ')}>{music.error ?? 'Préparation de la musique…'}</p>}
        overlay={status === 'gap' ? <strong className={k.beat}>{left}</strong> : count !== null && <strong className={k.beat} style={count === 1 ? { color: 'var(--effort)' } : undefined} aria-hidden="true">{count}</strong>}
        choice={cuts && (
          <div className={c.two} role="group" aria-label="Découpage">
            <button type="button" className={pick(cuts.value === 'video')} aria-pressed={cuts.value === 'video'} onClick={() => cuts.onChange('video')}>Parties de la vidéo</button>
            <button type="button" className={pick(cuts.value === 'music')} aria-pressed={cuts.value === 'music'} onClick={() => cuts.onChange('music')}>Parties de la chanson</button>
          </div>
        )}
        settings={<>
          {loopSettings}
          {beat && (
            <div className={c.box}>
              <div className={c.line}><span>Compter de 1 à 8</span><Switch label="Compter de 1 à 8" on={counting} onChange={setCounting} /></div>
              {counting && <div className={c.line}><span>Entendre chaque temps</span><Switch label="Entendre chaque temps" on={click} onChange={setClick} /></div>}
            </div>
          )}
        </>}
        onSong={(id) => nav(`/danse/ecouter/${id}`, { replace: true })} onBack={() => nav(`/danse/${choreoId}`)} onToggle={toggle} onRestart={restart} onSeek={(t) => seekTo(Math.min(toOffset(ranges, t), Math.max(0, total - 0.3)))}
        onPrev={canPrev(st) ? () => send({ type: 'PREV_PART' }) : undefined} onNext={canNext(st) ? () => send({ type: 'NEXT_PART' }) : undefined}
        onCrop={(edge, t, by) => {
          // Fin déplacée à la poignée : on repart deux secondes avant, pour l'entendre. Sinon, du début du passage.
          if (edge === 'end' && by === 'handle') music.startNext((t <= kept.endSec ? toOffset(ranges, t) : total + t - kept.endSec) - 2)
          trim.crop(edge, t)
        }}
        onWhole={() => { music.startNext(at); trim.whole() }} onParts={() => nav(`/danse/musique/${track.id}`)}
        onPick={(ids) => send({ type: 'PICK', ids })} onRate={(r) => send({ type: 'SET_RATE', rate: r })}
      />
    )
  }

  return (
    <main className={[c.practice, full ? c.full : ''].join(' ')}>
      <div className={c.stage}>
        <PracticeVideo
          videoRef={videoEl} cursorRef={cursor} url={url} ranges={ranges} run={run} playing={status === 'playing' && !noImage} rate={st.rate} muted={sound !== 'video'} mirrored={mirrored}
          follow={withMusic ? music.position : undefined}
          onLoopEnd={() => send({ type: 'LOOP_END' })} onStopped={() => send({ type: 'PAUSE' })}
        />
        {noImage && track && <MusicStage track={track} ranges={musicRanges} offset={offset} />}
        {count !== null && <span className={[c.count, count === 1 ? c.countOne : ''].join(' ')} aria-hidden="true">{count}</span>}
        {status === 'gap' && <span className={c.count} role="timer" aria-label={`Reprise dans ${left} s`}>{left}</span>}
        {full && (
          <FullBar playing={busy} ready={ready} offset={offset} total={total} rates={SPEEDS} rate={st.rate} onToggle={toggle} onSeek={seekTo} onRate={(rate) => send({ type: 'SET_RATE', rate })} onExit={() => setFull(false)} exitLabel="Quitter le plein écran">
            <IconButton label="Miroir" aria-pressed={mirrored} onClick={toggleMirror}><TrianglesCenterlineDashedVertical size={22} aria-hidden="true" /></IconButton>
          </FullBar>
        )}
      </div>

      <div className={c.panel}>
        <div className={c.panelHead}>
          <IconButton label="Retour à la choré" onClick={() => nav(`/danse/${choreoId}`)}><ChevronLeft size={24} aria-hidden="true" /></IconButton>
          <div style={{ flex: 1, minWidth: 96 }}>
            <h1>{title}</h1>
            <p className={s.sub}>{plural(st.loops, 'boucle')} · {st.index + 1} sur {st.parts.length}</p>
          </div>
          <WorkoutChip choreoId={choreoId} />
        </div>

        <div>
          <input type="range" className={c.seek} min={0} max={total} step={0.05} value={Math.min(offset, total)} aria-label="Position dans l'extrait" aria-valuetext={formatTime(offset)} onChange={(e) => seekTo(Number(e.target.value))} />
          <div className={c.times}><span>{formatTime(offset)}</span><span>{formatTime(total)}</span></div>
        </div>

        <div className={c.transport} role="group" aria-label="Lecture">
          <IconButton label="Partie précédente" disabled={!canPrev(st)} onClick={() => send({ type: 'PREV_PART' })}><SkipBack size={22} aria-hidden="true" /></IconButton>
          <IconButton label="Recommencer" onClick={restart}><RotateCcw size={22} aria-hidden="true" /></IconButton>
          <button type="button" className={c.play} disabled={!ready} aria-label={busy ? 'Pause' : 'Lecture'} onClick={toggle}>{busy ? <Pause size={34} aria-hidden="true" /> : <Play size={34} aria-hidden="true" />}</button>
          <IconButton label="Partie suivante" disabled={!canNext(st)} onClick={() => send({ type: 'NEXT_PART' })}><SkipForward size={22} aria-hidden="true" /></IconButton>
        </div>

        {mark && (
          <div className={c.group}>
            {mark.note && <p className={s.msg}>{mark.note}</p>}
            {mark.state === 'open'
              ? <Button variant="primary" onClick={() => { void setMarkState(mark.id, 'fixed'); nav(`/danse/${choreoId}`) }}><Check size={20} aria-hidden="true" />C'est réussi</Button>
              : <Button onClick={() => void setMarkState(mark.id, 'open')}>Rouvrir cette erreur</Button>}
          </div>
        )}

        {withMusic && !music.ready && <p role={music.error ? 'alert' : 'status'} className={[s.msg, music.error ? s.msgErr : ''].join(' ')}>{music.error ?? 'Préparation de la musique…'}</p>}

        {!mark && st.parts.length > 1 && (
          <div className={c.group} role="group" aria-label="Partie à répéter">
            <span className={ui.label}>Partie à répéter</span>
            <div className={c.musicParts}>
              {st.parts.map((p, i) => <button key={p.id} type="button" className={[pick(playingParts.includes(p)), c.wide].join(' ')} aria-pressed={playingParts.includes(p)} onClick={() => send({ type: 'GO', index: i })}>{p.name}</button>)}
            </div>
          </div>
        )}

        <Speeds rate={st.rate} onRate={(rate) => send({ type: 'SET_RATE', rate })} />
        <div className={c.two}>
          <button type="button" className={pick(mirrored)} aria-pressed={mirrored} onClick={toggleMirror}><TrianglesCenterlineDashedVertical size={20} aria-hidden="true" />Miroir</button>
          <button type="button" className={c.pick} onClick={() => setFull(true)}><Maximize2 size={20} aria-hidden="true" />Plein écran</button>
        </div>

        {st.chain && canStep(st) && <Button variant="primary" onClick={() => { void markPassed(playingParts.map((p) => p.id), st.rate); send({ type: 'STEP_OK' }) }}><Check size={20} aria-hidden="true" />C'est bon, ajouter « {st.parts[st.index + 1]!.name} »</Button>}
        {cuttable && !(st.chain && canStep(st)) && <Button onClick={() => void markPassed(playingParts.map((p) => p.id), st.rate)}><Check size={20} aria-hidden="true" />{best !== undefined && best >= st.rate ? `Réussie à ${rateText(best)}` : `J'y arrive à ${rateText(st.rate)}`}</Button>}
        {!mark && <Button onClick={() => nav(`/danse/filmer/${choreoId}?part=${encodeURIComponent(part.id)}`)}><Camera size={20} aria-hidden="true" />Me filmer</Button>}

        <div className={c.group} role="group" aria-label="Son">
          <span className={ui.label}>Son</span>
          <div className={track ? c.three : c.two}>
            <button type="button" className={pick(sound === 'video')} aria-pressed={sound === 'video'} onClick={() => chooseSound('video')}><Volume2 size={20} aria-hidden="true" />Vidéo</button>
            {track && <button type="button" className={pick(withMusic)} aria-pressed={withMusic} onClick={() => chooseSound('music')}><Music size={20} aria-hidden="true" />Musique</button>}
            <button type="button" className={pick(sound === 'off')} aria-pressed={sound === 'off'} onClick={() => chooseSound('off')}><VolumeX size={20} aria-hidden="true" />Muet</button>
          </div>
          {!track && tracks.length > 0 && video && <Button onClick={() => nav(`/danse/caler/${video.id}`)}><Music size={20} aria-hidden="true" />Utiliser ma musique</Button>}
        </div>

        <More>
          {!mark && st.parts.filter((p) => p.videoId === part.videoId).length > 1 && (
            <div className={c.box}>
              <div className={c.line}><span>Enchaîner les parties</span><Switch label="Enchaîner les parties" on={st.chain} onChange={(on) => send({ type: 'SET_CHAIN', on })} /></div>
              {st.chain && <div className={c.boxBody}><span className={ui.hint}>{canStep(st) ? 'Quand ça passe, on ajoute la partie suivante.' : 'Toutes les parties de cette vidéo y sont.'}</span></div>}
              {cuttable && <div className={c.line}><span>Mélanger les parties</span><Switch label="Mélanger les parties" on={st.shuffle} onChange={(on) => send({ type: 'SET_SHUFFLE', on })} /></div>}
              {st.shuffle && <div className={c.boxBody}><span className={ui.hint}>Une partie au hasard à chaque boucle. C'est plus dur, et ça se retient mieux.</span></div>}
            </div>
          )}
          {video && <CountsBox key={video.id} video={video} playing={st.status === 'playing'} at={now} show={counting} setShow={setCounting} click={click} setClick={setClick} onPlay={toggle} />}
          {loopSettings}
          {track && <button type="button" className={pick(hidden)} aria-pressed={hidden} disabled={!withMusic} onClick={() => setHidden(!hidden)}><EyeOff size={20} aria-hidden="true" />Cacher la vidéo</button>}
          {withMusic && video && (
            <div className={c.group} role="group" aria-label="Calage de la musique">
              <span className={ui.label}>Calage de la musique</span>
              <span className={ui.hint}>Si elle tombe après les mouvements, touche « Plus tôt ».</span>
              <div className={c.two}>
                <button type="button" className={c.pick} onClick={() => nudge(0.05)}>Plus tôt</button>
                <button type="button" className={c.pick} onClick={() => nudge(-0.05)}>Plus tard</button>
              </div>
              <Button onClick={() => nav(`/danse/caler/${video.id}`)}>Glisser la chanson</Button>
            </div>
          )}
        </More>
      </div>
    </main>
  )
}

/** À la place de l'image : la chanson et le passage joué. */
function MusicStage({ track, ranges, offset }: { track: Track; ranges: Range[]; offset: number }) {
  const pct = (t: number) => `${(Math.min(track.durationSec, Math.max(0, t)) / track.durationSec) * 100}%`
  return (
    <div className={c.music}>
      <strong className={c.musicTitle}>{songName(track)}</strong>
      <div className={c.musicWave}>
        <Waveform peaks={track.peaks} className={c.musicSvg} />
        {ranges.map((r) => <span key={r.startSec} className={c.musicOn} style={{ left: pct(r.startSec), width: `calc(${pct(r.endSec)} - ${pct(r.startSec)})` }} />)}
        <span className={c.musicHead} style={{ left: pct(fromOffset(ranges, offset).t) }} />
      </div>
    </div>
  )
}
