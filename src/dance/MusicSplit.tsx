import { useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { CutEditor } from './CutEditor'
import { saveTrackCuts } from './data'
import s from '../app/app.module.css'

/** Découper une musique en plusieurs parties (couplet, refrain). Pour garder un seul passage, tout se fait dans le lecteur. */
export function MusicSplit() {
  const { trackId = '' } = useParams()
  const found = useLiveQuery(async () => ({ track: await db.tracks.get(trackId) }), [trackId])
  if (!found) return null
  const { track } = found
  if (!track) return <Screen title="Musique introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette musique n'est plus sur cet appareil.</p></Screen>
  return <CutEditor key={trackId} item={{ ...track, kind: 'music' }} back={`/danse/ecouter/${trackId}`} backLabel="Retour au lecteur" save={(segs) => saveTrackCuts(track, segs)} />
}
