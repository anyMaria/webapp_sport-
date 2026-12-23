import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MonitorSmartphone, RefreshCw, Trash2 } from 'lucide-react'
import { db } from '../data/db'
import { formatBytes, removeVideoFile } from '../data/opfs'
import { deleteSourceRecords } from '../data/sources'
import { deleteDanceVideo, deleteTrack } from '../dance/data'
import { deleteTake } from '../dance/takes'
import { Button, IconButton } from '../ui/Button'
import { Card, Row } from '../ui/Card'
import { Switch } from '../ui/Switch'
import { activate, checkService, deactivate, setKeepAll, showCode, syncNow, useSync } from './engine'
import { FileState } from './FileState'
import { ALERT_BYTES, FREE_BYTES, STOP_BYTES, spaceLevel, spaceMessage, usedText, WARN_BYTES } from './limits'
import { fileItems, type FileItem } from './records'
import s from '../app/app.module.css'
import ui from '../ui/ui.module.css'
import c from './sync.module.css'

/** Code secret : 24 signes, sans ceux qu'on confond (0 et o, 1 et l). */
function newCode(): string {
  const signs = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(96))
  return [...bytes].filter((b) => b < 248).slice(0, 24).map((b, i) => (i && i % 6 === 0 ? '-' : '') + signs[b % signs.length]).join('')
}

async function removeEverywhere(f: FileItem): Promise<void> {
  if (f.kind === 'danceVideo') await deleteDanceVideo(f.recordId)
  else if (f.kind === 'track') await deleteTrack(f.recordId)
  else if (f.kind === 'take') await deleteTake(f.recordId)
  else { await deleteSourceRecords(db, f.recordId); await removeVideoFile(f.path) }
  void syncNow()
}

/** Le code de cet appareil, affiché en grand, avec le chemin à suivre sur l'autre. */
function OtherDevice() {
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!shown) return <div className={s.actions}><Button onClick={() => setShown(true)}><MonitorSmartphone size={20} aria-hidden="true" />Ajouter un autre appareil</Button></div>
  return (
    <div className={c.other} role="group" aria-label="Ajouter un autre appareil">
      <strong>Sur l'autre appareil</strong>
      <ol>
        <li>Ouvre l'app à la même adresse : {location.host}</li>
        <li>Va dans Réglages, puis Synchronisation.</li>
        <li>Recopie ce code et touche « Activer ».</li>
      </ol>
      <code className={c.code}>{showCode()}</code>
      <span className={ui.hint}>Ce code donne accès à tes vidéos : garde-le pour toi.</span>
      <div className={s.actions}>
        <Button onClick={() => void navigator.clipboard.writeText(showCode()).then(() => setCopied(true)).catch(() => undefined)}>{copied ? 'Copié' : 'Copier le code'}</Button>
        <Button onClick={() => setShown(false)}>Fermer</Button>
      </div>
    </div>
  )
}

/** Réglages > Synchronisation. */
export function SyncCard({ onBackup }: { onBackup: () => void }) {
  const sync = useSync()
  const [value, setValue] = useState('')
  const [made, setMade] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const [dropping, setDropping] = useState<string | null>(null)
  const items = useLiveQuery(() => fileItems(db), []) ?? []
  useEffect(() => { void checkService() }, [])
  useEffect(() => { if (location.hash === '#synchronisation') document.getElementById('synchronisation')?.scrollIntoView() }, [])

  const start = async () => {
    setBusy(true)
    setError(null)
    try { await activate(value); setValue('') } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const online = items.filter((f) => sync.online[f.fileId]).sort((a, b) => sync.online[b.fileId]! - sync.online[a.fileId]!)
  const waiting = items.filter((f) => !sync.online[f.fileId] && sync.local.has(f.path))
  const level = spaceLevel(sync.used)
  const pct = (n: number) => `${Math.min(100, (n / FREE_BYTES) * 100)}%`

  return (
    <div id="synchronisation">
      <Card title="Synchronisation">
        {!sync.on && sync.ready !== true && (
          <>
            <p className={s.empty}>{sync.ready === false ? "Pour retrouver tes vidéos et tes découpages sur tous tes appareils, il faut d'abord brancher ton espace Cloudflare. Claude te guide pas à pas." : 'La synchronisation ne répond pas pour le moment. Vérifie ta connexion.'}</p>
            {sync.ready === false && sync.missing.length < 5 && <p className={s.msg}>Il manque encore dans Vercel : {sync.missing.join(', ')}.</p>}
            {sync.ready === false && (made ? (
              <div className={c.stack}>
                <span className={ui.hint}>Ton code secret. Note-le dans un endroit sûr : il va dans Vercel, puis une fois sur chaque appareil.</span>
                <code className={c.code}>{made}</code>
                <div className={s.actions}><Button onClick={() => void navigator.clipboard.writeText(made).then(() => setCopied(true)).catch(() => undefined)}>{copied ? 'Copié' : 'Copier le code'}</Button></div>
              </div>
            ) : <div className={s.actions}><Button onClick={() => setMade(newCode())}>Créer mon code secret</Button></div>)}
          </>
        )}

        {!sync.on && sync.ready === true && (
          <form className={c.stack} onSubmit={(e) => { e.preventDefault(); void start() }}>
            <p className={s.empty}>Saisis le même code sur tous tes appareils : celui que tu as mis dans Vercel, à la ligne SYNC_CODE. Un appareil déjà branché peut aussi te le montrer, avec « Ajouter un autre appareil ». Ce qui est déjà sur cet appareil est ajouté, rien n'est écrasé.</p>
            <label className={c.field}>Code secret
              <input value={value} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setValue(e.target.value)} />
            </label>
            {error && <p role="alert" className={[s.msg, s.msgErr].join(' ')}>{error}</p>}
            <div className={s.actions}>
              <Button type="submit" variant="primary" disabled={busy || !value.trim()}>{busy ? 'Vérification…' : 'Activer'}</Button>
              <Button onClick={onBackup}>Sauvegarder d'abord</Button>
            </div>
          </form>
        )}

        {sync.on && (
          <>
            <div className={c.stack}>
              <div className={c.gaugeHead}><strong>{usedText(sync.used)}</strong><span className={ui.hint}>Envois arrêtés à 9 Go</span></div>
              <div className={c.gauge} role="meter" aria-label="Place utilisée en ligne" aria-valuemin={0} aria-valuemax={10} aria-valuenow={Math.round(sync.used / 1e8) / 10} aria-valuetext={usedText(sync.used)}>
                <span className={[c.fill, level === 'ok' ? '' : c.fillWarn].join(' ')} style={{ width: pct(sync.used) }} />
                {[WARN_BYTES, ALERT_BYTES, STOP_BYTES].map((n) => <span key={n} className={c.tick} style={{ left: pct(n) }} />)}
              </div>
              {level !== 'ok' && <p role="alert" className={s.msg} style={{ color: 'var(--transition)' }}>{spaceMessage(sync.used)}</p>}
            </div>
            <Row label={sync.busy ? 'Synchronisation en cours…' : sync.error ? 'À revoir' : 'Tout est à jour'} hint={sync.error ?? (waiting.length ? `${waiting.length} fichier${waiting.length > 1 ? 's' : ''} à envoyer. Garde l'app ouverte pendant l'envoi.` : sync.lastAt ? `Dernière fois : ${new Date(sync.lastAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : undefined)}>
              <Button disabled={sync.busy} onClick={() => void syncNow()}><RefreshCw size={18} aria-hidden="true" />Synchroniser</Button>
            </Row>
            <OtherDevice />
            <Row label="Garder aussi toutes les vidéos ici" hint="Sinon, elles arrivent quand tu ouvres une choré ou touches « Télécharger ».">
              <Switch label="Garder aussi toutes les vidéos ici" on={sync.keepAll} onChange={(on) => void setKeepAll(on)} />
            </Row>
            {(online.length > 0 || waiting.length > 0) && (
              <details>
                <summary className={c.summary}>Mes fichiers · {online.length} en ligne</summary>
                <div className={c.stack}>
                  {[...waiting, ...online].map((f) => (
                    <div key={f.path} className={c.file}>
                      <div className={c.fileHead}>
                        <span><strong>{f.title}</strong><span className={ui.hint}>{f.sizeBytes < 1e6 ? 'moins de 1 Mo' : formatBytes(f.sizeBytes)}</span></span>
                        <IconButton label={`Supprimer ${f.title}`} onClick={() => setDropping(f.path)}><Trash2 size={18} aria-hidden="true" /></IconButton>
                      </div>
                      {dropping === f.path ? (
                        <div role="alertdialog" aria-label={`Supprimer ${f.title}`} className={c.stack}>
                          <p className={s.msg}>Supprimer « {f.title} » avec ses découpages ? Ce sera supprimé sur tous tes appareils.</p>
                          <div className={s.actions}>
                            <Button variant="danger" onClick={() => { setDropping(null); void removeEverywhere(f) }}>Supprimer</Button>
                            <Button onClick={() => setDropping(null)}>Annuler</Button>
                          </div>
                        </div>
                      ) : <FileState path={f.path} manage />}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {stopping ? (
              <div role="alertdialog" aria-label="Arrêter la synchronisation" className={c.stack}>
                <p className={s.msg}>Arrêter sur cet appareil ? Ce qui s'y trouve reste, et tes autres appareils continuent.</p>
                <div className={s.actions}>
                  <Button variant="danger" onClick={() => { setStopping(false); void deactivate() }}>Arrêter</Button>
                  <Button onClick={() => setStopping(false)}>Annuler</Button>
                </div>
              </div>
            ) : <div className={s.actions}><Button onClick={() => setStopping(true)}>Arrêter sur cet appareil</Button></div>}
          </>
        )}
      </Card>
    </div>
  )
}
