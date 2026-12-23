import Dexie from 'dexie'
import { create } from 'zustand'
import { db } from '../data/db'
import { announceFile, getVideoFile, listFiles, removeVideoFile, writeFromStream } from '../data/opfs'
import { friendlyWriteError } from '../data/space'
import { canUpload } from './limits'
import { merge, type SyncState } from './merge'
import { applyEntries, fileItems, referenced, scan, SYNCED, type FileItem } from './records'

/** Synchronisation : fiches d'abord, puis vignettes, puis vidéos et musiques une par une. Rien ne part sans le code. */

export interface SyncConfig {
  id: 'main'
  code: string
  lastAt?: number
  used: number
  /** Fichiers en ligne : identifiant et taille. */
  online: Record<string, number>
  /** Garder aussi toutes les vidéos sur cet appareil. */
  keepAll: boolean
  /** Copies retirées de cet appareil pour faire de la place : on ne les reprend pas toute seule. */
  freed: string[]
}

export interface Transfer { dir: 'up' | 'down'; ratio: number }
interface SyncStore extends Omit<SyncConfig, 'id' | 'code'> {
  /** Un code est enregistré sur cet appareil. */
  on: boolean
  /** Le service est-il configuré ? null : on ne sait pas encore. */
  ready: boolean | null
  missing: string[]
  busy: boolean
  error: string | null
  local: Set<string>
  transfers: Record<string, Transfer>
}
const EMPTY = { used: 0, online: {}, keepAll: false, freed: [], lastAt: undefined }
export const useSync = create<SyncStore>(() => ({ ...EMPTY, on: false, ready: null, missing: [], busy: false, error: null, local: new Set(), transfers: {} }))
const { getState: get, setState: set } = useSync

let code = ''
const persist = async (p: Partial<Omit<SyncConfig, 'id'>>) => {
  const { code: _c, ...rest } = p
  void _c
  set(rest)
  if (code) await db.syncConfig.update('main', p)
}

class ApiError extends Error { constructor(readonly status: number, message: string) { super(message) } }
async function api<T>(method: string, action: string, body?: unknown, withCode = code): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api/sync?action=${action}`, { method, cache: 'no-store', headers: { 'x-sync-code': withCode, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'Pas de connexion. La synchronisation reprendra toute seule.')
  }
  const json = (await r.json().catch(() => null)) as (T & { error?: string }) | null
  if (r.ok && json) return json
  if (r.status === 401) throw new ApiError(401, "Le code ne marche pas. Vérifie-le dans les Réglages : c'est celui que tu as mis dans Vercel, à la ligne SYNC_CODE.")
  throw new ApiError(r.status, json?.error ?? 'La synchronisation ne répond pas.')
}

export async function checkService(): Promise<void> {
  try {
    const s = await api<{ enabled: boolean; missing?: string[] }>('GET', 'status')
    set({ ready: !!s.enabled, missing: s.missing ?? [] })
  } catch {
    set({ ready: null })
  }
}

interface Remote { etag: string | null; state: SyncState | null; files: Record<string, number>; usedBytes: number }
/** Une fonction Vercel reçoit 4,5 Mo au plus. */
const MAX_STATE_BYTES = 4.2e6

async function syncRecords(quiet: boolean): Promise<void> {
  let mine = await scan(db)
  // Appelé par une écriture qui ne change rien d'utile : inutile de déranger le réseau.
  if (quiet && !mine.dirty && Date.now() - (get().lastAt ?? 0) < 60_000) return
  let theirs = await api<Remote>('GET', 'state')
  for (let tries = 0; ; tries++) {
    const m = merge(mine.entries, theirs.state)
    for (const f of await applyEntries(db, m.apply)) await removeVideoFile(f)
    if (m.changed) {
      if (JSON.stringify(m.state).length > MAX_STATE_BYTES) throw new Error('Il y a trop de découpages pour les synchroniser. Préviens Claude.')
      try {
        await api('PUT', 'state', { etag: theirs.etag, state: m.state })
      } catch (e) {
        // Un autre appareil a écrit entre-temps : on relit, on refusionne.
        if (!(e instanceof ApiError) || e.status !== 412 || tries >= 5) throw e
        // Un délai différent sur chaque appareil, pour ne pas se gêner sans fin.
        await new Promise((done) => setTimeout(done, 200 + Math.random() * 600 * (tries + 1)))
        theirs = await api<Remote>('GET', 'state')
        mine = await scan(db)
        continue
      }
    }
    const need = referenced(m.state)
    const online = { ...theirs.files }
    // Plus aucune fiche n'en a besoin : on libère la place en ligne. Jamais si l'état en ligne était vide.
    const orphans = theirs.state ? Object.keys(online).filter((id) => !need.files.has(id) && !need.thumbs.has(id)) : []
    let used = theirs.usedBytes
    for (let i = 0; i < orphans.length; i += 50) {
      const batch = orphans.slice(i, i + 50)
      await api('POST', 'delete', { fileIds: batch })
      for (const id of batch) { used -= online[id] ?? 0; delete online[id] }
    }
    await persist({ online, used, lastAt: Date.now() })
    await syncThumbs(need.thumbs)
    return
  }
}

async function syncThumbs(ids: Set<string>): Promise<void> {
  const here = new Set((await db.thumbs.toCollection().primaryKeys()) as string[])
  const online = { ...get().online }
  const up = [...ids].filter((id) => here.has(id) && !online[id])
  const down = [...ids].filter((id) => !here.has(id) && online[id])
  let used = get().used
  for (let i = 0; i < up.length; i += 50) {
    const thumbs = (await db.thumbs.bulkGet(up.slice(i, i + 50))).filter((t) => !!t && t.blob.size > 0)
    if (!thumbs.length || !canUpload(used, thumbs.reduce((n, t) => n + t!.blob.size, 0))) continue
    const { urls } = await api<{ urls: Record<string, string> }>('POST', 'upload', { files: thumbs.map((t) => ({ fileId: t!.id, sizeBytes: t!.blob.size, mime: 'image/jpeg' })) })
    await Promise.all(thumbs.map(async (t) => {
      const r = await fetch(urls[t!.id]!, { method: 'PUT', body: await t!.blob.arrayBuffer(), headers: { 'content-type': 'image/jpeg' } })
      if (r.ok) { online[t!.id] = t!.blob.size; used += t!.blob.size }
    }))
  }
  for (let i = 0; i < down.length; i += 50) {
    const batch = down.slice(i, i + 50)
    const { urls } = await api<{ urls: Record<string, string> }>('POST', 'download', { fileIds: batch })
    await Promise.all(batch.map(async (id) => {
      const r = await fetch(urls[id]!)
      if (r.ok) await db.thumbs.put({ id, blob: new Blob([await r.arrayBuffer()], { type: 'image/jpeg' }) })
    }))
  }
  await persist({ online, used })
}

const setTransfer = (path: string, t: Transfer | null) => set((s) => {
  const transfers = { ...s.transfers }
  if (t) transfers[path] = t
  else delete transfers[path]
  return { transfers }
})

/** Envoi avec progression. Le fichier est lu au fil de l'envoi, jamais chargé en entier. */
function put(url: string, file: File, mime: string, onProgress: (r: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', url)
    x.setRequestHeader('content-type', mime)
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error("L'envoi d'une vidéo a été refusé.")))
    x.onerror = () => reject(new Error("L'envoi s'est interrompu. Il reprendra à la prochaine synchronisation."))
    x.send(file)
  })
}

async function upload(f: FileItem): Promise<void> {
  const file = await getVideoFile(f.path)
  setTransfer(f.path, { dir: 'up', ratio: 0 })
  try {
    const { urls } = await api<{ urls: Record<string, string> }>('POST', 'upload', { files: [{ fileId: f.fileId, sizeBytes: file.size, mime: f.mime }] })
    await put(urls[f.fileId]!, file, f.mime, (ratio) => setTransfer(f.path, { dir: 'up', ratio }))
    const { ok } = await api<{ ok: boolean }>('POST', 'confirm', { fileId: f.fileId, sizeBytes: file.size })
    if (!ok) throw new Error('Une vidéo est arrivée incomplète. Elle repartira à la prochaine synchronisation.')
    const s = get()
    await persist({ online: { ...s.online, [f.fileId]: file.size }, used: s.used + file.size - (s.online[f.fileId] ?? 0) })
  } finally {
    setTransfer(f.path, null)
  }
}

async function download(f: FileItem): Promise<void> {
  setTransfer(f.path, { dir: 'down', ratio: 0 })
  try {
    const { urls } = await api<{ urls: Record<string, string> }>('POST', 'download', { fileIds: [f.fileId] })
    const r = await fetch(urls[f.fileId]!)
    if (!r.ok || !r.body) throw new Error('Le téléchargement a échoué. Réessaie.')
    try {
      await writeFromStream(f.path, r.body, get().online[f.fileId] ?? f.sizeBytes, (ratio) => setTransfer(f.path, { dir: 'down', ratio }))
    } catch (e) {
      throw new Error(friendlyWriteError(e), { cause: e })
    }
    set((s) => ({ local: new Set(s.local).add(f.path) }))
    announceFile(f.path)
  } finally {
    setTransfer(f.path, null)
  }
}

/** Demandés par l'utilisatrice, ou par la choré qu'elle vient d'ouvrir. */
const asked = new Set<string>()
let pumping = false
async function pump(): Promise<void> {
  if (pumping || !get().on) return
  pumping = true
  const failed = new Set<string>()
  try {
    for (;;) {
      if (!get().on) return
      const items = (await fileItems(db)).filter((f) => !failed.has(f.path))
      const { local, online, used, keepAll, freed } = get()
      const down = items.find((f) => !local.has(f.path) && online[f.fileId] && (asked.has(f.path) || (!freed.includes(f.path) && (keepAll || f.kind === 'track'))))
      const up = items.filter((f) => local.has(f.path) && !online[f.fileId] && canUpload(used, f.sizeBytes)).sort((a, b) => a.sizeBytes - b.sizeBytes)[0]
      const next = down ?? up
      if (!next) return
      try {
        await (next === down ? download(next) : upload(next))
        asked.delete(next.path)
      } catch (e) {
        failed.add(next.path)
        asked.delete(next.path)
        set({ error: (e as Error).message })
        if (e instanceof ApiError && (e.status === 0 || e.status === 401)) return
      }
    }
  } finally {
    pumping = false
  }
}

let running: Promise<void> | null = null
let again = false
/** Une seule synchronisation à la fois, même avec deux onglets. */
export async function syncNow(quiet = false): Promise<void> {
  if (!get().on) return
  if (running) { again = true; return running }
  const work = async () => {
    set({ busy: true })
    try {
      set({ local: new Set(await listFiles()) })
      await syncRecords(quiet)
      set({ error: null })
    } catch (e) {
      set({ error: (e as Error).message })
    }
    set({ busy: false })
  }
  running = (navigator.locks ? navigator.locks.request('sync', work) : work()) as Promise<void>
  await running
  running = null
  if (again) { again = false; void syncNow(true) }
  else if (get().error === null) void pump()
}

export async function requestFiles(paths: string[]): Promise<void> {
  for (const p of paths) asked.add(p)
  await persist({ freed: get().freed.filter((p) => !paths.includes(p)) })
  set({ error: null })
  void pump()
}

/** Un écran a besoin de ces fichiers : ils arrivent, sauf ceux retirés exprès de cet appareil. */
export function wantFiles(paths: string[]): void {
  if (!get().on) return
  for (const p of paths) if (!get().freed.includes(p)) asked.add(p)
  void pump()
}
/** Une choré s'ouvre : ses vidéos arrivent. */
export async function openChoreo(choreoId: string): Promise<void> {
  if (get().on) wantFiles((await fileItems(db)).filter((f) => f.choreoId === choreoId).map((f) => f.path))
}

/** Retire la copie de cet appareil, seulement si celle en ligne est bien entière. */
export async function freeSpace(f: Pick<FileItem, 'fileId' | 'path'>): Promise<void> {
  try {
    const file = await getVideoFile(f.path)
    const { ok } = await api<{ ok: boolean }>('POST', 'confirm', { fileId: f.fileId, sizeBytes: file.size })
    if (!ok) throw new Error("La copie en ligne n'est pas complète : je garde celle-ci.")
    await persist({ freed: [...get().freed, f.path] })
    await removeVideoFile(f.path)
    set((s) => { const local = new Set(s.local); local.delete(f.path); return { local } })
  } catch (e) {
    set({ error: (e as Error).message })
  }
}

export const setKeepAll = async (keepAll: boolean) => { await persist({ keepAll, ...(keepAll ? { freed: [] } : {}) }); void pump() }

/** Recopié à la main : espaces, majuscules et tirets oubliés ne comptent pas, pour un code fabriqué par l'app (24 signes). */
export function tidyCode(value: string): string {
  const signs = value.toLowerCase().replace(/[\s-]/g, '')
  return /^[a-z2-9]{24}$/.test(signs) ? signs.match(/.{6}/g)!.join('-') : value.trim()
}
/** Le code de cet appareil, à recopier sur un autre. */
export const showCode = () => code

/** Vérifie le code, puis lance la première synchronisation : elle ajoute, elle n'écrase pas. */
export async function activate(value: string): Promise<void> {
  // D'abord tel quel : on a pu choisir un code à soi.
  let next = value.trim()
  try {
    await api('GET', 'state', undefined, next)
  } catch (e) {
    const tidy = tidyCode(next)
    if (!(e instanceof ApiError) || e.status !== 401 || tidy === next) throw e
    await api('GET', 'state', undefined, tidy)
    next = tidy
  }
  code = next
  await db.syncConfig.put({ id: 'main', code: next, used: 0, online: {}, keepAll: false, freed: [] })
  set({ ...EMPTY, on: true, error: null })
  await syncNow()
}

/** Cet appareil ne se synchronise plus. Tout ce qui s'y trouve reste. */
export async function deactivate(): Promise<void> {
  code = ''
  set({ ...EMPTY, on: false, error: null })
  await db.transaction('rw', db.syncConfig, db.syncMeta, async () => { await db.syncConfig.clear(); await db.syncMeta.clear() })
}

/** À l'ouverture de l'app. Sans code enregistré, aucun appel réseau. */
export async function startSync(): Promise<void> {
  const saved = await db.syncConfig.get('main')
  if (saved) {
    code = saved.code
    set({ on: true, used: saved.used, online: saved.online, keepAll: saved.keepAll, freed: saved.freed, lastAt: saved.lastAt, local: new Set(await listFiles()) })
    void syncNow()
  }
  let timer = 0
  const watched = new RegExp(`/(${SYNCED.join('|')})(/|$)`)
  Dexie.on('storagemutated', (parts) => {
    if (!get().on || !Object.keys(parts).some((p) => watched.test(p))) return
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncNow(true), 5000)
  })
  const wake = () => { if (document.visibilityState === 'visible' && Date.now() - (get().lastAt ?? 0) > 20_000) void syncNow() }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', () => void syncNow())
}
