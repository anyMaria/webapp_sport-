import { useCallback, useEffect, useRef } from 'react'
import { applyRate, errText, seek, summary } from './media'

export const DRIFT_LIMIT_MS = 80

export interface FollowOptions {
  leader: HTMLMediaElement
  follower: HTMLMediaElement
  rate: number
  loopSec: number
  /** Nombre de boucles avant l'arrêt. */
  loops: number
  log: (msg: string) => void
  onStop: () => void
}

/**
 * Deux médias lus ensemble : le premier mène, le second suit et se recale au-delà de 80 ms d'écart.
 * À chaque boucle, les deux reviennent au début et repartent en même temps.
 */
export function useFollow() {
  const stopRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopRef.current?.(), [])
  const stop = useCallback(() => stopRef.current?.(), [])

  const run = useCallback(async ({ leader, follower, rate, loopSec, loops, log, onStop }: FollowOptions) => {
    stopRef.current?.()
    applyRate(leader, rate)
    applyRate(follower, rate)
    let stopped = false
    let busy = true
    let timer = 0
    let fixes = 0
    let done = 0
    let settleAt = 0
    const drifts: number[] = []
    stopRef.current = () => {
      if (stopped) return
      stopped = true
      window.clearInterval(timer)
      leader.pause()
      follower.pause()
      log(`Fin : ${done} boucles. Écart : ${summary(drifts)}. Recalages : ${fixes}.`)
      const over = drifts.filter((d) => d > DRIFT_LIMIT_MS).length
      if (drifts.length) log(`Mesures sous ${DRIFT_LIMIT_MS} ms : ${Math.round((1 - over / drifts.length) * 100)} %.`)
      onStop()
    }

    const restart = async () => {
      busy = true
      leader.pause()
      follower.pause()
      await Promise.all([seek(leader, 0), seek(follower, 0)])
      if (stopped) return
      await Promise.all([leader.play(), follower.play()])
      settleAt = performance.now() + 500
      busy = false
    }
    const fail = (e: unknown) => { log(`Lecture refusée : ${errText(e)}`); stopRef.current?.() }

    try {
      // Les deux démarrent dans le même geste, sinon Safari refuse le son.
      await Promise.all([leader.play(), follower.play()])
      if (stopped) return
      await restart()
    } catch (e) {
      if (!stopped) fail(e)
      return
    }
    if (stopped) return

    timer = window.setInterval(() => {
      if (busy || stopped) return
      if (leader.currentTime >= loopSec || leader.ended || follower.ended) {
        done++
        if (done >= loops) { stopRef.current?.(); return }
        if (done % 2 === 0) log(`Boucle ${done} : écart ${summary(drifts)}`)
        restart().catch((e: unknown) => { if (!stopped) fail(e) })
        return
      }
      if (performance.now() < settleAt || follower.seeking) return
      // Écart ressenti : la différence de position, ramenée au temps réel.
      const diff = (follower.currentTime - leader.currentTime) / rate
      drifts.push(Math.abs(diff) * 1000)
      if (Math.abs(diff) * 1000 > DRIFT_LIMIT_MS) {
        fixes++
        follower.currentTime = leader.currentTime
        settleAt = performance.now() + 500
      }
    }, 250)
  }, [])

  return { run, stop }
}
