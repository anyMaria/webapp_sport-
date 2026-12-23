/**
 * Synchronisation entre les appareils : un espace de stockage privé (Cloudflare R2, ou tout service compatible S3).
 * Un seul fichier, sans import local : une fonction Vercel qui en importe une autre peut casser selon le format de module.
 *
 * Variables d'environnement Vercel (jamais de clé dans le code) :
 *   S3_ENDPOINT           https://<numéro de compte>.r2.cloudflarestorage.com
 *   S3_BUCKET             nom de l'espace
 *   S3_ACCESS_KEY_ID      clé limitée à cet espace, en lecture et écriture
 *   S3_SECRET_ACCESS_KEY
 *   SYNC_CODE             code secret, 20 caractères au moins, saisi une fois sur chaque appareil
 *
 * Routes (code dans l'en-tête x-sync-code, sauf status) :
 *   GET  ?action=status    { enabled, missing }
 *   GET  ?action=state     { etag, state, files, usedBytes }
 *   PUT  ?action=state     { etag, state } : 412 si un autre appareil a écrit entre-temps
 *   POST ?action=upload    { files: [{ fileId, sizeBytes, mime }] } : adresses d'envoi, 1 h ; 409 au-delà de 9 Go
 *   POST ?action=download  { fileIds } : adresses de lecture, 1 h
 *   POST ?action=confirm   { fileId, sizeBytes } : le fichier est-il bien arrivé, entier ?
 *   POST ?action=delete    { fileIds }
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { AwsClient } from 'aws4fetch'

interface Req { method?: string; body?: unknown; query?: Record<string, string | string[] | undefined>; headers?: Record<string, string | string[] | undefined> }
interface Res { status(code: number): Res; json(body: unknown): void; setHeader?(name: string, value: string): void }

const NAMES = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'SYNC_CODE'] as const
const env = (k: string) => process.env[k]?.trim() ?? ''
export const MAX_TOTAL_BYTES = 9e9
const MAX_FILE_BYTES = 4.9e9
const MAX_BATCH = 50
const MIN_CODE = 20
const LINK_SEC = 3600
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MIME = /^(video|audio|image)\/[\w.+-]{1,60}$/

const missing = () => NAMES.filter((n) => (n === 'SYNC_CODE' ? env(n).length < MIN_CODE : !env(n)))

/** Comparaison à durée constante : le temps de réponse ne dit rien du code. */
function sameCode(given: unknown): boolean {
  if (typeof given !== 'string') return false
  const hash = (x: string) => createHash('sha256').update(x).digest()
  return timingSafeEqual(hash(given.trim()), hash(env('SYNC_CODE')))
}

const client = () => new AwsClient({ accessKeyId: env('S3_ACCESS_KEY_ID'), secretAccessKey: env('S3_SECRET_ACCESS_KEY'), service: 's3', region: 'auto', retries: 2 })
const base = () => `${env('S3_ENDPOINT').replace(/\/+$/, '')}/${env('S3_BUCKET')}`
const STATE = 'state.json'
const pathOf = (id: string) => `files/${id}`

class Refused extends Error { constructor(readonly code: number, message: string) { super(message) } }
/** Refus du stockage : on dit lequel, sans jamais recopier sa réponse (elle peut contenir l'identifiant de la clé). */
const s3Error = (r: Response) => new Refused(502, r.status === 403 || r.status === 401 ? 'Le stockage refuse les clés.' : r.status === 404 ? "L'espace de stockage est introuvable." : `Le stockage répond ${r.status}.`)

/**
 * Marque de version telle que « if-match » l'attend. Cloudflare compresse l'état en route et rend alors une marque
 * affaiblie (W/"…"), voire aucune : renvoyée telle quelle, elle ne correspond jamais et toute écriture est refusée (412).
 */
const strongEtag = (value: string | null | undefined): string | null => {
  const hash = value?.replace(/&quot;|&#34;/g, '"').trim().replace(/^W\//, '').replace(/^"|"$/g, '')
  return hash ? `"${hash}"` : null
}

/** Tous les objets, avec leur taille : la place réellement occupée. */
async function listAll(s3: AwsClient): Promise<{ files: Record<string, number>; usedBytes: number; stateEtag: string | null }> {
  const files: Record<string, number> = {}
  let usedBytes = 0
  let stateEtag: string | null = null
  let token = ''
  do {
    const r = await s3.fetch(`${base()}?list-type=2&max-keys=1000${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`)
    if (!r.ok) throw s3Error(r)
    const xml = await r.text()
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([^<]*)<\/Key>/.exec(item!)?.[1] ?? ''
      const size = Number(/<Size>(\d+)<\/Size>/.exec(item!)?.[1] ?? 0)
      usedBytes += size
      if (key.startsWith('files/')) files[key.slice(6)] = size
      else if (key === STATE) stateEtag = strongEtag(/<ETag>([^<]*)<\/ETag>/.exec(item!)?.[1])
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? '').replace(/&amp;/g, '&') : ''
  } while (token)
  return { files, usedBytes, stateEtag }
}

async function signed(s3: AwsClient, id: string, method: 'GET' | 'PUT'): Promise<string> {
  return (await s3.sign(`${base()}/${pathOf(id)}?X-Amz-Expires=${LINK_SEC}`, { method, aws: { signQuery: true } })).url
}

function fileIds(body: Record<string, unknown>): string[] {
  const ids = body.fileIds
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BATCH || !ids.every((x): x is string => typeof x === 'string' && UUID.test(x))) throw new Refused(400, 'Fichier invalide.')
  return ids
}

async function run(action: string, method: string, body: Record<string, unknown>): Promise<unknown> {
  const s3 = client()
  switch (`${method} ${action}`) {
    case 'GET state': {
      // La liste d'abord : un fichier listé a toujours sa fiche dans l'état lu ensuite.
      const { stateEtag, ...all } = await listAll(s3)
      const r = await s3.fetch(`${base()}/${STATE}`)
      if (r.status === 404) return { etag: null, state: null, ...all }
      if (!r.ok) throw s3Error(r)
      return { etag: strongEtag(r.headers.get('etag')) ?? stateEtag, state: await r.json(), ...all }
    }
    case 'PUT state': {
      const { etag, state } = body
      if (!state || typeof state !== 'object' || (etag !== null && typeof etag !== 'string')) throw new Refused(400, 'Demande incomplète.')
      const r = await s3.fetch(`${base()}/${STATE}`, { method: 'PUT', body: JSON.stringify(state), headers: { 'content-type': 'application/json', ...(etag ? { 'if-match': strongEtag(etag as string)! } : { 'if-none-match': '*' }) } })
      if (r.status === 412) throw new Refused(412, 'Un autre appareil vient d’écrire.')
      if (!r.ok) throw s3Error(r)
      return { etag: strongEtag(r.headers.get('etag')) }
    }
    case 'POST upload': {
      const files = body.files as { fileId?: unknown; sizeBytes?: unknown; mime?: unknown }[]
      if (!Array.isArray(files) || !files.length || files.length > MAX_BATCH) throw new Refused(400, 'Demande incomplète.')
      for (const f of files) {
        if (typeof f?.fileId !== 'string' || !UUID.test(f.fileId) || typeof f.sizeBytes !== 'number' || !(f.sizeBytes > 0) || typeof f.mime !== 'string' || !MIME.test(f.mime)) throw new Refused(400, 'Fichier invalide.')
        if (f.sizeBytes > MAX_FILE_BYTES) throw new Refused(413, 'Ce fichier est trop lourd pour être envoyé.')
      }
      const { files: online, usedBytes } = await listAll(s3)
      const added = files.reduce((n, f) => n + (f.sizeBytes as number) - (online[f.fileId as string] ?? 0), 0)
      if (usedBytes + added > MAX_TOTAL_BYTES) throw new Refused(409, 'Plus assez de place en ligne.')
      return { urls: Object.fromEntries(await Promise.all(files.map(async (f) => [f.fileId, await signed(s3, f.fileId as string, 'PUT')]))), usedBytes }
    }
    case 'POST download':
      return { urls: Object.fromEntries(await Promise.all(fileIds(body).map(async (id) => [id, await signed(s3, id, 'GET')]))) }
    case 'POST confirm': {
      const [id] = fileIds({ fileIds: [body.fileId] })
      const r = await s3.fetch(`${base()}/${pathOf(id!)}`, { method: 'HEAD' })
      if (r.status === 404) return { ok: false }
      if (!r.ok) throw s3Error(r)
      return { ok: Number(r.headers.get('content-length')) === body.sizeBytes }
    }
    case 'POST delete': {
      for (const id of fileIds(body)) {
        const r = await s3.fetch(`${base()}/${pathOf(id)}`, { method: 'DELETE' })
        if (!r.ok && r.status !== 404) throw s3Error(r)
      }
      return { ok: true }
    }
    default:
      throw new Refused(405, 'Demande inconnue.')
  }
}

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader?.('cache-control', 'no-store')
  const action = String(req.query?.action ?? '')
  const lacks = missing()
  if (action === 'status') { res.status(200).json({ enabled: lacks.length === 0, missing: lacks }); return }
  if (lacks.length) { res.status(503).json({ error: "La synchronisation n'est pas configurée." }); return }
  if (!sameCode(req.headers?.['x-sync-code'])) { res.status(401).json({ error: 'Code refusé.' }); return }
  try {
    res.status(200).json(await run(action, req.method ?? 'GET', (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>))
  } catch (e) {
    if (e instanceof Refused) res.status(e.code).json({ error: e.message })
    else res.status(502).json({ error: 'Le stockage ne répond pas.' })
  }
}
