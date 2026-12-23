import { useEffect, useRef, useState } from 'react'
import { Btn, Field, Log, TestCard, useLog } from '../ui'
import { applyRate, errText, fmtRate, RATES, seek, summary } from './media'
import s from '../lab.module.css'

const LOOP_SEC = 8

export function D2Loop({ url }: { url: string | null }) {
  const { lines, add } = useLog('d2')
  const audio = useRef<HTMLAudioElement>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const [start, setStart] = useState(10)
  const [rate, setRate] = useState<number | null>(null)

  useEffect(() => () => stopRef.current?.(), [])

  const run = async (r: number) => {
    const a = audio.current
    if (!a) return
    stopRef.current?.()
    // Extrait ramené dans le morceau s'il est trop court.
    const from = Math.max(0, Math.min(start, (a.duration || 0) - LOOP_SEC))
    applyRate(a, r)
    setRate(r)
    const gaps: number[] = []
    let stopped = false
    let waitingSince: number | null = null
    stopRef.current = () => {
      if (stopped) return
      stopped = true
      a.pause()
      setRate(null)
      add(`Arrêt à ${fmtRate(r)}. Reprise : ${summary(gaps)}.`)
    }
    try {
      // play() d'abord : Safari n'accepte le son que dans le geste de l'utilisatrice.
      const started = a.play()
      a.currentTime = from
      await started
    } catch (e) {
      add(`Lecture refusée : ${errText(e)}`)
      return
    }
    add(`Boucle de ${LOOP_SEC} s à partir de ${from.toFixed(0)} s, à ${fmtRate(r)}.`)
    const tick = () => {
      if (stopped) return
      if (waitingSince !== null) {
        // La reprise est effective quand la position avance de nouveau depuis le début de l'extrait.
        if (!a.seeking && a.currentTime > from + 0.01 && a.currentTime < from + 2) {
          gaps.push(performance.now() - waitingSince)
          waitingSince = null
          if (gaps.length % 3 === 0) add(`Reprise de la boucle : ${summary(gaps)}`)
        }
      } else if (a.currentTime >= from + LOOP_SEC || a.ended) {
        waitingSince = performance.now()
        void seek(a, from).then(() => { if (!stopped && a.paused) void a.play().catch(() => undefined) })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  return (
    <TestCard
      id="d2" num={2} title="Musique en boucle au ralenti"
      how="Lance la boucle à chaque vitesse et laisse-la tourner au moins 4 fois. Écoute le moment où elle recommence."
      passIf="La musique reprend sans trou gênant et garde sa hauteur normale."
      planB="Une courte pause entre deux boucles."
      hint="Entends-tu un blanc ou un claquement à la reprise ? À quelle vitesse ?"
    >
      {url && <audio ref={audio} src={url} preload="auto" />}
      <div className={s.row}>
        <Field label="Début de l'extrait (s)">
          <input type="number" min={0} step={1} value={start} onChange={(e) => setStart(Math.max(0, Number(e.target.value)))} style={{ width: 110 }} />
        </Field>
        {RATES.map((r) => <Btn key={r} disabled={!url} pressed={rate === r} onClick={() => void run(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={!url} onClick={() => stopRef.current?.()}>Arrêter</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
