import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Check, Film, Link2, Music, Pencil, Play, Star, Plus, Scissors, Trash2 } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { canStoreFiles, formatBytes } from '../data/opfs'
import { NO_STORAGE } from '../data/space'
import { formatTime } from '../import/segments'
import { Thumb } from '../library/Thumb'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { NameInput } from '../ui/NameField'
import { deleteChoreo, deleteDanceVideo, deleteTrack, importDanceVideo, importTrack, LEVEL_LABEL, LEVELS, renamePart, sortParts } from './data'
import { songName, videoName } from './names'
import { openChoreo, useSync } from '../sync/engine'
import { FileState, useEverywhere } from '../sync/FileState'
import { SyncNotice } from '../sync/SyncNotice'
import { WorkoutCard } from './Workout'
import { deleteTubeSong, passageOf, isCropped, updateTubeSong } from './tube'
import { deleteTake, extraTakes, KEEP_TAKES, MARK_LABEL, setMarkState, takeName } from './takes'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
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
  const [editing, setEditing] = useState(false)
  /** Ce qu'on demande à confirmer avant de supprimer. */
  const [asking, setAsking] = useState<string | null>(null)
  const synced = useSync((x) => x.on)
  const [canStore, setCanStore] = useState(true)
  useEffect(() => { void canStoreFiles().then(setCanStore) }, [])
  useEffect(() => { void openChoreo(choreoId) }, [choreoId])
  const everywhere = useEverywhere()
  const data = useLiveQuery(async () => {
    const [choreo, videos, parts, tracks, clips, takes, marks] = await Promise.all([
      db.choreos.get(choreoId),
      db.danceVideos.where('choreoId').equals(choreoId).sortBy('createdAt'),
      db.danceParts.where('choreoId').equals(choreoId).toArray(),
      db.tracks.filter((t) => t.choreoId === choreoId).sortBy('createdAt'),
      db.musicClips.where('choreoId').equals(choreoId).toArray(),
      db.takes.where('choreoId').equals(choreoId).toArray(),
      db.marks.where('choreoId').equals(choreoId).toArray(),
    ])
    return { choreo, videos, tracks, clips, takes: takes.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), marks: marks.sort((a, b) => a.refSec - b.refSec), parts: sortParts(parts, videos) }
  }, [choreoId])

  if (!data) return null
  const { choreo, videos, tracks, clips, parts, takes, marks } = data
  const songs = choreo?.tubeSongs ?? []
  const tubeUrl = (id?: string) => `/danse/youtube/${choreoId}${id ? `/${id}` : ''}`
  const open = marks.filter((m) => m.state === 'open')
  const fixed = marks.filter((m) => m.state === 'fixed')
  const extra = extraTakes(takes)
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
    const added: string[] = []
    const list = Array.from(files)
    for (const file of list) {
      setMusicBusy(file.name)
      try { added.push((await importTrack(choreoId, file)).id) } catch (e) { setMusicErrors((x) => [...x, `${file.name} : ${(e as Error).message}`]) }
    }
    setMusicBusy(null)
    if (musicInput.current) musicInput.current.value = ''
    // Une chanson ajoutée : on choisit tout de suite le passage à garder.
    if (added.length === 1 && list.length === 1) nav(`/danse/musique/${added[0]}`)
  }
  const practiceUrl = (partId?: string) => `/danse/repeter/${choreoId}${partId ? `?part=${encodeURIComponent(partId)}` : ''}`
  const saveField = (field: 'title' | 'teacher', value: string) => {
    const v = value.trim()
    if (field === 'title' && !v) return
    void db.choreos.update(choreoId, field === 'title' ? { title: v } : { teacher: v || undefined })
  }

  const renameTake = (id: string, title: string) => void db.takes.update(id, { title: title || undefined })
  const day = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  const drop = (label: string, id: string) => <IconButton label={label} onClick={() => setAsking(id)}><Trash2 size={20} aria-hidden="true" /></IconButton>
  /** Question avant de supprimer, à la place de la ligne. */
  const ask = (text: string, onYes: () => void) => (
    <div role="alertdialog" aria-label="Supprimer" className={c.list}>
      <p className={s.msg}>{text}{everywhere}</p>
      <div className={s.actions}>
        <Button variant="danger" onClick={() => { setAsking(null); onYes() }}>Supprimer</Button>
        <Button onClick={() => setAsking(null)}>Annuler</Button>
      </div>
    </div>
  )
  const inputs = (
    <>
      <input ref={input} type="file" accept="video/*" multiple hidden aria-label="Choisir une vidéo de danse" onChange={(e) => void addVideos(e.target.files)} />
      {/* Pas de filtre de type : l'iPad grisait ses MP3. */}
      <input ref={musicInput} type="file" multiple hidden aria-label="Choisir une musique" onChange={(e) => void addTracks(e.target.files)} />
    </>
  )

  // Renommer et supprimer ont leur propre page : le reste du temps, tout ce qui se touche sert à danser.
  if (editing) return (
    <Screen title="Modifier la choré" subtitle="Touche un nom pour le changer." back={`/danse/${choreoId}`} backLabel="Retour à la choré" onBack={() => setEditing(false)} action={<Button variant="primary" onClick={() => setEditing(false)}><Check size={20} aria-hidden="true" />Terminé</Button>}>
      <div className={c.cols}>
        <Card title="Cette choré">
          <label className={f.field}>Nom<NameInput name={choreo.title} label="Nom" onSave={(v) => saveField('title', v)} /></label>
          <label className={f.field}>Professeur<NameInput name={choreo.teacher ?? ''} label="Professeur" onSave={(v) => saveField('teacher', v)} /></label>
          {asking === 'choreo'
            ? ask(`Supprimer « ${choreo.title} », ses vidéos et ses parties ?`, () => void deleteChoreo(choreoId).then(() => nav('/danse', { replace: true })))
            : <div className={s.actions}><Button variant="danger" onClick={() => setAsking('choreo')}><Trash2 size={18} aria-hidden="true" />Supprimer la choré</Button></div>}
        </Card>
        {parts.length > 0 && (
          <Card title="Parties">
            <div className={c.list}>
              {parts.map((p) => <div key={p.id} className={c.editRow}><NameInput name={p.name} label={`Nom de ${p.name}`} onSave={(v) => void renamePart(p, v)} /><span className={c.meta}>{formatTime(p.startSec)}</span></div>)}
            </div>
          </Card>
        )}
        {videos.length + tracks.length + songs.length > 0 && (
          <Card title="Vidéo et musique">
            <div className={c.list}>
              {videos.map((v) => (
                <div key={v.id} className={c.list}>
                  <div className={c.editRow}><Film size={20} aria-hidden="true" /><NameInput name={videoName(v)} label={`Nom de la vidéo ${videoName(v)}`} onSave={(title) => void db.danceVideos.update(v.id, { title })} />{drop(`Supprimer la vidéo ${videoName(v)}`, v.id)}</div>
                  {asking === v.id && ask('Supprimer cette vidéo, ses parties et ses prises ?', () => void deleteDanceVideo(v.id))}
                </div>
              ))}
              {tracks.map((t) => (
                <div key={t.id} className={c.list}>
                  <div className={c.editRow}><Music size={20} aria-hidden="true" /><NameInput name={songName(t)} label={`Nom de la musique ${songName(t)}`} onSave={(title) => void db.tracks.update(t.id, { title })} />{drop(`Supprimer la musique ${songName(t)}`, t.id)}</div>
                  {asking === t.id && ask('Supprimer cette musique et son découpage ?', () => void deleteTrack(t.id))}
                </div>
              ))}
              {songs.map((t) => (
                <div key={t.id} className={c.list}>
                  <div className={c.editRow}><Link2 size={20} aria-hidden="true" /><NameInput name={t.title} label={`Nom de la chanson YouTube ${t.title}`} onSave={(title) => { if (title) void updateTubeSong(choreoId, t.id, { title }) }} />{drop(`Supprimer la chanson YouTube ${t.title}`, t.id)}</div>
                  {asking === t.id && ask('Supprimer ce lien et son passage ?', () => void deleteTubeSong(choreoId, t.id))}
                </div>
              ))}
            </div>
          </Card>
        )}
        {takes.length > 0 && (
          <Card title="Mes prises">
            <div className={c.list}>
              {takes.map((t) => (
                <div key={t.id} className={c.list}>
                  <div className={c.editRow}><NameInput name={takeName(t, parts)} label={`Nom de la prise du ${day(t.createdAt)}`} onSave={(v) => renameTake(t.id, v)} />{drop(`Supprimer la prise du ${day(t.createdAt)}`, t.id)}</div>
                  <span className={c.meta}>{day(t.createdAt)} · {formatBytes(t.sizeBytes)}</span>
                  {asking === t.id && ask('Supprimer cette prise ? Les erreurs marquées restent dans « À retravailler ».', () => void deleteTake(t.id))}
                </div>
              ))}
            </div>
            {extra.length > 0 && (asking === 'extra'
              ? ask(`Supprimer ${extra.length} prise${extra.length > 1 ? 's' : ''} ? Les favorites et les ${KEEP_TAKES} plus récentes de chaque partie restent.`, () => void Promise.all(extra.map((t) => deleteTake(t.id))))
              : <Button onClick={() => setAsking('extra')}><Trash2 size={18} aria-hidden="true" />Effacer les plus anciennes ({formatBytes(extra.reduce((n, t) => n + t.sizeBytes, 0))})</Button>)}
          </Card>
        )}
      </div>
    </Screen>
  )

  return (
    <Screen title={choreo.title} subtitle={choreo.teacher} back="/danse" backLabel="Retour à mes chorés" action={<Button onClick={() => setEditing(true)}><Pencil size={18} aria-hidden="true" />Modifier</Button>}>
      {inputs}
      <div className={c.tiles}>
        {videos.length > 0
          ? <Tile main icon={<Play size={30} fill="currentColor" aria-hidden="true" />} title="Répéter" text="Avec la vidéo du prof" onClick={() => nav(practiceUrl())} />
          : <Tile main icon={<Plus size={30} aria-hidden="true" />} title="Ajouter la vidéo du prof" text="Pour commencer" disabled={!!busy} onClick={() => input.current?.click()} />}
        {tracks[0]
          ? <Tile icon={<Music size={30} aria-hidden="true" />} title="Musique seule" text="Sans regarder la vidéo" onClick={() => nav(`/danse/ecouter/${tracks[0]!.id}`)} />
          : <Tile icon={<Music size={30} aria-hidden="true" />} title="Ajouter ma musique" text="Un fichier MP3 ou M4A" disabled={!!musicBusy} onClick={() => musicInput.current?.click()} />}
        {!tracks.length && <Tile icon={<Link2 size={30} aria-hidden="true" />} title="Chanson YouTube" text={songs.length ? 'Répéter un passage' : 'Coller un lien'} onClick={() => nav(tubeUrl(songs[songs.length - 1]?.id))} />}
        {tracks.length > 0 && <Tile icon={<Scissors size={30} aria-hidden="true" />} title="Couper la chanson" text="Garder un passage" onClick={() => nav(`/danse/musique/${tracks[tracks.length - 1]!.id}`)} />}
        {videos.length > 0 && <Tile icon={<Camera size={30} aria-hidden="true" />} title="Me filmer" text="Puis comparer avec le prof" onClick={() => nav(`/danse/filmer/${choreoId}`)} />}
      </div>
      {!canStore && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{NO_STORAGE}</p>}
      {busy && (
        <div role="status" className={c.list}>
          <span className={s.msg}>Import de la vidéo…</span>
          <progress max={1} value={busy.ratio} style={{ width: '100%', height: 12 }} aria-label="Import en cours" />
        </div>
      )}
      {musicBusy && <p role="status" className={s.msg}>Lecture de {musicBusy}…</p>}
      {[...errors, ...musicErrors].map((e) => <p key={e} role="alert" className={[s.msg, s.msgErr].join(' ')}>{e}</p>)}
      <SyncNotice />
      {videos.length + tracks.length + songs.length > 0 && <WorkoutCard choreoId={choreoId} />}
      {marks.length > 0 && (
        <Card title={open.length ? `À retravailler · ${open.length}` : 'À retravailler'}>
          {open.length === 0 && <p className={s.empty}>Plus rien à reprendre. Filme-toi de nouveau quand tu veux.</p>}
          <div className={c.cards}>
            {open.map((m) => (
              <div key={m.id} className={c.goRow}>
                <GoButton title={MARK_LABEL[m.kind]} text={[parts.find((p) => p.id === m.partId)?.name, formatTime(m.refSec), m.note].filter(Boolean).join(' · ')} label={`Reprendre : ${MARK_LABEL[m.kind]} à ${formatTime(m.refSec)}`} onClick={() => nav(`/danse/repeter/${choreoId}?mark=${m.id}`)} />
                <IconButton label={`${MARK_LABEL[m.kind]} à ${formatTime(m.refSec)} : c'est réussi`} onClick={() => void setMarkState(m.id, 'fixed')}><Check size={20} aria-hidden="true" /></IconButton>
              </div>
            ))}
          </div>
          {fixed.length > 0 && (
            <details>
              <summary className={c.summary}>Déjà réussi · {fixed.length}</summary>
              <div className={c.cards}>
                {fixed.map((m) => (
                  <div key={m.id} className={c.markRow}>
                    <span className={c.markGo}><strong>{MARK_LABEL[m.kind]}</strong><span className={c.meta}>{formatTime(m.refSec)}{m.note ? ` · ${m.note}` : ''}</span></span>
                    <Button onClick={() => void setMarkState(m.id, 'open')}>Rouvrir</Button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </Card>
      )}
      {videos.length > 0 && (
        <div className={c.cols}>
          <Card title="Répéter une partie">
            {parts.length === 0 && (
              <>
                <p className={s.empty}>Coupe la vidéo en petites parties pour les apprendre une par une.</p>
                <Button variant="primary" onClick={() => nav(`/danse/decoupage/${videos[0]!.id}`)}><Scissors size={18} aria-hidden="true" />Découper la vidéo</Button>
              </>
            )}
            <div className={c.list}>
              {parts.map((p) => (
                <div key={p.id} className={c.goRow}>
                  <GoButton title={p.name} text={`${Math.round(p.endSec - p.startSec)} s${p.bestRate ? ` · réussie à ${String(p.bestRate).replace('.', ',')}x` : ''}`} label={`Répéter ${p.name}`} onClick={() => nav(practiceUrl(p.id))} />
                  <button
                    type="button"
                    className={[c.level, p.level === 'new' ? '' : c[p.level]].join(' ')}
                    aria-label={`Niveau de ${p.name} : ${LEVEL_LABEL[p.level]}. Toucher pour changer.`}
                    onClick={() => void db.danceParts.update(p.id, { level: LEVELS[(LEVELS.indexOf(p.level) + 1) % LEVELS.length]! })}
                  >{LEVEL_LABEL[p.level]}</button>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Revoir mes prises">
            {takes.length === 0 && <p className={s.empty}>Filme-toi : ta prise s'affiche ici, à côté du prof, pour voir ce qui ne va pas.</p>}
            <div className={c.list}>
              {takes.map((t) => (
                <div key={t.id} className={c.goRow}>
                  <GoButton title={takeName(t, parts)} text={`${day(t.createdAt)}${t.rate === 1 ? '' : ` · ${String(t.rate).replace('.', ',')}x`}`} label={`Comparer ${takeName(t, parts)}, ${day(t.createdAt)}`} onClick={() => nav(`/danse/prise/${t.id}`)} />
                  <IconButton label={t.favorite ? 'Retirer des favorites' : 'Garder en favorite'} aria-pressed={t.favorite} onClick={() => void db.takes.update(t.id, { favorite: !t.favorite })}><Star size={20} fill={t.favorite ? 'currentColor' : 'none'} aria-hidden="true" /></IconButton>
                </div>
              ))}
            </div>
            {synced && takes.length > 0 && <p className={ui.hint} style={{ margin: 0 }}>Seules les prises avec une étoile pleine vont sur tes autres appareils.</p>}
          </Card>
        </div>
      )}

      {videos.length + tracks.length + songs.length > 0 && (
        <Card title="Vidéo et musique">
          <div className={c.cols}>
            {videos.map((v) => {
              const n = parts.filter((p) => p.videoId === v.id).length
              return (
                <div key={v.id} className={c.video}>
                  <Thumb key={v.thumbId} id={v.thumbId} className={c.thumb} />
                  <div className={c.videoBody}>
                    <strong>{videoName(v)}</strong>
                    <span className={c.meta}>{formatTime(v.durationSec)} · {n ? `${n} partie${n > 1 ? 's' : ''}` : 'pas encore découpée'}</span>
                    <FileState path={v.opfsPath} />
                    <div className={s.actions}><Button onClick={() => nav(`/danse/decoupage/${v.id}`)}><Scissors size={18} aria-hidden="true" />{n ? 'Changer les coupes' : 'Découper'}</Button></div>
                  </div>
                </div>
              )
            })}
            {tracks.map((t) => {
              const n = clips.filter((x) => x.trackId === t.id).length
              const matched = videos.find((v) => v.trackId === t.id && v.musicOffsetSec !== undefined)
              return (
                <div key={t.id} className={c.video}>
                  <div className={c.videoBody}>
                    <strong>{songName(t)}</strong>
                    <span className={c.meta}>{formatTime(t.durationSec)} · {matched ? 'calée sur la vidéo' : n ? `${n} partie${n > 1 ? 's' : ''}` : videos.length ? 'pas encore calée sur la vidéo' : 'pas encore découpée'}</span>
                    <FileState path={t.opfsPath} />
                    <div className={s.actions}>
                      {videos[0] && <Button variant={matched ? 'secondary' : 'primary'} onClick={() => nav(`/danse/caler/${(matched ?? videos[0]!).id}`)}><Music size={18} aria-hidden="true" />{matched ? 'Changer le calage' : 'Caler sur la vidéo'}</Button>}
                      <Button onClick={() => nav(`/danse/musique/${t.id}`)}><Scissors size={18} aria-hidden="true" />Couper la chanson</Button>
                    </div>
                  </div>
                </div>
              )
            })}
            {songs.map((t) => (
              <div key={t.id} className={c.video}>
                <div className={c.videoBody}>
                  <strong>{t.title}</strong>
                  <span className={c.meta}>YouTube · {isCropped(t) ? `à partir de ${formatTime(passageOf(t, 0).startSec)}${t.endSec === undefined ? '' : `, jusqu'à ${formatTime(t.endSec)}`}` : 'chanson entière'}</span>
                  <div className={s.actions}><Button onClick={() => nav(tubeUrl(t.id))}><Play size={18} aria-hidden="true" />Répéter</Button></div>
                </div>
              </div>
            ))}
          </div>
          <div className={s.actions}>
            {videos.length > 0 && <Button disabled={!!busy} onClick={() => input.current?.click()}><Plus size={20} aria-hidden="true" />Ajouter une vidéo</Button>}
            {tracks.length > 0 && <Button disabled={!!musicBusy} onClick={() => musicInput.current?.click()}><Plus size={20} aria-hidden="true" />Ajouter une musique</Button>}
            <Button onClick={() => nav(tubeUrl())}><Link2 size={20} aria-hidden="true" />Coller un lien YouTube</Button>
          </div>
        </Card>
      )}
    </Screen>
  )
}

/** Les trois façons de travailler, en grand. */
function Tile({ icon, title, text, main = false, disabled, onClick }: { icon: ReactNode; title: string; text: string; main?: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className={[c.tile, main ? c.tileMain : ''].join(' ')} disabled={disabled} onClick={onClick}>{icon}<span><strong>{title}</strong><span>{text}</span></span></button>
}

/** Toute la ligne se touche : le rond de lecture dit ce qui va se passer. */
function GoButton({ title, text, label, onClick }: { title: string; text: string; label: string; onClick: () => void }) {
  return <button type="button" className={c.go} aria-label={label} onClick={onClick}><span className={c.goIcon}><Play size={18} fill="currentColor" aria-hidden="true" /></span><span className={c.partText}><strong>{title}</strong><span className={c.meta}>{text}</span></span></button>
}
