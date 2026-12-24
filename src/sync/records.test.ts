import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDB } from '../data/db'
import { restoreBackup, exportBackup } from '../data/backup'
import type { DancePart, Take } from '../dance/types'
import { merge, type SyncState } from './merge'
import { applyEntries, fileIdOf, fileItems, referenced, scan } from './records'

let n = 0
const part = (id: string, name = id): DancePart => ({ id, choreoId: 'c', videoId: 'v', name, order: 0, startSec: 0, endSec: 5, level: 'new' })
const UID = '11111111-2222-4333-8444-555555555555'
const take = (favorite: boolean): Take => ({ id: 't', choreoId: 'c', videoId: 'v', partIds: [], opfsPath: `${UID}.mp4`, sizeBytes: 5, mime: 'video/mp4', durationSec: 5, refStartSec: 0, rate: 1, delaySec: 0, favorite, createdAt: '2026-12-23' })

/** Deux appareils et un état en ligne, sans réseau. */
class World {
  online: SyncState | null = null
  files: string[] = []
  now = 1_000_000
  device = () => new AppDB(`sync-${n++}`)
  async sync(d: AppDB) {
    this.now += 1000
    const m = merge((await scan(d, this.now)).entries, this.online, this.now)
    this.files = await applyEntries(d, m.apply)
    this.online = JSON.parse(JSON.stringify(m.state)) as SyncState
    return m
  }
}

describe('synchronisation de deux appareils', () => {
  it('deux parties modifiées hors ligne sur deux appareils : rien ne se perd', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.danceParts.bulkPut([part('1'), part('2')])
    await w.sync(a)
    await w.sync(b)
    expect(await b.danceParts.count()).toBe(2)
    await a.danceParts.update('1', { name: 'intro' })
    await b.danceParts.update('2', { note: 'bras' })
    for (const d of [a, b, a]) await w.sync(d)
    for (const d of [a, b]) expect(await d.danceParts.toArray()).toMatchObject([{ name: 'intro' }, { note: 'bras' }])
    expect((await w.sync(b)).changed).toBe(false)
  })

  it('la première activation ajoute, et les réglages en ligne l’emportent', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.settings.put({ id: 'main', userName: 'Ana', voiceName: 'Thomas', audioMode: 'video' } as never)
    await a.danceParts.put(part('1'))
    await b.settings.put({ id: 'main', userName: '', voiceName: 'Amélie', audioMode: 'music' } as never)
    await b.danceParts.put(part('2'))
    await w.sync(a)
    await w.sync(b)
    await w.sync(a)
    expect(await a.danceParts.count()).toBe(2)
    expect(await b.danceParts.count()).toBe(2)
    // La voix et le son des séances dépendent de l'appareil : chacun garde les siens.
    expect(await b.settings.get('main')).toMatchObject({ userName: 'Ana', voiceName: 'Amélie', audioMode: 'music' })
    expect(JSON.stringify(w.online)).not.toContain('Thomas')
  })

  it('une suppression efface aussi le fichier de l’autre appareil', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.takes.put(take(true))
    await w.sync(a)
    await w.sync(b)
    expect([...referenced(w.online!).files]).toEqual([UID])
    await a.takes.delete('t')
    await w.sync(a)
    await w.sync(b)
    expect(await b.takes.count()).toBe(0)
    expect(w.files).toEqual([`${UID}.mp4`])
    expect(referenced(w.online!).files.size).toBe(0)
  })

  it('une prise qui n’est plus favorite reste sur son appareil et quitte les autres', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.takes.put(take(false))
    await w.sync(a)
    expect(w.online!.records).toEqual({})
    await a.takes.update('t', { favorite: true })
    for (const d of [a, b]) await w.sync(d)
    expect(await b.takes.count()).toBe(1)
    await a.takes.update('t', { favorite: false })
    for (const d of [a, b, a]) await w.sync(d)
    expect(await a.takes.count()).toBe(1)
    expect(await b.takes.count()).toBe(0)
  })

  it('ne touche pas à une fiche modifiée pendant la synchronisation', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.danceParts.put(part('1'))
    await w.sync(a)
    await w.sync(b)
    await a.danceParts.update('1', { name: 'de A' })
    await w.sync(a)
    const m = merge((await scan(b, w.now + 1)).entries, w.online, w.now + 1)
    await b.danceParts.update('1', { name: 'de B, à l’instant' })
    await applyEntries(b, m.apply)
    expect((await b.danceParts.get('1'))!.name).toBe('de B, à l’instant')
    for (const d of [b, a]) await w.sync(d)
    expect((await a.danceParts.get('1'))!.name).toBe('de B, à l’instant')
  })

  it('restaurer une sauvegarde passe aussi sur l’autre appareil, sans jamais contenir le code', async () => {
    const w = new World()
    const [a, b] = [w.device(), w.device()]
    await a.syncConfig.put({ id: 'main', code: 'mon-code-secret', used: 0, online: {}, keepAll: false, freed: [] })
    await a.danceParts.put(part('1'))
    const saved = await exportBackup(a)
    expect(JSON.stringify(saved)).not.toContain('mon-code-secret')
    await a.danceParts.put(part('2'))
    for (const d of [a, b]) await w.sync(d)
    await restoreBackup(a, saved)
    for (const d of [a, b]) await w.sync(d)
    expect((await b.danceParts.toArray()).map((p) => p.id)).toEqual(['1'])
  })

  it('reconnaît les fichiers à envoyer', async () => {
    const d = new World().device()
    await d.takes.put(take(false))
    await d.sources.put({ id: 's', kind: 'file', title: 'Étirement', durationSec: 5, originLabel: 'Autre', opfsPath: `${UID}.mov`, sizeBytes: 9, createdAt: '' })
    await d.sources.put({ id: 'y', kind: 'youtube', title: 'YT', durationSec: 0, originLabel: 'YouTube', youtubeId: 'x', createdAt: '' })
    expect(await fileItems(d)).toMatchObject([{ fileId: UID, mime: 'video/quicktime', title: 'Étirement' }])
    expect(fileIdOf('demo.mp4')).toBeNull()
  })
})
