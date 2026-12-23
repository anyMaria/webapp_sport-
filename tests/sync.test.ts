import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Faux stockage S3 en mémoire : on vérifie ce que la fonction accepte, refuse et lui demande. */
const CODE = 'code-de-test-assez-long-1234'
const ID = '11111111-2222-4333-8444-555555555555'
const ID2 = '21111111-2222-4333-8444-555555555555'
let objects: Map<string, { body: string; size: number; etag: string }>
let seen: Request[]
let status = 0
/** Comme Cloudflare quand il compresse la réponse : marque affaiblie, ou absente. */
let weaken: (etag: string) => string | null = (e) => e

async function fakeS3(input: Request | string, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init)
  seen.push(req)
  const url = new URL(req.url)
  const key = decodeURIComponent(url.pathname.replace(/^\/seau\/?/, ''))
  if (status) return new Response('<Error><AWSAccessKeyId>CLE</AWSAccessKeyId></Error>', { status })
  if (!key) {
    const all = [...objects].sort(([a], [b]) => a.localeCompare(b))
    const from = Number(url.searchParams.get('continuation-token') ?? 0)
    const page = all.slice(from, from + 2)
    const more = from + 2 < all.length
    return new Response(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${page.map(([k, o]) => `<Contents><Key>${k}</Key><Size>${o.size}</Size><ETag>${o.etag.replace(/"/g, '&quot;')}</ETag></Contents>`).join('')}${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''}</ListBucketResult>`)
  }
  const old = objects.get(key)
  if (req.method === 'PUT') {
    if (req.headers.get('if-none-match') === '*' && old) return new Response('', { status: 412 })
    const match = req.headers.get('if-match')
    if (match && match !== old?.etag) return new Response('', { status: 412 })
    const body = await req.text()
    objects.set(key, { body, size: body.length, etag: `"e${objects.size}-${seen.length}"` })
    return new Response('', { headers: { etag: objects.get(key)!.etag } })
  }
  if (req.method === 'DELETE') { objects.delete(key); return new Response(null, { status: 204 }) }
  if (!old) return new Response('', { status: 404 })
  const etag = weaken(old.etag)
  return new Response(req.method === 'HEAD' ? null : old.body, { headers: { ...(etag ? { etag } : {}), 'content-length': String(old.size) } })
}

async function call(method: string, action: string, body?: unknown, code: string | undefined = CODE) {
  const handler = (await import('../api/sync')).default
  let status = 0
  let json: Record<string, unknown> = {}
  const res = { status(c: number) { status = c; return res }, json(b: unknown) { json = b as Record<string, unknown> } }
  await handler({ method, body, query: { action }, headers: code === undefined ? {} : { 'x-sync-code': code } }, res)
  return { status, json }
}

beforeEach(() => {
  objects = new Map()
  seen = []
  status = 0
  weaken = (e) => e
  for (const [k, v] of Object.entries({ S3_ENDPOINT: 'https://compte.example.com/', S3_BUCKET: 'seau', S3_ACCESS_KEY_ID: 'CLE', S3_SECRET_ACCESS_KEY: 'SECRET', SYNC_CODE: CODE })) vi.stubEnv(k, v)
  vi.stubGlobal('fetch', fakeS3)
})

describe('api/sync', () => {
  it('dit ce qui manque, sans code et sans rien révéler', async () => {
    vi.stubEnv('S3_BUCKET', '')
    vi.stubEnv('SYNC_CODE', 'court')
    expect((await call('GET', 'status', undefined, '')).json).toEqual({ enabled: false, missing: ['S3_BUCKET', 'SYNC_CODE'] })
    expect((await call('GET', 'state')).status).toBe(503)
  })
  it('refuse sans le bon code, avant de toucher au stockage', async () => {
    for (const code of ['', 'faux', `${CODE}x`]) expect((await call('GET', 'state', undefined, code)).status).toBe(401)
    expect(seen).toHaveLength(0)
  })
  it('écrit puis relit l’état, et refuse une écriture dépassée', async () => {
    expect((await call('GET', 'state')).json).toMatchObject({ etag: null, state: null, usedBytes: 0 })
    const first = await call('PUT', 'state', { etag: null, state: { v: 1 } })
    expect(first.status).toBe(200)
    expect((await call('PUT', 'state', { etag: null, state: { v: 2 } })).status).toBe(412)
    expect((await call('PUT', 'state', { etag: first.json.etag, state: { v: 3 } })).status).toBe(200)
    expect((await call('PUT', 'state', { etag: first.json.etag, state: { v: 4 } })).status).toBe(412)
    expect((await call('GET', 'state')).json.state).toEqual({ v: 3 })
  })
  it.each([['affaiblie', (e: string) => `W/${e}`], ['absente', () => null]])('écrit encore quand la marque de version revient %s', async (_, how) => {
    await call('PUT', 'state', { etag: null, state: { v: 1 } })
    weaken = how
    for (let v = 2; v < 5; v++) {
      const { etag } = (await call('GET', 'state')).json
      expect((await call('PUT', 'state', { etag, state: { v } })).status).toBe(200)
      // Une vraie écriture dépassée reste refusée.
      expect((await call('PUT', 'state', { etag, state: { v: 99 } })).status).toBe(412)
    }
    const { json } = await call('GET', 'state')
    expect(json.state).toEqual({ v: 4 })
    expect(json).not.toHaveProperty('stateEtag')
  })
  it('compte toute la place occupée, page par page', async () => {
    for (let i = 0; i < 5; i++) objects.set(`files/${ID.slice(0, -1)}${i}`, { body: '', size: 100, etag: 'x' })
    const { json } = await call('GET', 'state')
    expect(json.usedBytes).toBe(500)
    expect(Object.keys(json.files as object)).toHaveLength(5)
  })
  it('donne une adresse signée, et refuse au-delà de 9 Go', async () => {
    const file = (sizeBytes: number) => ({ files: [{ fileId: ID, sizeBytes, mime: 'video/mp4' }] })
    const ok = await call('POST', 'upload', file(1000))
    const url = (ok.json.urls as Record<string, string>)[ID]!
    expect(url).toContain(`/seau/files/${ID}?`)
    expect(url).toContain('X-Amz-Signature=')
    expect(url).not.toContain('SECRET')
    objects.set(`files/${ID2}`, { body: '', size: 8.5e9, etag: 'x' })
    expect((await call('POST', 'upload', file(0.4e9))).status).toBe(200)
    expect((await call('POST', 'upload', file(0.6e9))).status).toBe(409)
  })
  it('refuse tout identifiant qui n’est pas un UUID', async () => {
    for (const id of ['../state.json', 'state.json', `${ID}/x`, 7, '']) {
      expect((await call('POST', 'download', { fileIds: [id] })).status).toBe(400)
      expect((await call('POST', 'delete', { fileIds: [id] })).status).toBe(400)
      expect((await call('POST', 'confirm', { fileId: id, sizeBytes: 1 })).status).toBe(400)
      expect((await call('POST', 'upload', { files: [{ fileId: id, sizeBytes: 1, mime: 'video/mp4' }] })).status).toBe(400)
    }
    expect((await call('POST', 'upload', { files: [{ fileId: ID, sizeBytes: 1, mime: 'text/html' }] })).status).toBe(400)
    expect(seen).toHaveLength(0)
  })
  it('confirme seulement un fichier entier, et supprime', async () => {
    expect((await call('POST', 'confirm', { fileId: ID, sizeBytes: 12 })).json).toEqual({ ok: false })
    objects.set(`files/${ID}`, { body: '', size: 12, etag: 'x' })
    expect((await call('POST', 'confirm', { fileId: ID, sizeBytes: 12 })).json).toEqual({ ok: true })
    expect((await call('POST', 'confirm', { fileId: ID, sizeBytes: 13 })).json).toEqual({ ok: false })
    await call('POST', 'delete', { fileIds: [ID] })
    expect(objects.size).toBe(0)
  })
  it('explique un refus du stockage sans recopier sa réponse', async () => {
    status = 403
    const r = await call('GET', 'state')
    expect(r).toEqual({ status: 502, json: { error: 'Le stockage refuse les clés.' } })
  })
})
