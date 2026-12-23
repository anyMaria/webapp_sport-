import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { AppDB } from '../data/db'
import { addMark, deleteTake, extraTakes, setMarkState, takeName } from './takes'
import type { DancePart, Take } from './types'

const removed: string[] = []
vi.mock('../data/opfs', async (orig) => ({ ...(await orig<typeof import('../data/opfs')>()), removeVideoFile: async (p: string) => { removed.push(p) } }))

const take = (id: string, over: Partial<Take> = {}): Take => ({ id, choreoId: 'c', videoId: 'v', partIds: ['p1'], opfsPath: `${id}.mp4`, sizeBytes: 1, mime: 'video/mp4', durationSec: 9, refStartSec: 5, rate: 1, delaySec: 0, favorite: false, createdAt: `2026-12-${id.padStart(2, '0')}`, ...over })
const part = (id: string, startSec: number, endSec: number): DancePart => ({ id, choreoId: 'c', videoId: 'v', name: `Partie ${id.slice(1)}`, order: 0, startSec, endSec, level: 'new' })

it('montre le nom choisi, sinon celui de la partie', () => {
  expect(takeName(take('1'), [part('p1', 0, 5)])).toBe('Partie 1')
  expect(takeName(take('1', { title: 'Bras tendus' }), [part('p1', 0, 5)])).toBe('Bras tendus')
})

describe('prises et erreurs', () => {
  it('garde les erreurs quand la prise est effacée', async () => {
    const d = new AppDB('takes-1')
    await d.takes.put(take('1'))
    await d.danceParts.bulkPut([part('p1', 0, 10), part('p2', 10, 20)])
    await addMark(take('1'), 12, 'arms', ' coude ', d)
    await deleteTake('1', d)
    expect(removed).toEqual(['1.mp4'])
    const [m] = await d.marks.toArray()
    expect(m).toMatchObject({ partId: 'p2', refSec: 12, note: 'coude', state: 'open' })
    expect(m!.takeId).toBeUndefined()
    await setMarkState(m!.id, 'fixed', d)
    expect((await d.marks.get(m!.id))!.fixedAt).toBeTruthy()
    await setMarkState(m!.id, 'open', d)
    expect(await d.marks.get(m!.id)).toMatchObject({ state: 'open' })
    expect((await d.marks.get(m!.id))!.fixedAt).toBeUndefined()
  })
  it('nomme la prise d’après ses parties', () => {
    const parts = [part('p1', 0, 10), part('p2', 10, 20)]
    expect(takeName(take('1'), parts)).toBe('Partie 1')
    expect(takeName(take('1', { partIds: ['p2', 'p1'] }), parts)).toBe('Partie 1 à Partie 2')
    expect(takeName(take('1', { partIds: ['parti'] }), parts)).toBe('Passage à 0:05')
  })
  it('ne propose d’effacer que les plus anciennes prises non favorites', () => {
    const list = ['1', '2', '3', '4', '5', '6', '7'].map((id) => take(id, { favorite: id === '1' }))
    expect(extraTakes(list).map((t) => t.id)).toEqual(['2'])
    expect(extraTakes(list.slice(0, 5))).toEqual([])
  })
})
