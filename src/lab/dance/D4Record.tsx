import { useEffect, useRef, useState } from 'react'
import { Btn, fmtBytes, Log, TestCard, useLog } from '../ui'
import { LoopPlayer } from '../../dance/loopPlayer'
import { takeOver } from './exclusive'
import { errText } from './media'
import s from '../lab.module.css'

const REC_SEC = 30
const TYPES = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm']

export function D4Record({ music, onTake }: { music: Blob | null; onTake: (b: Blob) => void }) {
  const { lines, add } = useLog('d4')
  const view = useRef<HTMLVideoElement>(null)
  const player = useRef<LoopPlayer | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const [left, setLeft] = useState<number | null>(null)

  useEffect(() => () => { stopRef.current?.(); player.current?.close() }, [])

  const start = async () => {
    if (!music || !view.current) return
    const a = (player.current ??= new LoopPlayer())
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { add("Ce navigateur ne sait pas filmer."); return }
    setLeft(REC_SEC)
    let stream: MediaStream | null = null
    let timer = 0
    let cancelled = false
    let rec: MediaRecorder | null = null
    const onHide = () => { if (document.visibilityState === 'hidden') { add('App en arrière-plan : caméra coupée.'); stopRef.current?.() } }
    const release = () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onHide)
      stream?.getTracks().forEach((t) => t.stop())
      a.stop()
      setLeft(null)
      stopRef.current = null
    }
    stopRef.current = () => {
      cancelled = true
      if (rec && rec.state !== 'inactive') rec.stop()
      else release()
    }
    takeOver(() => stopRef.current?.())
    a.unlock()
    try {
      // La musique démarre avant la caméra : on entend si son volume change.
      const total = await a.load(music)
      if (cancelled) { release(); return }
      await a.play(0, Math.min(40, total), 1)
      add('Musique lancée. La caméra démarre dans 4 s : écoute si le volume change.')
      await new Promise((r) => window.setTimeout(r, 4000))
      if (cancelled) { release(); return }
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      if (cancelled || !view.current) { release(); return }
      document.addEventListener('visibilitychange', onHide)
      view.current.srcObject = stream
      await view.current.play()
      const st = stream.getVideoTracks()[0]!.getSettings()
      add(`Caméra : ${st.width} x ${st.height}, ${Math.round(st.frameRate ?? 0)} images/s. Musique ${a.running ? 'toujours en lecture' : 'ARRÊTÉE par la caméra'}.`)
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
      const r = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
      rec = r
      // 30 s seulement : les morceaux tiennent en mémoire. La vraie fonction écrira dans le stockage au fur et à mesure.
      const chunks: Blob[] = []
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      r.onerror = () => add("L'enregistrement a échoué.")
      r.onstop = () => {
        add(`Fin de l'enregistrement. Musique ${a.running ? 'en lecture' : 'arrêtée'}.`)
        release()
        const blob = new Blob(chunks, { type: r.mimeType || mimeType })
        if (!blob.size) { add('Fichier vide : échec.'); return }
        add(`Fichier : ${blob.type}, ${fmtBytes(blob.size)}. Il sert au test 5.`)
        onTake(blob)
      }
      const t0 = performance.now()
      r.start(1000)
      timer = window.setInterval(() => {
        const rest = REC_SEC - (performance.now() - t0) / 1000
        setLeft(Math.max(0, Math.ceil(rest)))
        if (rest <= 0 && r.state !== 'inactive') r.stop()
      }, 250)
    } catch (e) {
      add((e as Error).name === 'NotAllowedError' ? 'Accès refusé. Autorise la caméra pour ce site dans les réglages de Safari, puis réessaie.' : `Échec : ${errText(e)}`)
      release()
    }
  }

  return (
    <TestCard
      id="d4" num={4} title="Me filmer pendant que la musique joue"
      how={`La musique démarre, puis la caméra avant te filme pendant ${REC_SEC} s. Bouge un peu : cette prise sert au test suivant. Rien n'est envoyé sur Internet et le micro reste coupé.`}
      passIf="La musique garde le même volume et ne se coupe pas quand la caméra démarre."
      planB="Filmer sans musique, avec un décompte."
      hint="Le volume a-t-il baissé ? La musique s'est-elle coupée ?"
    >
      <video ref={view} className={s.video} muted playsInline style={{ transform: 'scaleX(-1)', display: left === null ? 'none' : undefined }} />
      <div className={s.actions}>
        <Btn primary disabled={!music || left !== null} onClick={() => void start()}>Me filmer {REC_SEC} s</Btn>
        <Btn disabled={left === null} onClick={() => stopRef.current?.()}>Arrêter</Btn>
        {left !== null && <span className={s.badge} role="status">{left} s</span>}
      </div>
      <Log lines={lines} />
    </TestCard>
  )
}
