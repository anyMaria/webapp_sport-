import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Play, Plus, Scissors, Trash2 } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { formatBytes } from '../data/opfs'
import { formatTime } from '../import/segments'
import { Thumb } from '../library/Thumb'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { deleteChoreo, deleteDanceVideo, importDanceVideo, LEVEL_LABEL, LEVELS, sortParts } from './data'
import type { DanceVideo } from './types'
import s from '../app/app.module.css'
import f from '../screens/importScreen.module.css'
import c from './dance.module.css'

/** Une choré : ses vidéos, ses parties, et « Répéter ». */
export function ChoreoScreen() {
  const { choreoId = '' } = useParams()
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<{ name: string; ratio: number } | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [confirm, setConfirm] = useState<'choreo' | DanceVideo | null>(null)
  const data = useLiveQuery(async () => {
    const [choreo, videos, parts] = await Promise.all([
      db.choreos.get(choreoId),
      db.danceVideos.where('choreoId').equals(choreoId).sortBy('createdAt'),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
    ])
    return { choreo, videos, parts: sortParts(parts, videos) }
  }, [choreoId])

  if (!data) return null
  const { choreo, videos, parts } = data
  if (!choreo) return <Screen title="Choré introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette choré n'est plus sur cet appareil.</p></Screen>

  const addVideos = async (files: FileList | null) => {
    if (!files?.length) return
    setErrors([])
    for (const file of Array.from(files)) {
      setBusy({ name: file.name, ratio: 0 })
      try {
        await importDanceVideo(choreoId, file, (ratio) => setBusy({ name: file.name, ratio }))
      } catch (e) {
        setErrors((x) => [...x, `${file.name} : ${(e as Error).message}`])
      }
    }
    setBusy(null)
    if (input.current) input.current.value = ''
  }
  const practiceUrl = (partId?: string) => `/danse/repeter/${choreoId}${partId ? `?part=${encodeURIComponent(partId)}` : ''}`
  const saveField = (field: 'title' | 'teacher', value: string) => {
    const v = value.trim()
    if (field === 'title' && !v) return
    void db.choreos.update(choreoId, { [field]: v || undefined })
  }

  return (
    <Screen title={choreo.title} subtitle={choreo.teacher} back="/danse" backLabel="Retour à mes chorés">
      {videos.length > 0 && (
        <div className={s.actions}>
          <Button variant="primary" onClick={() => nav(practiceUrl())}><Play size={22} aria-hidden="true" />Répéter</Button>
        </div>
      )}
      <div className={c.cols}>
        <Card title="Vidéos du professeur">
          {videos.length === 0 && <p className={s.empty}>Ajoute la vidéo du professeur. Tu pourras ensuite la couper en petites parties.</p>}
          <div className={c.list}>
            {videos.map((v) => {
              const n = parts.filter((p) => p.videoId === v.id).length
              return (
                <div key={v.id} className={c.video}>
                  <Thumb key={v.thumbId} id={v.thumbId} className={c.thumb} />
                  <div className={c.videoBody}>
                    <strong>{v.title}</strong>
                    <span className={c.meta}>{formatTime(v.durationSec)} · {formatBytes(v.sizeBytes)} · {n ? `${n} partie${n > 1 ? 's' : ''}` : 'pas encore découpée'}</span>
                    {confirm !== null && confirm !== 'choreo' && confirm.id === v.id ? (
                      <div role="alertdialog" aria-label="Supprimer la vidéo" className={c.list}>
                        <p className={s.msg}>Supprimer cette vidéo et ses parties ?</p>
                        <div className={s.actions}>
                          <Button variant="danger" onClick={() => { setConfirm(null); void deleteDanceVideo(v.id) }}>Supprimer</Button>
                          <Button onClick={() => setConfirm(null)}>Annuler</Button>
                        </div>
                      </div>
                    ) : (
                      <div className={s.actions}>
                        <Button variant={n ? 'secondary' : 'primary'} onClick={() => nav(`/danse/decoupage/${v.id}`)}><Scissors size={18} aria-hidden="true" />{n ? 'Revoir les coupes' : 'Découper'}</Button>
                        <IconButton label={`Supprimer la vidéo ${v.title}`} onClick={() => setConfirm(v)}><Trash2 size={20} aria-hidden="true" /></IconButton>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {busy && (
            <div role="status" className={c.list}>
              <span className={s.msg}>Import de {busy.name}…</span>
              <progress max={1} value={busy.ratio} style={{ width: '100%', height: 12 }} aria-label="Import en cours" />
            </div>
          )}
          {errors.map((e) => <p key={e} role="alert" className={[s.msg, s.msgErr].join(' ')}>{e}</p>)}
          <div className={s.actions}>
            <Button variant={videos.length ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => input.current?.click()}><Plus size={20} aria-hidden="true" />Ajouter une vidéo</Button>
            <input ref={input} type="file" accept="video/*" multiple hidden aria-label="Choisir une vidéo de danse" onChange={(e) => void addVideos(e.target.files)} />
          </div>
        </Card>

        <Card title="Parties">
          {parts.length === 0 && <p className={s.empty}>{videos.length ? 'Découpe la vidéo pour travailler partie par partie. Tu peux aussi répéter la vidéo entière.' : 'Les parties apparaîtront ici.'}</p>}
          <div className={c.list}>
            {parts.map((p) => (
              <div key={p.id} className={c.part}>
                <span className={c.partText}>
                  <strong>{p.name}</strong>
                  <span className={c.meta}>{formatTime(p.startSec)} – {formatTime(p.endSec)}</span>
                </span>
                <button
                  type="button"
                  className={[c.level, p.level === 'new' ? '' : c[p.level]].join(' ')}
                  aria-label={`Niveau de ${p.name} : ${LEVEL_LABEL[p.level]}. Toucher pour changer.`}
                  onClick={() => void db.danceParts.update(p.id, { level: LEVELS[(LEVELS.indexOf(p.level) + 1) % LEVELS.length]! })}
                >{LEVEL_LABEL[p.level]}</button>
                <IconButton label={`Répéter ${p.name}`} onClick={() => nav(practiceUrl(p.id))}><Play size={22} aria-hidden="true" /></IconButton>
              </div>
            ))}
          </div>
          {parts.length > 0 && <p className={s.empty}>Touche le niveau d'une partie pour le changer.</p>}
        </Card>
      </div>

      <Card title="Cette choré">
        <label className={f.field}>Nom
          <input key={choreo.title} defaultValue={choreo.title} onBlur={(e) => saveField('title', e.target.value)} />
        </label>
        <label className={f.field}>Professeur
          <input key={choreo.teacher} defaultValue={choreo.teacher} onBlur={(e) => saveField('teacher', e.target.value)} />
        </label>
        {confirm === 'choreo' ? (
          <div role="alertdialog" aria-label="Supprimer la choré" className={c.list}>
            <p className={s.msg}>Supprimer « {choreo.title} », ses vidéos et ses parties ?</p>
            <div className={s.actions}>
              <Button variant="danger" onClick={() => { void deleteChoreo(choreoId).then(() => nav('/danse', { replace: true })) }}>Supprimer</Button>
              <Button onClick={() => setConfirm(null)}>Annuler</Button>
            </div>
          </div>
        ) : (
          <div className={s.actions}><Button variant="danger" onClick={() => setConfirm('choreo')}><Trash2 size={18} aria-hidden="true" />Supprimer la choré</Button></div>
        )}
      </Card>
    </Screen>
  )
}
