import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Scissors } from 'lucide-react'
import { Button } from '../ui/Button'
import { db } from '../data/db'
import { deleteSourceRecords, workoutsUsingSource } from '../data/sources'
import { removeVideoFile, formatBytes } from '../data/opfs'
import { saveSegments } from '../import/saveExercises'
import { formatTime, wholeVideo } from '../import/segments'
import { originText, type VideoSource } from '../data/types'
import { FileState, useEverywhere } from '../sync/FileState'
import { Thumb } from '../library/Thumb'
import s from '../app/app.module.css'
import c from './importScreen.module.css'

const SHORT_SEC = 90

/** Titre modifiable : s'enregistre en quittant le champ ou avec Entrée. */
function NameField({ source }: { source: VideoSource }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const t = (draft ?? source.title).trim()
    if (t && t !== source.title) void db.sources.update(source.id, { title: t })
    setDraft(null)
  }
  return (
    <input
      className={c.name}
      value={draft ?? source.title}
      aria-label="Nom de la vidéo"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}

/** Une vidéo : vignette, nom modifiable, état (brouillon, découpée), et l'étape suivante en bouton principal. */
export function VideoItem({ src, exerciseCount, thumbId, fresh = false, onDeleted }: { src: VideoSource; exerciseCount: number; thumbId?: string; fresh?: boolean; onDeleted?: (id: string) => void }) {
  const nav = useNavigate()
  const [toDelete, setToDelete] = useState<string[] | null>(null)
  const everywhere = useEverywhere()
  const n = exerciseCount
  const short = src.kind === 'file' && src.durationSec < SHORT_SEC
  const draft = n === 0 && !!src.draftSegs
  const meta = [originText(src), src.author, src.equipment?.length ? src.equipment.join(', ') : null, src.durationSec ? formatTime(src.durationSec) : null, src.kind === 'file' ? formatBytes(src.sizeBytes ?? 0) : 'lien YouTube'].filter(Boolean).join(' · ')
  const state = n > 0 ? `${n} exercice${n > 1 ? 's' : ''}` : draft ? 'brouillon' : 'pas encore découpée'

  const askDelete = async () => setToDelete((await workoutsUsingSource(db, src.id)).map((w) => w.name))
  const confirmDelete = async () => {
    const { opfsPath } = await deleteSourceRecords(db, src.id)
    if (opfsPath) await removeVideoFile(opfsPath)
    onDeleted?.(src.id)
  }

  return (
    <div className={[c.item, fresh ? c.fresh : ''].join(' ')}>
      <Thumb id={src.thumbId ?? thumbId} youtubeId={src.youtubeId} className={c.thumb} />
      <div className={c.itemBody}>
        <div className={c.itemHead}>
          <NameField source={src} />
          {fresh && <span className={c.badge}>Nouvelle</span>}
          {draft && <span className={c.badge}>Brouillon</span>}
        </div>
        <span className={c.meta}>{meta} · {state}</span>
        <FileState path={src.opfsPath} />
        {toDelete ? (
          <div role="alertdialog" aria-label="Supprimer la vidéo" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p className={s.msg}>
              Supprimer « {src.title} » et ses exercices ?
              {toDelete.length > 0 && ` Séances touchées : ${toDelete.join(', ')}.`}{everywhere}
            </p>
            <div className={s.actions}>
              <Button variant="danger" onClick={() => void confirmDelete()}>Supprimer</Button>
              <Button onClick={() => setToDelete(null)}>Annuler</Button>
            </div>
          </div>
        ) : (
          <div className={s.actions}>
            {n === 0 && <Button variant="primary" onClick={() => nav(`/decoupage/${src.id}`)}><Scissors size={18} aria-hidden="true" />{draft ? 'Reprendre le découpage' : 'Découper en exercices'}</Button>}
            {n === 0 && short && !draft && <Button onClick={() => void saveSegments(src, wholeVideo(src.durationSec, src.title))}>Garder la vidéo entière</Button>}
            {n > 0 && <Button variant="primary" onClick={() => nav(`/composer/nouvelle?video=${src.id}`)}>Créer une séance</Button>}
            {n > 0 && <Button onClick={() => nav(`/nommer/${src.id}`)}>Noms et équipement</Button>}
            {n > 0 && <Button onClick={() => nav('/bibliotheque')}>Voir les exercices</Button>}
            <Button variant="danger" className={c.del} onClick={() => void askDelete()}>Supprimer</Button>
          </div>
        )}
      </div>
    </div>
  )
}
