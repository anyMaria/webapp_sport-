import { useRef, useState } from 'react'
import { Btn, Log, TestCard, useLog } from '../ui'
import { takeOver } from './exclusive'
import { applyRate, errText, fmtRate, RATES } from './media'
import s from '../lab.module.css'

export function D1Slow({ url }: { url: string | null }) {
  const { lines, add } = useLog('d1')
  const video = useRef<HTMLVideoElement>(null)
  const [rate, setRate] = useState<number | null>(null)
  const [mirror, setMirror] = useState(false)

  const play = (r: number) => {
    const v = video.current
    if (!v) return
    takeOver(() => { v.pause(); setRate(null) })
    const known = applyRate(v, r)
    setRate(r)
    v.play().then(
      () => add(`Lecture à ${fmtRate(r)}, vitesse réelle ${fmtRate(v.playbackRate)}, son à hauteur normale : ${known ? 'pris en charge' : 'NON pris en charge'}.`),
      (e: unknown) => add(`Lecture refusée : ${errText(e)}`),
    )
  }

  return (
    <TestCard
      id="d1" num={1} title="Vidéo au ralenti avec le son"
      how="Lance la vidéo à 0,5x, puis 0,75x, puis 1x, en écoutant le son. Active le miroir pendant la lecture : la vitesse doit rester la même."
      passIf="La voix et la musique ralentissent sans devenir graves, et le son reste agréable."
      planB="Couper le son sous 0,75x, ou utiliser une autre méthode de ralenti."
      hint="Le son est-il déformé, haché, trop grave ? À quelle vitesse ?"
    >
      {url && <video ref={video} className={s.video} src={url} playsInline loop style={mirror ? { transform: 'scaleX(-1)' } : undefined} />}
      <div className={s.actions}>
        {RATES.map((r) => <Btn key={r} disabled={!url} pressed={rate === r} onClick={() => play(r)}>{fmtRate(r)}</Btn>)}
        <Btn disabled={!url} onClick={() => { video.current?.pause(); setRate(null) }}>Pause</Btn>
        <Btn disabled={!url} pressed={mirror} onClick={() => setMirror((m) => !m)}>Miroir</Btn>
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
