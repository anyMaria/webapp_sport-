import { useRef, useState } from 'react'
import { Btn, Log, TestCard, useLog } from '../ui'
import { takeOver } from './exclusive'
import { useFollow } from './useFollow'
import { fmtRate, RATES, safeDuration, timedSeek } from './media'
import s from '../lab.module.css'

export function D5Compare({ video, take }: { video: string | null; take: string | null }) {
  const { lines, add } = useLog('d5')
  const teacher = useRef<HTMLVideoElement>(null)
  const me = useRef<HTMLVideoElement>(null)
  const [rate, setRate] = useState<number | null>(null)
  const { run, stop } = useFollow()
  const ready = !!video && !!take

  const start = (r: number) => {
    if (!teacher.current || !me.current) return
    takeOver(stop)
    const takeSec = safeDuration(me.current)
    if (!takeSec) add("La prise n'annonce pas sa durée.")
    const loopSec = Math.max(2, Math.min(8, safeDuration(teacher.current) - 0.3, takeSec ? takeSec - 0.3 : 8))
    add(`Les deux vidéos à ${fmtRate(r)}, 5 boucles de ${loopSec.toFixed(1)} s.`)
    void run({ leader: teacher.current, follower: me.current, rate: r, loopSec, loops: 5, log: add, onStop: () => setRate(null) })
    setRate(r)
  }

  /** Va à cinq instants de la prise et vérifie qu'on y arrive vraiment, et en combien de temps. */
  const jump = async () => {
    const v = me.current
    if (!v) return
    takeOver(stop)
    stop()
    const d = safeDuration(v)
    add(`Durée annoncée : ${d ? `${d.toFixed(1)} s` : 'inconnue'}.`)
    for (const part of [0.8, 0.2, 0.6, 0.1, 0.5]) {
      const t = (d || 10) * part
      const ms = await timedSeek(v, t)
      add(`Aller à ${t.toFixed(1)} s : arrivé à ${v.currentTime.toFixed(1)} s en ${ms.toFixed(0)} ms.`)
    }
  }

  return (
    <TestCard
      id="d5" num={5} title="Comparer deux vidéos"
      how="À gauche la vidéo de danse, à droite ta prise du test 4. Touche « Sauts dans ma prise », puis lance les deux à 0,5x et à 1x."
      passIf="Les deux images restent fluides, et ta prise s'affiche aux bons instants."
      planB="Une seule vidéo à la fois, avec un bouton pour passer de l'une à l'autre."
      hint="Une des deux images se fige-t-elle ?"
    >
      {!take && <p className={s.muted}>Fais d'abord le test 4 : ta prise apparaîtra ici.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {video && <video ref={teacher} className={s.video} src={video} muted playsInline preload="auto" aria-label="Vidéo de danse" />}
        {take && <video ref={me} className={s.video} src={take} muted playsInline preload="auto" aria-label="Ma prise" style={{ transform: 'scaleX(-1)' }} />}
      </div>
      <div className={s.actions}>
        <Btn disabled={!take} onClick={() => void jump()}>Sauts dans ma prise</Btn>
        {RATES.map((r) => <Btn key={r} disabled={!ready} pressed={rate === r} onClick={() => start(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={!ready} onClick={stop}>Arrêter</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
