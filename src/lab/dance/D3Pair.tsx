import { useRef, useState } from 'react'
import { Btn, Log, TestCard, useLog } from '../ui'
import { DRIFT_LIMIT_MS, useFollow } from './useFollow'
import { fmtRate, RATES, safeDuration } from './media'
import s from '../lab.module.css'

export function D3Pair({ video, music }: { video: string | null; music: string | null }) {
  const { lines, add } = useLog('d3')
  const v = useRef<HTMLVideoElement>(null)
  const a = useRef<HTMLAudioElement>(null)
  const [rate, setRate] = useState<number | null>(null)
  const { run, stop } = useFollow()
  const ready = !!video && !!music

  const start = (r: number) => {
    if (!v.current || !a.current) return
    const loopSec = Math.max(2, Math.min(8, safeDuration(v.current) - 0.3, safeDuration(a.current) - 0.3))
    add(`Musique et vidéo muette à ${fmtRate(r)}, 10 boucles de ${loopSec.toFixed(1)} s.`)
    void run({ leader: a.current, follower: v.current, rate: r, loopSec, loops: 10, log: add, onStop: () => setRate(null) })
    setRate(r)
  }

  return (
    <TestCard
      id="d3" num={3} title="Musique et vidéo ensemble"
      how="La musique joue avec la vidéo muette, 10 boucles de suite. Lance-le à 0,75x et laisse aller jusqu'à la ligne « Fin »."
      passIf={`L'image reste fluide et l'écart moyen affiché est sous ${DRIFT_LIMIT_MS} ms.`}
      planB="Recaler la vidéo seulement au début de chaque boucle."
      hint="L'image saute-t-elle ? La musique se coupe-t-elle ?"
    >
      {video && <video ref={v} className={s.video} src={video} muted playsInline preload="auto" />}
      {music && <audio ref={a} src={music} preload="auto" />}
      <div className={s.actions}>
        {RATES.map((r) => <Btn key={r} disabled={!ready} pressed={rate === r} onClick={() => start(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={!ready} onClick={stop}>Arrêter</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
