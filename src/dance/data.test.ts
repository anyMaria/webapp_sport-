import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppDB } from '../data/db'
import { exportBackup, parseBackup, restoreBackup } from '../data/backup'
import { renumber, splitAt, wholeVideo } from '../import/segments'
import { clipsOf, createChoreo, deleteChoreo, deleteTrack, lastChoreo, markPassed, partsOnTrack, renamePart, saveCuts, saveTrackCuts, sortParts } from './data'
import type { DanceVideo, Track } from './types'

const removed: string[] = []
vi.mock('../data/opfs', async (orig) => ({ ...(await orig<typeof import('../data/opfs')>()), removeVideoFile: async (p: string) => { removed.push(p) } }))

let n = 0
const fresh = () => new AppDB(`danse-${n++}`)
const video = (choreoId: string, id = 'v1', createdAt = '2026-12-01'): DanceVideo => ({ id, choreoId, title: 'Prof', durationSec: 40, width: 9, height: 16, opfsPath: `${id}.mp4`, sizeBytes: 5, mime: 'video/mp4', thumbId: `t-${id}`, mirrored: true, createdAt })
const jpg = () => new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' })

async function filled(d: AppDB) {
  const c = await createChoreo(' Salsa ', '', d)
  const v = video(c.id)
  await d.danceVideos.put(v)
  await d.thumbs.put({ id: 't-v1', blob: jpg() })
  let segs = wholeVideo(40, 'Partie 1')
  segs = renumber(splitAt(segs, segs[0]!.id, 10, 'Partie'), 'Partie')
  segs = renumber(splitAt(segs, segs[1]!.id, 25, 'Partie'), 'Partie')
  await saveCuts(v, segs, d)
  return { c, v, segs }
}

beforeEach(() => { removed.length = 0 })

describe('données Danse', () => {
  it('renomme une partie sans la perdre au prochain découpage', async () => {
    const d = fresh()
    const { v } = await filled(d)
    const first = (await d.danceParts.orderBy('id').toArray()).find((p) => p.order === 0)!
    await renamePart(first, 'Intro', d)
    const saved = (await d.danceVideos.get(v.id))!
    expect((await d.danceParts.get(first.id))!.name).toBe('Intro')
    await saveCuts(saved, saved.draftSegs!, d)
    expect((await d.danceParts.get(first.id))!.name).toBe('Intro')
  })

  it('reprend la dernière choré travaillée, ou la plus récente', () => {
    const old = { id: 'a', title: 'A', createdAt: '2026-12-01', lastPracticedAt: '2026-12-20' }
    const recent = { id: 'b', title: 'B', createdAt: '2026-12-10' }
    expect(lastChoreo([recent, old])?.id).toBe('a')
    expect(lastChoreo([recent, { ...old, lastPracticedAt: undefined }])?.id).toBe('b')
    expect(lastChoreo([])).toBeUndefined()
  })

  it('ouvre une base de la version 2 sans rien perdre', async () => {
    const name = `danse-v2-${n++}`
    const old = new Dexie(name)
    old.version(1).stores({ sources: 'id, kind, createdAt', exercises: 'id, sourceId, createdAt', workouts: 'id, updatedAt', sessionLogs: 'id, workoutId, startedAt', stickerUnlocks: 'stickerId, weekKey', jokerUses: 'monthKey', settings: 'id', thumbs: 'id' })
    old.version(2).stores({ activities: 'id, date' })
    await old.table('sources').put({ id: 's1', kind: 'file', title: 'Dos', createdAt: 'x' })
    await old.table('activities').put({ id: 'a1', date: '2026-12-01' })
    old.close()
    const d = new AppDB(name)
    expect(await d.sources.count()).toBe(1)
    expect(await d.activities.count()).toBe(1)
    expect(await d.choreos.count()).toBe(0)
  })

  it('les parties suivent le découpage et gardent leur niveau', async () => {
    const d = fresh()
    const { v, segs } = await filled(d)
    const list = () => d.danceParts.toArray().then((p) => sortParts(p, [v]))
    expect((await list()).map((p) => [p.name, p.startSec, p.endSec])).toEqual([['Partie 1', 0, 10], ['Partie 2', 10, 25], ['Partie 3', 25, 40]])
    await d.danceParts.update(segs[1]!.id, { level: 'known', note: 'bras' })
    await saveCuts(v, segs.map((s, i) => (i === 0 ? { ...s, kept: false } : i === 1 ? { ...s, name: 'Refrain' } : s)), d)
    const after = await list()
    expect(after.map((p) => p.name)).toEqual(['Refrain', 'Partie 3'])
    expect(after[0]).toMatchObject({ level: 'known', note: 'bras', order: 0 })
  })

  it('ne recrée pas de parties pour une vidéo supprimée', async () => {
    const d = fresh()
    const { c, v, segs } = await filled(d)
    await deleteChoreo(c.id, d)
    await saveCuts(v, segs, d)
    expect(await d.danceParts.count()).toBe(0)
  })

  it('supprimer une choré emporte ses vidéos, parties, vignettes et fichiers, pas ceux des autres', async () => {
    const d = fresh()
    const { c } = await filled(d)
    const other = await createChoreo('Autre', undefined, d)
    await d.danceVideos.put(video(other.id, 'v2'))
    await deleteChoreo(c.id, d)
    expect(await d.choreos.toArray()).toEqual([other])
    expect((await d.danceVideos.toArray()).map((v) => v.id)).toEqual(['v2'])
    expect([await d.danceParts.count(), await d.thumbs.count()]).toEqual([0, 0])
    expect(removed).toEqual(['v1.mp4'])
  })

  it('musique : extraits, retrait, et suppression avec la choré', async () => {
    const d = fresh()
    const { c, v } = await filled(d)
    const track: Track = { id: 'm1', choreoId: c.id, title: 'Chanson', durationSec: 60, opfsPath: 'm1.mp3', sizeBytes: 1, mime: 'audio/mpeg', peaks: [1], createdAt: 'x' }
    await d.tracks.bulkPut([track, { ...track, id: 'm2', opfsPath: 'm2.mp3' }])
    const clips = async () => clipsOf(track, await d.musicClips.toArray()).map((x) => [x.name, x.startSec, x.endSec])
    expect(await clips()).toEqual([['Chanson entière', 0, 60]])
    const segs = splitAt(wholeVideo(60, 'Refrain'), '', 0)
    await saveTrackCuts(track, splitAt(segs, segs[0]!.id, 20).map((x, i) => ({ ...x, kept: i === 1 })), d)
    expect(await clips()).toEqual([['Refrain (suite)', 20, 60]])
    await d.danceVideos.update(v.id, { trackId: 'm1', musicOffsetSec: 3 })
    await deleteTrack('m1', d)
    expect((await d.danceVideos.get(v.id))!).not.toHaveProperty('trackId')
    expect(await d.musicClips.count()).toBe(0)
    await deleteChoreo(c.id, d)
    expect(await d.tracks.count()).toBe(0)
    expect(removed.sort()).toEqual(['m1.mp3', 'm2.mp3', 'v1.mp4'])
  })

  it('sauvegarde et restauration comprennent la danse', async () => {
    const a = fresh()
    await filled(a)
    const b = fresh()
    await createChoreo('à effacer', undefined, b)
    await restoreBackup(b, parseBackup(JSON.stringify(await exportBackup(a))))
    for (const t of ['choreos', 'danceVideos', 'danceParts'] as const) expect(await b[t].toArray()).toEqual(await a[t].toArray())
    expect(await b.thumbs.count()).toBe(1)
  })

  it('une ancienne sauvegarde laisse les chorés et leurs vignettes en place', async () => {
    const d = fresh()
    await filled(d)
    await d.thumbs.put({ id: 'autre', blob: jpg() })
    const { dance: _dance, ...old } = await exportBackup(fresh())
    void _dance
    await restoreBackup(d, parseBackup(JSON.stringify(old)))
    expect([await d.choreos.count(), await d.danceParts.count()]).toEqual([1, 3])
    expect((await d.thumbs.toArray()).map((t) => t.id)).toEqual(['t-v1'])
  })
})

describe('meilleure vitesse', () => {
  it('garde la plus haute et fait avancer le niveau', async () => {
    const d = fresh()
    await filled(d)
    const [p] = await d.danceParts.toArray()
    await markPassed([p!.id], 0.75, d)
    await markPassed([p!.id], 0.5, d)
    expect(await d.danceParts.get(p!.id)).toMatchObject({ bestRate: 0.75, level: 'learning' })
    await markPassed([p!.id], 1, d)
    expect(await d.danceParts.get(p!.id)).toMatchObject({ bestRate: 1, level: 'known' })
  })
})

describe('parties réutilisées pour la musique', () => {
  const track: Track = { id: 't1', choreoId: 'c', title: 'Chanson', durationSec: 30, opfsPath: 't1.mp3', sizeBytes: 1, mime: 'audio/mpeg', peaks: [], createdAt: '2026-12-01' }
  it('décale les parties de la vidéo et les garde dans la chanson', async () => {
    const d = fresh()
    const { v } = await filled(d)
    const parts = await d.danceParts.toArray()
    expect(partsOnTrack(track, [v], parts)).toEqual([])
    const got = partsOnTrack(track, [{ ...v, trackId: 't1', musicOffsetSec: -5 }], parts)
    expect(got.map((p) => [p.name, p.startSec, p.endSec])).toEqual([['Partie 1', 0, 5], ['Partie 2', 5, 20], ['Partie 3', 20, 30]])
    // Passage hors de la chanson : retiré.
    expect(partsOnTrack(track, [{ ...v, trackId: 't1', musicOffsetSec: 20 }], parts)).toHaveLength(1)
  })
})
