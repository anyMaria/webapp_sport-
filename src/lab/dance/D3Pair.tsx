import { useEffect, useRef, useState } from 'react'
import { Follower, loopError } from '../../dance/follow'
import { LoopPlayer } from '../../dance/loopPlayer'
import { Btn, Log, TestCard, useLog } from '../ui'
import { takeOver } from './exclusive'
import { DRIFT_LIMIT_MS } from './useFollow'
import { applyRate, errText, fmtRate, RATES, safeDuration, summary } from './media'
import s from '../lab.module.css'

const LOOPS = 6

export function D3Pair({ video, music }: { video: string | null; music: Blob | null }) {
  const { lines, add } = useLog('d3')
  const v = useRef<HTMLVideoElement>(null)
  const player = useRef<LoopPlayer | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const [rate, setRate] = useState<number | null>(null)
  const [mirror, setMirror] = useState(false)
  const ready = !!video && !!music

  useEffect(() => () => { stopRef.current?.(); player.current?.close() }, [])

  const start = async (r: number) => {
    const el = v.current
    if (!el || !music) return
    const drifts: number[] = []
    let jumps = 0
    let timer = 0
    let stopped = false
    let loops = 0
    const stop = () => {
      if (stopped) return
      stopped = true
      window.clearInterval(timer)
      player.current?.stop()
      el.pause()
      setRate(null)
      add(`Fin : ${loops} boucles. Écart : ${summary(drifts)}. Sauts : ${jumps}.`)
      if (drifts.length) add(`Mesures sous ${DRIFT_LIMIT_MS} ms : ${Math.round((drifts.filter((d) => d <= DRIFT_LIMIT_MS).length / drifts.length) * 100)} %.`)
    }
    takeOver(stop)
    stopRef.current = stop
    setRate(r)
    const p = (player.current ??= new LoopPlayer())
    p.unlock()
    applyRate(el, r)
    try {
      const playing = el.play()
      const total = await p.load(music)
      await playing
      const len = Math.max(2, Math.min(8, safeDuration(el) - 0.3, total))
      if (stopped || (await p.play(0, len, r)) === null) return
      if (stopped) { p.stop(); return }
      add(`Musique et vidéo muette à ${fmtRate(r)}, ${LOOPS} boucles de ${len.toFixed(1)} s.`)
      // Temps que met la vidéo à sauter, appris au fur et à mesure pour viser un peu plus loin.
      let lag = 0.12
      let jumpAt: number | null = null
      const follower = new Follower()
      timer = window.setInterval(() => {
        const at = p.position()
        if (!at) return
        if (at.loop !== loops) {
          loops = at.loop
          if (loops >= LOOPS) { stop(); return }
          if (loops % 2 === 0) add(`Boucle ${loops} : écart ${summary(drifts)}`)
        }
        if (el.seeking) return
        if (jumpAt !== null) { lag = 0.5 * lag + 0.5 * Math.min(0.6, (performance.now() - jumpAt) / 1000); jumpAt = null }
        if (el.paused) void el.play().catch(() => undefined)
        const err = loopError(el.currentTime, at.sec, len) / r
        drifts.push(Math.abs(err) * 1000)
        const fix = follower.step(err, r)
        // Après le raccord, la vidéo a dépassé la fin de l'extrait : elle revient toujours au début par un saut.
        if (fix.kind === 'jump' || el.currentTime > len + 0.02) {
          jumps++
          follower.reset()
          jumpAt = performance.now()
          el.currentTime = (at.sec + lag * r) % len
        } else if (Math.abs(el.playbackRate - fix.rate) > 0.005) el.playbackRate = fix.rate
      }, 100)
    } catch (e) {
      add(`Échec : ${errText(e)}`)
      stop()
    }
  }

  return (
    <TestCard
      id="d3" num={3} title="Musique et vidéo ensemble"
      how={`Lance 0,75x et laisse tourner jusqu'à la ligne « Fin » (${LOOPS} boucles, environ une minute). Tu peux activer le miroir et changer de vitesse pendant la lecture.`}
      passIf={`Les mouvements tombent sur la musique et l'écart moyen est sous ${DRIFT_LIMIT_MS} ms.`}
      planB="Recaler la vidéo seulement au début de chaque boucle."
      hint="L'image saute-t-elle ? Les mouvements sont-ils en rythme ?"
    >
      {video && <video ref={v} className={s.video} src={video} muted playsInline loop preload="auto" style={mirror ? { transform: 'scaleX(-1)' } : undefined} />}
      <div className={s.actions}>
        {RATES.map((r) => <Btn key={r} disabled={!ready} pressed={rate === r} onClick={() => void start(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={!ready} pressed={mirror} onClick={() => setMirror((m) => !m)}>Miroir</Btn>
        <Btn disabled={rate === null} onClick={() => stopRef.current?.()}>Arrêter</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
