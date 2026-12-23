import { useEffect, useRef, type RefObject } from 'react'
import { Follower, loopError } from './follow'
import { fromOffset, toOffset, totalSec, type Range } from './practice'
import c from './dance.module.css'

type Media = HTMLVideoElement & { webkitPreservesPitch?: boolean }
const seek = (v: HTMLVideoElement, t: number) => { if (v.readyState >= 1) v.currentTime = t }

/**
 * Lit une suite de passages, puis prévient. Un seul élément vidéo, gardé d'une partie à l'autre : Safari l'autorise à jouer
 * avec le son après la première touche, un élément neuf ne le serait pas.
 */
export function PracticeVideo({ videoRef, cursorRef, url, ranges, run, playing, rate, muted, mirrored, fill = false, follow, onLoopEnd, onStopped }: {
  videoRef: RefObject<HTMLVideoElement | null>
  /** Passage en cours dans `ranges`, partagé avec la barre de position. */
  cursorRef: RefObject<number>
  url: string | null
  ranges: Range[]
  /** Change quand il faut repartir du début. */
  run: number
  playing: boolean
  rate: number
  muted: boolean
  mirrored: boolean
  /** Image large recadrée à la verticale, pour remplir sa moitié d'écran. */
  fill?: boolean
  /** Avec sa musique : où elle en est dans l'extrait (null : pas encore partie). La vidéo la suit et ne boucle plus d'elle-même. */
  follow?: () => { offset: number; rate: number } | null
  onLoopEnd: () => void
  /** La lecture s'est arrêtée sans qu'on le demande : refus de Safari, casque retiré, appel. */
  onStopped: () => void
}) {
  const latest = useRef({ ranges, playing, follow, onLoopEnd, onStopped })
  useEffect(() => { latest.current = { ranges, playing, follow, onLoopEnd, onStopped } })

  useEffect(() => { if (videoRef.current) videoRef.current.muted = muted }, [muted, videoRef])
  useEffect(() => {
    const v = videoRef.current as Media | null
    if (!v) return
    v.preservesPitch = true
    v.webkitPreservesPitch = true
    // Un nouveau fichier reprend la vitesse par défaut : on règle les deux.
    v.defaultPlaybackRate = rate
    v.playbackRate = rate
  }, [rate, url, videoRef])

  useEffect(() => {
    // Avec sa musique et sans pause, la vidéo rejoint d'elle-même le début de la boucle.
    if (latest.current.follow && latest.current.playing) return
    cursorRef.current = 0
    const first = latest.current.ranges[0]
    if (videoRef.current && first) seek(videoRef.current, first.startSec)
  }, [run, url, cursorRef, videoRef])

  const following = !!follow
  useEffect(() => {
    const v = videoRef.current
    if (!v || !url || !following || !playing) return
    // Temps que met la vidéo à sauter, appris au fur et à mesure pour viser un peu plus loin.
    let lag = 0.12
    let jumpAt: number | null = null
    const follower = new Follower()
    let stopped = false
    const start = () => void v.play().catch((e: Error) => { if (!stopped && e.name !== 'AbortError') latest.current.onStopped() })
    start()
    const id = window.setInterval(() => {
      const at = latest.current.follow?.()
      const list = latest.current.ranges
      if (!at || !list.length || v.seeking || v.readyState < 1) return
      if (jumpAt !== null) { lag = 0.5 * lag + 0.5 * Math.min(0.6, (performance.now() - jumpAt) / 1000); jumpAt = null }
      const total = totalSec(list)
      const { index, t } = fromOffset(list, at.offset)
      cursorRef.current = index
      const r = list[index]!
      const err = loopError(toOffset(list, v.currentTime), at.offset, total) / at.rate
      // Un peu en avance sur la fin : la musique va repartir, un seul saut suffit.
      const closing = r.endSec - t < 0.15 && v.currentTime < r.endSec + 0.3
      const outside = (v.currentTime > r.endSec + 0.02 && !closing) || v.currentTime < r.startSec - 0.25
      const fix = follower.step(err, at.rate)
      if (fix.kind === 'jump' || outside || (v.ended && !closing)) {
        follower.reset()
        jumpAt = performance.now()
        v.currentTime = Math.min(r.endSec, t + lag * at.rate)
      } else if (Math.abs(v.playbackRate - fix.rate) > 0.005) v.playbackRate = fix.rate
      if (v.paused && !v.ended) start()
    }, 100)
    return () => { stopped = true; window.clearInterval(id); v.pause(); v.playbackRate = v.defaultPlaybackRate }
  }, [following, playing, url, cursorRef, videoRef])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !url || following) return
    if (!playing) { v.pause(); return }
    let done = false
    let handle = 0
    const finish = () => { if (!done) { done = true; latest.current.onLoopEnd() } }
    const check = () => {
      if (done) return
      handle = requestAnimationFrame(check)
      const list = latest.current.ranges
      const r = list[cursorRef.current]
      if (!r || v.seeking || v.readyState < 1) return
      if (v.currentTime < r.endSec - 0.03 && !v.ended) return
      const next = list[cursorRef.current + 1]
      if (!next || v.ended) finish()
      else { cursorRef.current += 1; v.currentTime = next.startSec }
    }
    void v.play().catch((e: Error) => { if (!done && e.name !== 'AbortError') latest.current.onStopped() })
    handle = requestAnimationFrame(check)
    return () => { done = true; cancelAnimationFrame(handle) }
  }, [playing, run, url, following, cursorRef, videoRef])

  return (
    <video
      ref={videoRef}
      className={[mirrored ? c.mirrored : '', fill ? c.vert : ''].join(' ')}
      src={url ?? undefined}
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      aria-label={mirrored ? 'Vidéo du professeur, en miroir' : 'Vidéo du professeur'}
      onLoadedMetadata={(e) => { const r = latest.current.ranges[cursorRef.current]; if (r) e.currentTarget.currentTime = r.startSec }}
      onPause={(e) => { if (latest.current.playing && e.currentTarget.paused && !e.currentTarget.ended) latest.current.onStopped() }}
    />
  )
}
