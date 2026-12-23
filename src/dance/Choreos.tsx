import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Music, Plus } from 'lucide-react'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { formatTime } from '../import/segments'
import { Thumb } from '../library/Thumb'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { SyncNotice } from '../sync/SyncNotice'
import { createChoreo } from './data'
import { songName } from './names'
import { WorkoutCard } from './Workout'
import s from '../app/app.module.css'
import f from '../screens/importScreen.module.css'
import c from './dance.module.css'

/** Mes chorés : une carte par chorégraphie, la dernière travaillée en premier. */
export function Choreos() {
  const nav = useNavigate()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [teacher, setTeacher] = useState('')
  const cards = useLiveQuery(async () => {
    const [choreos, videos, parts, marks] = await Promise.all([db.choreos.toArray(), db.danceVideos.toArray(), db.danceParts.toArray(), db.marks.filter((m) => m.state === 'open').toArray()])
    return choreos
      .sort((a, b) => (b.lastPracticedAt ?? b.createdAt).localeCompare(a.lastPracticedAt ?? a.createdAt))
      .map((choreo) => {
        const mine = parts.filter((p) => p.choreoId === choreo.id)
        return { choreo, thumbId: videos.find((v) => v.choreoId === choreo.id && v.thumbId)?.thumbId, total: mine.length, known: mine.filter((p) => p.level === 'known').length, todo: marks.filter((m) => m.choreoId === choreo.id).length }
      })
  }, [])
  const songs = useLiveQuery(async () => {
    const [tracks, choreos, videos] = await Promise.all([db.tracks.orderBy('id').toArray(), db.choreos.toArray(), db.danceVideos.toArray()])
    return tracks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((track) => ({ track, choreo: choreos.find((x) => x.id === track.choreoId)?.title, thumbId: videos.find((v) => v.choreoId === track.choreoId && v.thumbId)?.thumbId }))
  }, [])
  if (!cards) return null
  const open = adding || cards.length === 0

  const create = async () => { nav(`/danse/${(await createChoreo(title, teacher)).id}`) }

  return (
    <Screen title="Danse" subtitle="Ouvre une choré pour y ajouter ta vidéo et ta musique.">
      <SyncNotice />
      {open ? (
        <Card title="Nouvelle choré">
          <form className={c.list} onSubmit={(e) => { e.preventDefault(); void create() }}>
            <label className={f.field}>Nom de la choré
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Par exemple : cours du mardi" />
            </label>
            <label className={f.field}>Professeur (facultatif)
              <input value={teacher} onChange={(e) => setTeacher(e.target.value)} />
            </label>
            <div className={s.actions}>
              <Button type="submit" variant="primary" disabled={!title.trim()}>Créer</Button>
              {cards.length > 0 && <Button onClick={() => setAdding(false)}>Annuler</Button>}
            </div>
          </form>
        </Card>
      ) : (
        <div className={s.actions}><Button variant="primary" onClick={() => setAdding(true)}><Plus size={22} aria-hidden="true" />Nouvelle choré</Button></div>
      )}
      <WorkoutCard />
      <div className={c.cards}>
        {cards.map(({ choreo, thumbId, total, known, todo }) => (
          <Link key={choreo.id} to={`/danse/${choreo.id}`} className={c.choreo}>
            <Thumb key={thumbId} id={thumbId} className={c.thumb} />
            <span className={c.choreoText}>
              <strong>{choreo.title}</strong>
              {choreo.teacher && <span className={c.meta}>{choreo.teacher}</span>}
              <span className={c.meta}>{total ? `${known} partie${known > 1 ? 's' : ''} acquise${known > 1 ? 's' : ''} sur ${total}` : 'Pas encore découpée'}</span>
              {todo > 0 && <span className={c.meta}>{todo} moment{todo > 1 ? 's' : ''} à retravailler</span>}
            </span>
          </Link>
        ))}
      </div>
      {!!songs?.length && (
        <Card title="Ma musique">
          <div className={c.cards}>
            {songs.map(({ track, choreo, thumbId }) => (
              <Link key={track.id} to={`/danse/ecouter/${track.id}`} className={c.song}>
                <span className={c.songCover}><Thumb key={thumbId} id={thumbId} className={c.songImg} /><Music size={20} aria-hidden="true" /></span>
                <span className={c.choreoText}><b>{songName(track)}</b><span className={c.meta}>{[choreo, formatTime(track.durationSec)].filter(Boolean).join(' · ')}</span></span>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </Screen>
  )
}
