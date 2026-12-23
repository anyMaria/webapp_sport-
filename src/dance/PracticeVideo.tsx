import { useEffect, useRef, type RefObject } from 'react'
import type { Range } from './practice'
import c from './dance.module.css'

type Media = HTMLVideoElement & { webkitPreservesPitch?: boolean }
const seek = (v: HTMLVideoElement, t: number) => { if (v.readyState >= 1) v.currentTime = t }

/**
 * Lit une suite de passages, puis prévient. Un seul élément vidéo, gardé d'une partie à l'autre : Safari l'autorise à jouer
 * avec le son après la première touche, un élément neuf ne le serait pas.
 */
export function PracticeVideo({ videoRef, cursorRef, url, ranges, run, playing, rate, muted, mirrored, onLoopEnd, onStopped }: {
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
  onLoopEnd: () => void
  /** La lecture s'est arrêtée sans qu'on le demande : refus de Safari, casque retiré, appel. */
  onStopped: () => void
}) {
  const latest = useRef({ ranges, playing, onLoopEnd, onStopped })
  useEffect(() => { latest.current = { ranges, playing, onLoopEnd, onStopped } })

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
    cursorRef.current = 0
    const first = latest.current.ranges[0]
    if (videoRef.current && first) seek(videoRef.current, first.startSec)
  }, [run, url, cursorRef, videoRef])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !url) return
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
  }, [playing, run, url, cursorRef, videoRef])

  return (
    <video
      ref={videoRef}
      className={mirrored ? c.mirrored : ''}
      src={url ?? undefined}
      playsInline
      preload="auto"
      disablePictureInPicture
      aria-label={mirrored ? 'Vidéo du professeur, en miroir' : 'Vidéo du professeur'}
      onLoadedMetadata={(e) => { const r = latest.current.ranges[cursorRef.current]; if (r) e.currentTarget.currentTime = r.startSec }}
      onPause={(e) => { if (latest.current.playing && e.currentTarget.paused && !e.currentTarget.ended) latest.current.onStopped() }}
    />
  )
}
