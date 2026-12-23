import { useEffect, useRef, useState } from 'react'
import { LoopPlayer } from '../../dance/loopPlayer'
import { Btn, Field, Log, TestCard, useLog } from '../ui'
import { takeOver } from './exclusive'
import { errText, fmtRate, RATES } from './media'
import s from '../lab.module.css'

const LOOP_SEC = 8

export function D2Loop({ file }: { file: Blob | null }) {
  const { lines, add } = useLog('d2')
  const player = useRef<LoopPlayer | null>(null)
  const [start, setStart] = useState(10)
  const [rate, setRate] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => () => player.current?.close(), [])
  const stop = () => {
    const p = player.current?.position()
    player.current?.stop()
    setRate(null)
    if (p) add(`Arrêt après ${p.loop} boucles complètes.`)
  }

  const run = async (r: number) => {
    if (!file) return
    takeOver(stop)
    const p = (player.current ??= new LoopPlayer())
    p.unlock()
    setBusy(true)
    setRate(r)
    try {
      const total = await p.load(file)
      const len = Math.min(LOOP_SEC, total)
      const from = Math.max(0, Math.min(start, total - len))
      const ms = await p.play(from, len, r)
      if (ms !== null) add(`Boucle de ${len.toFixed(1)} s à partir de ${from.toFixed(0)} s, à ${fmtRate(r)}. Préparée en ${ms.toFixed(0)} ms.`)
    } catch (e) {
      add(`Échec : ${errText(e)}`)
      setRate(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <TestCard
      id="d2" num={2} title="Musique en boucle au ralenti"
      how="Nouvelle méthode, sans pause. Lance chaque vitesse et laisse passer au moins 3 reprises (à 0,5x, une boucle dure 16 s). Écoute le moment où elle recommence, et la qualité du son ralenti."
      passIf="Aucun blanc à la reprise, et un son ralenti agréable."
      planB="Une courte pause entre deux boucles."
      hint="Entends-tu un blanc à la reprise ? Le son ralenti est-il agréable ?"
    >
      <div className={s.row}>
        <Field label="Début de l'extrait (s)">
          <input type="number" min={0} step={1} value={start} onChange={(e) => setStart(Math.max(0, Number(e.target.value)))} style={{ width: 110 }} />
        </Field>
        {RATES.map((r) => <Btn key={r} disabled={!file || busy} pressed={rate === r} onClick={() => void run(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={rate === null} onClick={stop}>Arrêter</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
