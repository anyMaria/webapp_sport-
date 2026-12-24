import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDB } from '../data/db'
import { createChoreo } from './data'
import { addTubeSong, crossed, deleteTubeSong, passageOf, setEdge, updateTubeSong } from './tube'

describe('chanson YouTube', () => {
  it('garde un passage, et le reprend dans les deux sens', () => {
    let p = setEdge({}, 'start', 12.34, 200)
    expect(p).toEqual({ startSec: 12.3, endSec: undefined })
    p = setEdge(p, 'end', 60, 200)
    expect(passageOf(p, 200)).toEqual({ startSec: 12.3, endSec: 60 })
    expect(setEdge(p, 'start', 90, 200)).toEqual({ startSec: 90, endSec: undefined })
    expect(setEdge(p, 'end', 5, 200)).toEqual({ startSec: undefined, endSec: 5 })
    expect(passageOf(setEdge(p, 'start', 200, 200), 200)).toEqual({ startSec: 199, endSec: 200 })
  })
  it('tient sans connaître la durée, ou si la vidéo est plus courte que prévu', () => {
    expect(passageOf({}, 0)).toEqual({ startSec: 0, endSec: Infinity })
    expect(passageOf({ startSec: 50, endSec: 80 }, 40)).toEqual({ startSec: 39, endSec: 40 })
  })
  it('ne reboucle que si la lecture franchit la fin d’elle-même', () => {
    expect(crossed(59.9, 60.1, 60, 1)).toBe(true)
    expect(crossed(20, 90, 60, 1)).toBe(false)
    expect(crossed(90, 90.1, 60, 1)).toBe(false)
  })
  it('s’enregistre dans la choré, qui voyage déjà d’un appareil à l’autre', async () => {
    const d = new AppDB('tube')
    const { id } = await createChoreo('Salsa', '', d)
    const a = await addTubeSong(id, 'abcdefghijk', ' ', d)
    const b = await addTubeSong(id, 'abcdefghijl', 'Refrain', d)
    await updateTubeSong(id, b.id, { rate: 0.5, startSec: 3 }, d)
    await deleteTubeSong(id, a.id, d)
    expect((await d.choreos.get(id))!.tubeSongs).toEqual([{ id: b.id, videoId: 'abcdefghijl', title: 'Refrain', rate: 0.5, startSec: 3 }])
    expect(a.title).toBe('Chanson YouTube')
  })
})
