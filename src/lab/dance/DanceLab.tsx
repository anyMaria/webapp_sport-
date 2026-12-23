import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWakeLock } from '../../player/useWakeLock'
import { Btn, DANCE_TESTS, Field } from '../ui'
import { buildReport } from '../report'
import { T5Storage } from '../T5Storage'
import { D1Slow } from './D1Slow'
import { D2Loop } from './D2Loop'
import { D3Pair } from './D3Pair'
import { D4Record } from './D4Record'
import { D5Compare } from './D5Compare'
import s from '../lab.module.css'

/** Adresse locale d'un fichier, libérée quand il change ou quand on quitte la page. */
function useFileUrl(): [string | null, (b: Blob | undefined) => void] {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return [url, (b) => { if (b) setUrl(URL.createObjectURL(b)) }]
}

/** Tests sur iPad de la section Danse (phase D0, voir docs/PLAN-DANSE.md). */
export function DanceLab() {
  const [video, setVideo] = useFileUrl()
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [song, setSong] = useState<File | null>(null)
  const [take, setTake] = useFileUrl()
  const [report, setReport] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const music = song ?? videoFile
  useWakeLock(true)

  const copy = async () => {
    const text = buildReport('Résultats des tests Danse (phase D0)', DANCE_TESTS)
    setReport(text)
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Rapport copié. Colle-le dans la conversation avec Claude.')
    } catch {
      setCopied('Copie refusée : sélectionne le texte ci-dessous et copie-le.')
    }
  }

  return (
    <main className={s.page}>
      <header className={s.head}>
        <Link to="/" style={{ color: 'var(--text-muted)' }}>Retour</Link>
        <h1>Tests pour la danse</h1>
        <p className={s.muted}>Environ dix minutes, sur l'iPad. Mets le son, garde l'écran ouvert, choisis tes fichiers, puis fais les tests dans l'ordre en donnant un verdict à chacun. À la fin, copie le rapport.</p>
      </header>

      <section className={s.card} aria-labelledby="files-h">
        <h2 id="files-h">Tes fichiers</h2>
        <div className={s.row}>
          <Field label="Une vidéo de danse, avec du son">
            <input type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setVideo(f); setVideoFile(f) } }} />
          </Field>
          <Field label="Une chanson (facultatif)">
            {/* Pas de filtre : avec un filtre, l'iPad peut griser les MP3 rangés dans Fichiers. */}
            <input type="file" onChange={(e) => setSong(e.target.files?.[0] ?? null)} />
          </Field>
        </div>
        <p className={s.muted}>{!video ? 'Commence par choisir une vidéo.' : song ? `Vidéo et chanson prêtes : ${song.name}.` : 'Vidéo prête. Sans chanson, le son de la vidéo sert de musique.'}</p>
      </section>

      <D1Slow url={video} />
      <D2Loop file={music} />
      <D3Pair video={video} music={music} />
      <D4Record music={music} onTake={setTake} />
      <D5Compare video={video} take={take} />
      <T5Storage num={6} />

      <section className={s.copy} aria-labelledby="rep-h">
        <h2 id="rep-h">Rapport</h2>
        <p className={s.muted}>Il contient tes verdicts, tes remarques et les mesures. Rien d'autre à recopier.</p>
        <div className={s.actions}><Btn primary onClick={() => void copy()}>Copier le rapport</Btn></div>
        {copied && <p role="status" className={s.muted}>{copied}</p>}
        {report && <pre className={s.log} style={{ maxHeight: 360 }}>{report}</pre>}
      </section>
    </main>
  )
}
