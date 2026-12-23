import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Music, Play, Plus, Scissors, Trash2 } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { canStoreFiles, formatBytes } from '../data/opfs'
import { NO_STORAGE } from '../data/space'
import { formatTime } from '../import/segments'
import { Thumb } from '../library/Thumb'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { Waveform } from '../import/Waveform'
import { deleteChoreo, deleteDanceVideo, deleteTrack, importDanceVideo, importTrack, LEVEL_LABEL, LEVELS, sortParts } from './data'
import type { DanceVideo, Track } from './types'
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
  const musicInput = useRef<HTMLInputElement>(null)
  const [musicBusy, setMusicBusy] = useState<string | null>(null)
  const [musicErrors, setMusicErrors] = useState<string[]>([])
  const [dropTrack, setDropTrack] = useState<Track | null>(null)
  const [canStore, setCanStore] = useState(true)
  useEffect(() => { void canStoreFiles().then(setCanStore) }, [])
  const [confirm, setConfirm] = useState<'choreo' | DanceVideo | null>(null)
  const data = useLiveQuery(async () => {
    const [choreo, videos, parts, tracks, clips] = await Promise.all([
      db.choreos.get(choreoId),
      db.danceVideos.where('choreoId').equals(choreoId).sortBy('createdAt'),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
      db.tracks.filter((t) => t.choreoId === choreoId).sortBy('createdAt'),
      db.musicClips.where('choreoId').equals(choreoId).toArray(),
    ])
    return { choreo, videos, tracks, clips, parts: sortParts(parts, videos) }
  }, [choreoId])

  if (!data) return null
  const { choreo, videos, tracks, clips, parts } = data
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
  const addTracks = async (files: FileList | null) => {
    if (!files?.length) return
    setMusicErrors([])
    for (const file of Array.from(files)) {
      setMusicBusy(file.name)
      try { await importTrack(choreoId, file) } catch (e) { setMusicErrors((x) => [...x, `${file.name} : ${(e as Error).message}`]) }
    }
    setMusicBusy(null)
    if (musicInput.current) musicInput.current.value = ''
  }
  const practiceUrl = (partId?: string) => `/danse/repeter/${choreoId}${partId ? `?part=${encodeURIComponent(partId)}` : ''}`
  const saveField = (field: 'title' | 'teacher', value: string) => {
    const v = value.trim()
    if (field === 'title' && !v) return
    void db.choreos.update(choreoId, { [field]: v || undefined })
  }

  return (
    <Screen title={choreo.title} subtitle={choreo.teacher} back="/danse" backLabel="Retour à mes chorés">
      <div className={s.actions}>
        {videos.length > 0 && <Button variant="primary" onClick={() => nav(practiceUrl())}><Play size={22} aria-hidden="true" />Répéter</Button>}
        {tracks[0]
          ? <Button onClick={() => nav(`/danse/ecouter/${tracks[0]!.id}`)}><Music size={20} aria-hidden="true" />Musique seule</Button>
          : <Button disabled={!!musicBusy} onClick={() => musicInput.current?.click()}><Music size={20} aria-hidden="true" />Ajouter ma musique</Button>}
      </div>
      {!canStore && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{NO_STORAGE}</p>}
      {musicErrors.map((e) => <p key={e} role="alert" className={[s.msg, s.msgErr].join(' ')}>{e}</p>)}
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
                        {v.trackId && <Button onClick={() => nav(`/danse/caler/${v.id}`)}><Music size={18} aria-hidden="true" />Revoir le calage</Button>}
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

        <Card title="Ma musique">
          {tracks.length === 0 && <p className={s.empty}>Ajoute ta chanson pour répéter sans la vidéo, partie par partie. Il faut le fichier (MP3, M4A…), pas un lien Spotify.</p>}
          <div className={c.list}>
            {tracks.map((t) => {
              const n = clips.filter((x) => x.trackId === t.id).length
              const matched = videos.find((v) => v.trackId === t.id && v.musicOffsetSec !== undefined)
              return (
                <div key={t.id} className={c.video}>
                  <div className={c.videoBody}>
                    <strong>{t.title}</strong>
                    <Waveform peaks={t.peaks} className={c.miniWave} />
                    <span className={c.meta}>{formatTime(t.durationSec)} · {matched ? 'calée sur la vidéo : mêmes parties' : n ? `${n} partie${n > 1 ? 's' : ''}` : videos.length ? 'pas encore calée sur la vidéo' : 'pas encore découpée'}</span>
                    {dropTrack?.id === t.id ? (
                      <div role="alertdialog" aria-label="Supprimer la musique" className={c.list}>
                        <p className={s.msg}>Supprimer cette musique et son découpage ?</p>
                        <div className={s.actions}>
                          <Button variant="danger" onClick={() => { setDropTrack(null); void deleteTrack(t.id) }}>Supprimer</Button>
                          <Button onClick={() => setDropTrack(null)}>Annuler</Button>
                        </div>
                      </div>
                    ) : (
                      <div className={s.actions}>
                        <Button variant="primary" onClick={() => nav(`/danse/ecouter/${t.id}`)}><Play size={18} aria-hidden="true" />Musique seule</Button>
                        {!matched && videos[0] && <Button onClick={() => nav(`/danse/caler/${videos[0]!.id}`)}><Music size={18} aria-hidden="true" />Caler sur la vidéo</Button>}
                        <Button onClick={() => nav(`/danse/musique/${t.id}`)}><Scissors size={18} aria-hidden="true" />{n ? 'Revoir les coupes' : 'Découper'}</Button>
                        <IconButton label={`Supprimer la musique ${t.title}`} onClick={() => setDropTrack(t)}><Trash2 size={20} aria-hidden="true" /></IconButton>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {musicBusy && <p role="status" className={s.msg}>Lecture de {musicBusy}…</p>}
          <div className={s.actions}>
            <Button disabled={!!musicBusy} onClick={() => musicInput.current?.click()}><Plus size={20} aria-hidden="true" />Ajouter une musique</Button>
            {/* Pas de filtre de type : l'iPad grisait ses MP3. */}
            <input ref={musicInput} type="file" multiple hidden aria-label="Choisir une musique" onChange={(e) => void addTracks(e.target.files)} />
          </div>
        </Card>

        <Card title="Parties de la vidéo">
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
