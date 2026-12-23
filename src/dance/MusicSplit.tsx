import { useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { CutEditor } from './CutEditor'
import { saveTrackCuts } from './data'
import s from '../app/app.module.css'

/** Découper une musique en parties, avec sa forme d'onde. */
export function MusicSplit() {
  const { trackId = '' } = useParams()
  const [params] = useSearchParams()
  const fromDeck = params.has('lecteur')
  const found = useLiveQuery(async () => ({ track: await db.tracks.get(trackId) }), [trackId])
  if (!found) return null
  const { track } = found
  if (!track) return <Screen title="Musique introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette musique n'est plus sur cet appareil.</p></Screen>
  return <CutEditor key={trackId} item={{ ...track, kind: 'music' }} back={fromDeck ? `/danse/ecouter/${trackId}` : `/danse/${track.choreoId}`} backLabel={fromDeck ? 'Retour au lecteur' : undefined} save={(segs) => saveTrackCuts(track, segs)} />
}
