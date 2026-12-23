import { CloudDownload, HardDriveDownload } from 'lucide-react'
import type { ReactNode } from 'react'
import { Screen } from '../app/Screen'
import { formatBytes } from '../data/opfs'
import { Button } from '../ui/Button'
import { requestFiles, freeSpace, useSync } from './engine'
import { fileIdOf } from './records'
import s from '../app/app.module.css'
import c from './sync.module.css'

function usePlace(path: string | undefined) {
  const sync = useSync()
  const fileId = path ? fileIdOf(path) : null
  if (!sync.on || !path || !fileId) return null
  return { fileId, here: sync.local.has(path), online: sync.online[fileId], transfer: sync.transfers[path] }
}

/** Où se trouve un fichier, en toutes lettres, et ce qu'on peut en faire. */
export function FileState({ path }: { path?: string }) {
  const p = usePlace(path)
  if (!p || !path) return null
  const { fileId, here, online, transfer } = p
  if (transfer) {
    const label = transfer.dir === 'up' ? 'Envoi en ligne' : 'Téléchargement'
    return (
      <div className={c.state} role="status">
        <span>{label} · {Math.round(transfer.ratio * 100)} %. Garde l'app ouverte.</span>
        <progress max={1} value={transfer.ratio} aria-label={label} />
      </div>
    )
  }
  return (
    <div className={c.state}>
      <span>{here ? (online ? 'Sur cet appareil et en ligne' : "Sur cet appareil, pas encore en ligne") : online ? 'En ligne' : "Pas encore envoyée par ton autre appareil"}</span>
      {!here && online && <Button onClick={() => void requestFiles([path])}><CloudDownload size={18} aria-hidden="true" />Télécharger</Button>}
      {here && online && <Button onClick={() => void freeSpace({ fileId, path })}><HardDriveDownload size={18} aria-hidden="true" />Libérer {formatBytes(online)} ici</Button>}
    </div>
  )
}

/** Écran affiché quand le fichier n'est pas là : à télécharger s'il est en ligne. */
export function MissingFile({ path, title, back, backLabel, children }: { path?: string; title: string; back: string; backLabel: string; children: ReactNode }) {
  const p = usePlace(path)
  return (
    <Screen title={p?.online || p?.transfer ? 'À télécharger' : title} back={back} backLabel={backLabel}>
      {p?.online || p?.transfer ? <><p className={s.empty}>Cette vidéo est en ligne, pas encore sur cet appareil.</p><FileState path={path} /></> : <p className={s.empty}>{children}</p>}
    </Screen>
  )
}

/** À ajouter aux questions avant une suppression. */
export const useEverywhere = () => (useSync((x) => x.on) ? ' Ce sera supprimé sur tous tes appareils.' : '')
