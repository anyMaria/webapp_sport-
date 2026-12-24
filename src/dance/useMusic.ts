import { useCallback, useEffect, useRef, useState } from 'react'
import { getVideoFile, onFileAdded } from '../data/opfs'
import { MusicPlayer } from './musicPlayer'
import { practice, totalSec, type PracticeState, type Range } from './practice'

/**
 * Fait jouer la musique selon l'état de la répétition. Sans pause entre les boucles, le moteur audio enchaîne tout seul :
 * on compte la boucle quand on l'entend repartir, sans jamais relancer le son.
 */
export function useMusic({ path, ranges, st, onLoopEnd }: { path: string | undefined; ranges: Range[]; st: PracticeState; onLoopEnd: () => void }) {
  const player = useRef<MusicPlayer | null>(null)
  const [loaded, setLoaded] = useState<{ path: string; error: string | null } | null>(null)
  const ready = !!path && loaded?.path === path && !loaded.error
  const resumeAt = useRef(0)
  /** L'extrait va changer : d'où repartir dans le nouveau, au lieu du début. */
  const next = useRef<number | null>(null)
  /** Dernier départ du début déjà pris en compte. */
  const seenRun = useRef(-1)
  const latest = useRef({ st, onLoopEnd })
  useEffect(() => {
    latest.current = { st, onLoopEnd }
    if (!player.current) return
    player.current.loop = st.gapSec === 0
    player.current.nextRate = practice({ ...st, status: 'playing' }, { type: 'LOOP_END' }).rate
  })

  useEffect(() => () => { player.current?.close(); player.current = null }, [])

  const [arrived, setArrived] = useState(0)
  useEffect(() => (path ? onFileAdded(path, () => setArrived((n) => n + 1)) : undefined), [path])
  useEffect(() => {
    if (!path) return
    let alive = true
    const p = (player.current ??= new MusicPlayer())
    getVideoFile(path)
      .then((f) => p.load(f))
      .then(() => { if (alive) setLoaded({ path, error: null }) })
      .catch((e: Error) => { if (alive) setLoaded({ path, error: e.name === 'NotFoundError' ? "Le fichier de cette musique n'est plus sur cet appareil." : e.message }) })
    return () => { alive = false }
  }, [path, arrived])

  const playing = ready && st.status === 'playing'
  const { run, rate } = st
  const loadedRanges = useRef<Range[] | null>(null)
  useEffect(() => {
    const p = player.current
    if (!p || !ready) return
    const at = p.position()
    const from = next.current === null ? null : Math.min(next.current, Math.max(0, totalSec(ranges) - 1))
    next.current = null
    if (!playing) {
      if (at) resumeAt.current = at.offset
      if (from !== null) { resumeAt.current = from; seenRun.current = run }
      p.stop()
      return
    }
    const fresh = seenRun.current !== run
    const same = loadedRanges.current === ranges
    seenRun.current = run
    // Le son continue déjà comme il faut : reprise de boucle, ou palier de vitesse préparé d'avance.
    if (at && !at.ended && !fresh && same && at.rate === rate) return
    if (!same) { p.setExtract(ranges); loadedRanges.current = ranges }
    p.nextRate = practice(latest.current.st, { type: 'LOOP_END' }).rate
    p.loop = latest.current.st.gapSec === 0
    p.play(from ?? (fresh ? 0 : at?.offset ?? resumeAt.current), rate)
  }, [playing, ready, run, rate, ranges])

  useEffect(() => {
    if (!playing) return
    let n = 0
    const id = window.setInterval(() => {
      const at = player.current?.position()
      if (!at) return
      if (at.n < n) n = at.n
      if (at.ended) latest.current.onLoopEnd()
      else if (at.n > n) {
        n = at.n
        seenRun.current = latest.current.st.run + 1
        latest.current.onLoopEnd()
      }
    }, 40)
    return () => window.clearInterval(id)
  }, [playing])

  const seek = useCallback((offset: number) => {
    const p = player.current
    resumeAt.current = offset
    // En pause avant un nouveau départ : partir quand même de l'endroit choisi.
    seenRun.current = latest.current.st.run
    if (p?.position()) p.play(offset, latest.current.st.rate)
  }, [])
  const startNext = useCallback((offset: number) => { next.current = Math.max(0, offset) }, [])
  const position = useCallback(() => player.current?.position() ?? null, [])
  const unlock = useCallback(() => player.current?.unlock(), [])
  const offset = useCallback(() => player.current?.position()?.offset ?? (seenRun.current === latest.current.st.run ? resumeAt.current : 0), [])

  return { ready, error: path && loaded?.path === path ? loaded.error : null, position, offset, seek, startNext, unlock }
}
