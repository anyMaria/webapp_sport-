import { useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Screen } from '../app/Screen'
import { db } from '../data/db'
import { CutEditor } from './CutEditor'
import { saveCuts } from './data'
import s from '../app/app.module.css'

/** Découper une vidéo de danse en parties. */
export function DanceSplit() {
  const { videoId = '' } = useParams()
  const found = useLiveQuery(async () => ({ video: await db.danceVideos.get(videoId) }), [videoId])
  if (!found) return null
  const { video } = found
  if (!video) return <Screen title="Vidéo introuvable" back="/danse" backLabel="Retour à mes chorés"><p className={s.empty}>Cette vidéo n'est plus sur cet appareil.</p></Screen>
  return <CutEditor key={videoId} item={{ ...video, kind: 'video' }} back={`/danse/${video.choreoId}`} save={(segs) => saveCuts(video, segs)} />
}
