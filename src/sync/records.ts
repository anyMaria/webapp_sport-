import { DANCE_TABLES } from '../data/backup'
import type { AppDB } from '../data/db'
import { songName, videoName } from '../dance/names'
import { hashOf, type Entry, type Rec, type SyncState } from './merge'

/** Fiches de l'app vers la synchronisation, et retour. Une modification se repère en comparant chaque fiche à son empreinte de la dernière fois. */

export const SYNCED = ['sources', 'exercises', 'workouts', 'activities', 'sessionLogs', 'stickerUnlocks', 'jokerUses', 'settings', ...DANCE_TABLES] as const
type Synced = (typeof SYNCED)[number]
const KEY_FIELD: Partial<Record<Synced, string>> = { stickerUnlocks: 'stickerId', jokerUses: 'monthKey' }
/** Réglages propres à un appareil : chacun garde les siens. */
const LOCAL_FIELDS: Partial<Record<Synced, string[]>> = { settings: ['voiceName', 'audioMode'] }

export interface SyncMeta { key: string; t: number; d: 0 | 1; hash: string }

// Les tables ont des types différents ; ici, toutes les fiches se traitent pareil.
interface AnyTable { toArray(): Promise<Rec[]>; get(id: string): Promise<Rec | undefined>; put(r: Rec): Promise<unknown>; delete(id: string): Promise<void> }
const table = (d: AppDB, name: Synced) => d[name] as unknown as AnyTable
const split = (key: string) => { const i = key.indexOf('/'); return [key.slice(0, i) as Synced, key.slice(i + 1)] as const }
/** Seules les prises favorites partent en ligne. */
const shared = (name: Synced, r: Rec) => name !== 'takes' || r.favorite === true
function strip(name: Synced, r: Rec): Rec {
  const fields = LOCAL_FIELDS[name]
  if (!fields) return r
  return Object.fromEntries(Object.entries(r).filter(([k]) => !fields.includes(k)))
}

/** Relit toutes les fiches, date celles qui ont changé depuis la dernière fois, et rend l'état de cet appareil. */
export async function scan(d: AppDB, now = Date.now()): Promise<{ entries: Record<string, Entry>; dirty: boolean }> {
  return d.transaction('rw', [...SYNCED.map((t) => d[t]), d.syncMeta], async () => {
    const metas = new Map((await d.syncMeta.toArray()).map((m) => [m.key, m]))
    // Première fois : on ne sait pas de quand datent ces fiches. Celles déjà en ligne l'emportent, les autres s'ajoutent.
    const fresh = metas.size === 0
    const entries: Record<string, Entry> = {}
    const writes: SyncMeta[] = []
    for (const name of SYNCED) {
      for (const raw of await table(d, name).toArray()) {
        if (!shared(name, raw)) continue
        const r = strip(name, raw)
        const key = `${name}/${String(raw[KEY_FIELD[name] ?? 'id'])}`
        const hash = hashOf(r)
        const old = metas.get(key)
        let t = old?.t ?? 0
        if (!old || old.d || old.hash !== hash) {
          t = fresh ? 1 : Math.max(now, (old?.t ?? 0) + 1)
          writes.push({ key, t, d: 0, hash })
        }
        entries[key] = { t, r }
      }
    }
    for (const m of metas.values()) {
      if (entries[m.key]) continue
      const t = m.d ? m.t : Math.max(now, m.t + 1)
      if (!m.d) writes.push({ key: m.key, t, d: 1, hash: '' })
      entries[m.key] = { t, d: 1 }
    }
    if (writes.length) await d.syncMeta.bulkPut(writes)
    return { entries, dirty: writes.length > 0 }
  })
}

/** Écrit ici ce qui vient des autres appareils. Rend les fichiers dont la fiche a disparu, à effacer. */
export async function applyEntries(d: AppDB, apply: Record<string, Entry>): Promise<string[]> {
  if (!Object.keys(apply).length) return []
  const files: string[] = []
  await d.transaction('rw', [...SYNCED.map((t) => d[t]), d.syncMeta, d.thumbs], async () => {
    for (const [key, e] of Object.entries(apply)) {
      const [name, id] = split(key)
      if (!SYNCED.includes(name)) continue // table d'une version plus récente de l'app
      const here = await table(d, name).get(id)
      const mine = here && shared(name, here) ? here : undefined
      const meta = await d.syncMeta.get(key)
      // Modifiée ou supprimée ici pendant la synchronisation : on n'y touche pas, elle repart au prochain passage.
      if (mine ? !meta || meta.hash !== hashOf(strip(name, mine)) : meta && !meta.d) continue
      if (e.d) {
        if (mine) {
          await table(d, name).delete(id)
          if (typeof mine.opfsPath === 'string') files.push(mine.opfsPath)
          if (typeof mine.thumbId === 'string') await d.thumbs.delete(mine.thumbId)
        }
        await d.syncMeta.put({ key, t: e.t, d: 1, hash: '' })
      } else if (e.r) {
        const kept = Object.fromEntries((LOCAL_FIELDS[name] ?? []).filter((f) => here?.[f] !== undefined).map((f) => [f, here![f]]))
        await table(d, name).put({ ...e.r, ...kept })
        await d.syncMeta.put({ key, t: e.t, d: 0, hash: hashOf(e.r) })
      }
    }
  })
  return files
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Nom en ligne d'un fichier : son identifiant, sans l'extension. */
export const fileIdOf = (path: string): string | null => { const id = path.split('.')[0]!; return UUID.test(id) ? id : null }
export const isFileId = (id: string) => UUID.test(id)

/** Fichiers et vignettes dont une fiche de l'état commun a besoin. */
export function referenced(state: SyncState): { files: Set<string>; thumbs: Set<string> } {
  const files = new Set<string>()
  const thumbs = new Set<string>()
  for (const { r } of Object.values(state.records)) {
    const id = typeof r?.opfsPath === 'string' ? fileIdOf(r.opfsPath) : null
    if (id) files.add(id)
    if (typeof r?.thumbId === 'string' && isFileId(r.thumbId)) thumbs.add(r.thumbId)
  }
  return { files, thumbs }
}

export type FileKind = 'source' | 'danceVideo' | 'track' | 'take'
export interface FileItem { fileId: string; path: string; sizeBytes: number; mime: string; title: string; kind: FileKind; recordId: string; choreoId?: string }

const EXT_MIME: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' }
function mimeOf(path: string, given: string | undefined, kind: FileKind): string {
  const clean = given?.split(';')[0]?.trim().toLowerCase() ?? ''
  return /^(video|audio)\/[\w.+-]+$/.test(clean) ? clean : EXT_MIME[path.split('.').pop() ?? ''] ?? (kind === 'track' ? 'audio/mpeg' : 'video/mp4')
}

/** Tous les fichiers qui voyagent d'un appareil à l'autre. */
export async function fileItems(d: AppDB): Promise<FileItem[]> {
  const out: FileItem[] = []
  const add = (kind: FileKind, r: { id: string; opfsPath?: string; sizeBytes?: number; mime?: string; choreoId?: string }, title: string) => {
    const fileId = r.opfsPath ? fileIdOf(r.opfsPath) : null
    if (fileId && r.sizeBytes) out.push({ fileId, path: r.opfsPath!, sizeBytes: r.sizeBytes, mime: mimeOf(r.opfsPath!, r.mime, kind), title, kind, recordId: r.id, choreoId: r.choreoId })
  }
  for (const x of await d.sources.toArray()) add('source', x, x.title)
  for (const x of await d.danceVideos.toArray()) add('danceVideo', x, videoName(x))
  for (const x of await d.tracks.toArray()) add('track', x, songName(x))
  for (const x of await d.takes.toArray()) if (x.favorite) add('take', x, x.title ?? `Prise du ${new Date(x.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`)
  return out
}
